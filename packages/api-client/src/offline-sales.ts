import type { CreateAdminOrderInput, Order, OrderAuthorization, OrderDraft, OrderDraftData, OrderIssue, SalesProduct, SalesSnapshot } from "@ecommerce/types";
import { packSizeOf } from "./domain";
import type { ApiClient } from "./types";

// App do vendedor sem internet. Embrulha as chamadas da força de vendas:
// - leituras (clientes, produtos, pedidos, configurações): com rede, busca e guarda uma cópia no aparelho; sem rede,
//   devolve a última cópia guardada;
// - "Enviar pedido" sem rede: o pedido vai pra uma fila no aparelho e é enviado sozinho quando o sinal voltar. Cada
//   pedido leva um clientRequestId (UUID), então reenviar não duplica: o servidor devolve o pedido já gravado;
// - rascunhos salvos sem rede ficam no aparelho e sobem na próxima sincronização.
// Tudo fica separado por vendedor (namespace = id do usuário), pra dois vendedores no mesmo celular não misturarem fila.
// O servidor continua sendo a última palavra: preço, faixa de desconto, carteira e pedido mínimo são conferidos no envio.

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export type SalesApi = Pick<
  ApiClient,
  | "getSalesCustomers"
  | "getSalesCustomerOrders"
  | "getSalesCustomerFinance"
  | "getSalesProducts"
  | "getSalesOrders"
  | "getSalesAuthorizations"
  | "getSalesGoal"
  | "getSalesMe"
  | "getOrderDrafts"
  | "saveOrderDraft"
  | "deleteOrderDraft"
  | "getStoreSettings"
  | "getRegions"
> & {
  /** meta só serve pra fila mostrar de quem é e quanto vale o pedido enquanto não sobe. */
  createAdminOrder(input: CreateAdminOrderInput, meta?: QueueMeta): Promise<QueuedResult>;
};

export interface QueueMeta {
  customerName?: string;
  total?: number;
  itemCount?: number;
}

/** Resposta do envio: o pedido gravado, um marcador "na fila" (queued) quando estava sem sinal, ou a autorização
 * pendente quando o preço caiu no bloqueio comercial. */
export type QueuedResult = (Order & { queued?: boolean }) | OrderAuthorization;

export interface QueuedOrder {
  /** = clientRequestId do pedido. */
  id: string;
  input: CreateAdminOrderInput;
  meta: QueueMeta;
  createdAt: string;
  status: "pending" | "failed";
  /** Código do erro do servidor quando o envio foi recusado (ex.: PRICE_BELOW_MIN). */
  error?: string;
  /** Status de retorno: divergências item a item (produto, código, preço da empresa x preço do pedido). */
  issues?: OrderIssue[];
}

/** Divergências que vieram junto com a recusa do servidor (vazio se o erro não foi de item). */
export function issuesFromError(err: unknown): OrderIssue[] {
  const details = (err as { details?: { issues?: OrderIssue[] } } | null)?.details;
  return Array.isArray(details?.issues) ? details.issues : [];
}

export interface OfflineState {
  online: boolean;
  /** Última vez que uma leitura veio da rede (ISO). */
  lastOnlineAt?: string;
  queue: QueuedOrder[];
  pendingDrafts: number;
  /** O acesso venceu e não deu pra renovar: o vendedor precisa entrar de novo pra fila subir. */
  needsLogin: boolean;
  syncing: boolean;
  /** Última sincronização completa (botão Sincronizar): tudo da carteira guardado no aparelho. */
  lastFullSyncAt?: string;
  downloading: boolean;
}

export interface FullSyncResult extends SyncResult {
  /** Baixou tudo (clientes, produtos, financeiro, histórico, pedidos)? */
  downloaded: boolean;
}

export interface SyncResult {
  sent: number;
  failed: number;
  stoppedBy?: "offline" | "login";
}

/** Falha de rede (sem sinal, servidor fora do ar), diferente de "o servidor respondeu com erro". */
export function isNetworkError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  const message = err instanceof Error ? err.message : String(err);
  // Aparelho não ativado (trava por aparelho): o pedido fica na fila, igual a sem sinal, até o celular ser ativado.
  if (/^DEVICE_/.test(message)) return true;
  return /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(message);
}

function defaultUuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

type CacheEntry<T> = { value: T; at: string };

export function createOfflineSalesApi(options: {
  api: Omit<SalesApi, "createAdminOrder"> & {
    createAdminOrder(input: CreateAdminOrderInput): Promise<Order | OrderAuthorization>;
    getSalesSync(): Promise<SalesSnapshot>;
  };
  store: KeyValueStore;
  /** Separa os dados por vendedor (id do usuário). */
  namespace: string;
  now?: () => Date;
  uuid?: () => string;
}) {
  const { api, store } = options;
  const now = options.now ?? (() => new Date());
  const uuid = options.uuid ?? defaultUuid;
  const k = (key: string) => `${options.namespace}:${key}`;
  const listeners = new Set<(state: OfflineState) => void>();
  let state: OfflineState = { online: true, queue: [], pendingDrafts: 0, needsLogin: false, syncing: false, downloading: false };
  let syncing: Promise<SyncResult> | null = null;

  const ready = (async () => {
    const [queue, drafts, lastOnlineAt, lastFullSyncAt] = await Promise.all([
      store.get<QueuedOrder[]>(k("queue")),
      store.get<Record<string, OrderDraft>>(k("drafts:pending")),
      store.get<string>(k("lastOnlineAt")),
      store.get<string>(k("lastFullSyncAt")),
    ]);
    state = { ...state, queue: queue ?? [], pendingDrafts: Object.keys(drafts ?? {}).length, lastOnlineAt, lastFullSyncAt };
    emit();
  })();

  function emit() {
    for (const fn of listeners) fn(state);
  }
  function patch(next: Partial<OfflineState>) {
    state = { ...state, ...next };
    emit();
  }
  async function markOnline() {
    const at = now().toISOString();
    if (!state.online || state.lastOnlineAt !== at) patch({ online: true, lastOnlineAt: at });
    await store.set(k("lastOnlineAt"), at);
  }

  async function cached<T>(key: string, call: () => Promise<T>): Promise<T> {
    try {
      const value = await call();
      if (value === null || value === undefined) {
        // 401 sem renovação possível: o login venceu.
        patch({ needsLogin: true });
        return value;
      }
      await store.set(k(`cache:${key}`), { value, at: now().toISOString() } satisfies CacheEntry<T>);
      await markOnline();
      if (state.needsLogin) patch({ needsLogin: false });
      return value;
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      patch({ online: false });
      const hit = await store.get<CacheEntry<T>>(k(`cache:${key}`));
      if (hit) return hit.value;
      throw err;
    }
  }

  async function saveQueue(queue: QueuedOrder[]) {
    await store.set(k("queue"), queue);
    patch({ queue });
  }
  async function pendingDrafts(): Promise<Record<string, OrderDraft>> {
    return (await store.get<Record<string, OrderDraft>>(k("drafts:pending"))) ?? {};
  }
  async function savePendingDrafts(drafts: Record<string, OrderDraft>) {
    await store.set(k("drafts:pending"), drafts);
    patch({ pendingDrafts: Object.keys(drafts).length });
  }
  async function pendingDeletes(): Promise<string[]> {
    return (await store.get<string[]>(k("drafts:deletes"))) ?? [];
  }

  const salesApi: SalesApi = {
    getSalesCustomers: () => cached("customers", () => api.getSalesCustomers()),
    getSalesCustomerOrders: (customerId) => cached(`customerOrders:${customerId}`, () => api.getSalesCustomerOrders(customerId)),
    getSalesCustomerFinance: (customerId) => cached(`customerFinance:${customerId}`, () => api.getSalesCustomerFinance(customerId)),
    getSalesProducts: () => cached("products", () => api.getSalesProducts()),
    getSalesOrders: () => cached("orders", () => api.getSalesOrders()),
    getSalesAuthorizations: () => cached("authorizations", () => api.getSalesAuthorizations()),
    getSalesGoal: () => cached("goal", () => api.getSalesGoal()),
    getSalesMe: () => cached("me", () => api.getSalesMe()),
    getStoreSettings: () => cached("settings", () => api.getStoreSettings()),
    getRegions: (opts) => cached(`regions:${opts?.includeInactive ? "all" : "active"}`, () => api.getRegions(opts)),

    async getOrderDrafts() {
      await ready;
      let server: OrderDraft[] = [];
      try {
        server = (await cached("drafts", () => api.getOrderDrafts())) ?? [];
      } catch (err) {
        if (!isNetworkError(err)) throw err;
      }
      const local = await pendingDrafts();
      const deleted = new Set(await pendingDeletes());
      // Rascunho que já virou pedido na fila não aparece mais como rascunho.
      for (const q of state.queue) if (q.input.draftId) deleted.add(q.input.draftId);
      const merged = new Map<string, OrderDraft>();
      for (const d of server) if (!deleted.has(d.id)) merged.set(d.id, d);
      for (const d of Object.values(local)) if (!deleted.has(d.id)) merged.set(d.id, d);
      return [...merged.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async saveOrderDraft(id: string, input: { customerId: string; data: OrderDraftData }) {
      await ready;
      try {
        const saved = await api.saveOrderDraft(id, input);
        if (saved) {
          const local = await pendingDrafts();
          if (local[id]) {
            delete local[id];
            await savePendingDrafts(local);
          }
          await markOnline();
        }
        return saved;
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        patch({ online: false });
        const draft: OrderDraft = { id, customerId: input.customerId, data: input.data, updatedAt: now().toISOString() };
        await savePendingDrafts({ ...(await pendingDrafts()), [id]: draft });
        return draft;
      }
    },

    async deleteOrderDraft(id: string) {
      await ready;
      const local = await pendingDrafts();
      if (local[id]) {
        delete local[id];
        await savePendingDrafts(local);
      }
      try {
        await api.deleteOrderDraft(id);
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        patch({ online: false });
        await store.set(k("drafts:deletes"), [...new Set([...(await pendingDeletes()), id])]);
      }
    },

    async createAdminOrder(input: CreateAdminOrderInput, meta: QueueMeta = {}) {
      await ready;
      const withId: CreateAdminOrderInput = { ...input, clientRequestId: input.clientRequestId ?? uuid() };
      try {
        const order = await api.createAdminOrder(withId);
        if (order) {
          await markOnline();
          await dropLocalDraft(withId.draftId);
          // Pedido gravado: baixa o estoque no aparelho na hora e busca tudo atualizado em segundo plano (estoque,
          // pedidos, financeiro), sem segurar a tela. Pedido que foi para autorização não mexe no estoque.
          if (!("kind" in order && order.kind === "authorization")) await takeLocalStock(withId);
          void downloadAll().catch(() => undefined);
        }
        return order;
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        patch({ online: false });
        const entry: QueuedOrder = {
          id: withId.clientRequestId!,
          input: withId,
          meta,
          createdAt: now().toISOString(),
          status: "pending",
        };
        await saveQueue([...state.queue.filter((q) => q.id !== entry.id), entry]);
        await dropLocalDraft(withId.draftId);
        // Sem sinal: o pedido fica na fila, mas o estoque do aparelho já desconta pra o vendedor não vender de novo.
        await takeLocalStock(withId);
        return queuedPlaceholder(entry);
      }
    },
  };

  // Desconta do estoque guardado no aparelho as quantidades do pedido (na unidade do produto: embalagem × tamanho).
  // A próxima sincronização traz o número real do servidor e substitui este.
  async function takeLocalStock(input: CreateAdminOrderInput) {
    const entry = await store.get<CacheEntry<SalesProduct[]>>(k("cache:products"));
    if (!entry?.value?.length) return;
    const byId = new Map(input.items.map((i) => [i.productId, i.quantity]));
    const value = entry.value.map((p) => {
      const q = byId.get(p.id);
      if (!q) return p;
      return { ...p, stock: Math.max(0, Math.round((p.stock - q * packSizeOf(p)) * 1000) / 1000) };
    });
    await store.set(k("cache:products"), { ...entry, value });
  }

  async function dropLocalDraft(draftId?: string) {
    if (!draftId) return;
    const local = await pendingDrafts();
    if (local[draftId]) {
      delete local[draftId];
      await savePendingDrafts(local);
    }
  }

  function queuedPlaceholder(entry: QueuedOrder): Order & { queued: true } {
    return {
      id: `fila:${entry.id}`,
      orderNumber: "Na fila",
      customerId: entry.input.customerId,
      items: [],
      shippingAddress: {} as Order["shippingAddress"],
      paymentMethod: entry.input.paymentMethod,
      subtotal: entry.meta.total ?? 0,
      discount: 0,
      shipping: 0,
      total: entry.meta.total ?? 0,
      status: "RELEASED",
      statusHistory: [],
      createdAt: entry.createdAt,
      origin: "painel",
      note: entry.input.note,
      queued: true,
    } as Order & { queued: true };
  }

  // Manda o que ficou no aparelho: exclusões e rascunhos pendentes, depois a fila de pedidos (na ordem em que foram
  // feitos). Para na primeira falha de rede (tenta de novo depois) ou se o login venceu. Pedido recusado pelo servidor
  // (ex.: preço fora da faixa, cliente inativo) fica marcado com o motivo, pra o vendedor abrir como rascunho e corrigir.
  async function runSync(): Promise<SyncResult> {
    await ready;
    patch({ syncing: true });
    const result: SyncResult = { sent: 0, failed: 0 };
    try {
      for (const id of await pendingDeletes()) {
        await api.deleteOrderDraft(id);
        await store.set(k("drafts:deletes"), (await pendingDeletes()).filter((d) => d !== id));
      }
      for (const draft of Object.values(await pendingDrafts())) {
        const saved = await api.saveOrderDraft(draft.id, { customerId: draft.customerId, data: draft.data });
        if (!saved) {
          patch({ needsLogin: true });
          return { ...result, stoppedBy: "login" };
        }
        await dropLocalDraft(draft.id);
      }
      for (const entry of [...state.queue]) {
        if (entry.status !== "pending") continue;
        try {
          const order = await api.createAdminOrder(entry.input);
          if (!order) {
            patch({ needsLogin: true });
            return { ...result, stoppedBy: "login" };
          }
          await saveQueue(state.queue.filter((q) => q.id !== entry.id));
          result.sent++;
        } catch (err) {
          if (isNetworkError(err)) throw err;
          const error = err instanceof Error ? err.message : "ERRO";
          const issues = issuesFromError(err);
          await saveQueue(state.queue.map((q) => (q.id === entry.id ? { ...q, status: "failed", error, issues } : q)));
          result.failed++;
        }
      }
      await markOnline();
      if (state.needsLogin) patch({ needsLogin: false });
      // Subiu pedido da fila: busca estoque, pedidos e financeiro atualizados (quando não é o Sincronizar, que já baixa).
      if (result.sent > 0 && !fullSyncing) void downloadAll().catch(() => undefined);
      return result;
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      patch({ online: false });
      return { ...result, stoppedBy: "offline" };
    } finally {
      patch({ syncing: false });
    }
  }

  // Baixa tudo da carteira numa chamada e grava nas mesmas chaves que as telas leem sem sinal.
  async function downloadAll(): Promise<{ downloaded: boolean; stoppedBy?: "offline" | "login" }> {
    patch({ downloading: true });
    try {
      const snap = await api.getSalesSync();
      if (!snap) {
        patch({ needsLogin: true });
        return { downloaded: false, stoppedBy: "login" };
      }
      const at = snap.syncedAt ?? now().toISOString();
      const put = (key: string, value: unknown) => store.set(k(`cache:${key}`), { value, at } satisfies CacheEntry<unknown>);
      const writes: Promise<void>[] = [
        put("customers", snap.customers),
        put("products", snap.products),
        put("orders", snap.orders),
        put("drafts", snap.drafts),
      ];
      if (snap.authorizations) writes.push(put("authorizations", snap.authorizations));
      if (snap.goal !== undefined) writes.push(put("goal", snap.goal));
      if (snap.me !== undefined) writes.push(put("me", snap.me));
      for (const [id, finance] of Object.entries(snap.finance ?? {})) writes.push(put(`customerFinance:${id}`, finance));
      for (const [id, orders] of Object.entries(snap.customerOrders ?? {})) writes.push(put(`customerOrders:${id}`, orders));
      // Configurações e rotas: chamadas próprias (públicas); se falharem, fica a cópia anterior.
      const [settings, regions] = await Promise.all([
        api.getStoreSettings().catch(() => null),
        api.getRegions({ includeInactive: true }).catch(() => null),
      ]);
      if (settings) writes.push(put("settings", settings));
      if (regions) writes.push(put("regions:all", regions));
      await Promise.all(writes);
      await store.set(k("lastFullSyncAt"), at);
      patch({ lastFullSyncAt: at, needsLogin: false });
      await markOnline();
      return { downloaded: true };
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      patch({ online: false });
      return { downloaded: false, stoppedBy: "offline" };
    } finally {
      patch({ downloading: false });
    }
  }

  let fullSyncing: Promise<FullSyncResult> | null = null;

  return {
    api: salesApi,
    ready,
    /** Botão Sincronizar: primeiro ENVIA o que está no aparelho (fila e rascunhos), depois BAIXA tudo atualizado. */
    syncAll(): Promise<FullSyncResult> {
      fullSyncing ??= (async () => {
        const sent = await (syncing ?? runSync());
        if (sent.stoppedBy) return { ...sent, downloaded: false };
        const down = await downloadAll();
        return { ...sent, downloaded: down.downloaded, stoppedBy: down.stoppedBy };
      })().finally(() => {
        fullSyncing = null;
      });
      return fullSyncing;
    },
    getState: () => state,
    subscribe(fn: (state: OfflineState) => void) {
      listeners.add(fn);
      fn(state);
      return () => {
        listeners.delete(fn);
      };
    },
    sync(): Promise<SyncResult> {
      syncing ??= runSync().finally(() => {
        syncing = null;
      });
      return syncing;
    },
    /** Pedido recusado na fila -> volta a ser rascunho no aparelho (com tudo que foi digitado) pra corrigir e reenviar. */
    async queuedToDraft(id: string): Promise<OrderDraft | null> {
      await ready;
      const entry = state.queue.find((q) => q.id === id);
      if (!entry) return null;
      const draftId = entry.input.draftId ?? uuid();
      const draft: OrderDraft = {
        id: draftId,
        customerId: entry.input.customerId,
        updatedAt: now().toISOString(),
        data: {
          addressId: entry.input.addressId,
          paymentMethod: entry.input.paymentMethod,
          installments: entry.input.installments,
          note: entry.input.note,
          items: entry.input.items,
          returnIssues: entry.issues?.length ? entry.issues : undefined,
          returnMessage: entry.issues?.length ? undefined : entry.error,
        },
      };
      await savePendingDrafts({ ...(await pendingDrafts()), [draftId]: draft });
      await saveQueue(state.queue.filter((q) => q.id !== id));
      return draft;
    },
    async discardQueued(id: string) {
      await ready;
      await saveQueue(state.queue.filter((q) => q.id !== id));
    },
  };
}

export type OfflineSales = ReturnType<typeof createOfflineSalesApi>;

/** Guardado em memória (testes e navegador sem IndexedDB). */
export function memoryStore(): KeyValueStore {
  const map = new Map<string, unknown>();
  return {
    async get<T>(key: string) {
      return map.has(key) ? (structuredClone(map.get(key)) as T) : undefined;
    },
    async set(key, value) {
      map.set(key, structuredClone(value));
    },
    async del(key) {
      map.delete(key);
    },
  };
}
