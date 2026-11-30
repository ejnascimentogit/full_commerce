import { describe, expect, it, vi } from "vitest";
import type { CreateAdminOrderInput, Order } from "@ecommerce/types";
import { createOfflineSalesApi, isNetworkError, memoryStore } from "./offline-sales";

const offline = () => Promise.reject(new TypeError("Failed to fetch"));

function fakeApi() {
  let online = true;
  let n = 0;
  const created: CreateAdminOrderInput[] = [];
  const serverDrafts = new Map<string, { id: string; customerId: string; data: unknown; updatedAt: string }>();
  const call = <T>(fn: () => T) => (online ? Promise.resolve(fn()) : offline());
  const api = {
    setOnline: (v: boolean) => (online = v),
    created,
    serverDrafts,
    getSalesCustomers: vi.fn(() => call(() => [{ id: "c1", name: "Cliente 1" }])),
    getSalesCustomerOrders: vi.fn(() => call(() => [])),
    getSalesCustomerFinance: vi.fn(() => call(() => ({ receivables: [], summary: { blocked: false }, allowBlockedCustomerOrders: false }))),
    getSalesProducts: vi.fn(() => call(() => [{ id: "p1", name: "Arroz" }])),
    getSalesOrders: vi.fn(() => call(() => [])),
    getStoreSettings: vi.fn(() => call(() => ({ brandColor: "#000" }))),
    getRegions: vi.fn(() => call(() => [])),
    getOrderDrafts: vi.fn(() => call(() => [...serverDrafts.values()])),
    saveOrderDraft: vi.fn((id: string, input: { customerId: string; data: unknown }) =>
      call(() => {
        const d = { id, customerId: input.customerId, data: input.data, updatedAt: "2026-11-28T10:00:00Z" };
        serverDrafts.set(id, d);
        return d;
      }),
    ),
    deleteOrderDraft: vi.fn((id: string) => call(() => void serverDrafts.delete(id))),
    getSalesSync: vi.fn(() =>
      call(() => ({
        syncedAt: "2026-11-28T15:00:00.000Z",
        customers: [{ id: "c1", name: "Cliente 1" }, { id: "c2", name: "Cliente 2" }],
        products: [{ id: "p1", name: "Arroz" }, { id: "p2", name: "Feijão" }],
        orders: [{ id: "o9" }],
        drafts: [],
        finance: { c1: { receivables: [], summary: { blocked: true }, allowBlockedCustomerOrders: false }, c2: { receivables: [], summary: { blocked: false }, allowBlockedCustomerOrders: false } },
        customerOrders: { c1: [{ id: "o9" }], c2: [] },
      })),
    ),
    createAdminOrder: vi.fn((input: CreateAdminOrderInput) =>
      call(() => {
        // Servidor idempotente: mesmo clientRequestId devolve o mesmo pedido.
        const existing = created.findIndex((c) => c.clientRequestId === input.clientRequestId);
        if (existing >= 0) return { id: `o${existing + 1}`, orderNumber: `PED-${existing + 1}` } as Order;
        created.push(input);
        n++;
        return { id: `o${n}`, orderNumber: `PED-${n}` } as Order;
      }),
    ),
  };
  return api;
}

const input = (over: Partial<CreateAdminOrderInput> = {}): CreateAdminOrderInput => ({
  customerId: "c1",
  addressId: "a1",
  paymentMethod: "pix",
  items: [{ productId: "p1", quantity: 2, discountPercent: 0 }],
  ...over,
});

function setup() {
  const api = fakeApi();
  const store = memoryStore();
  let id = 0;
  const offlineApi = createOfflineSalesApi({ api: api as never, store, namespace: "u1", uuid: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}` });
  return { api, store, offlineApi };
}

describe("estoque no aparelho", () => {
  it("pedido sem sinal já desconta o estoque guardado; com sinal, desconta e baixa tudo de novo do servidor", async () => {
    const { api, offlineApi } = setup();
    let up = true;
    api.getSalesProducts.mockImplementation(() =>
      up ? Promise.resolve([{ id: "p1", name: "Arroz", stock: 10, unitType: "un", isVariableWeight: false }] as never) : (offline() as never),
    );
    await offlineApi.api.getSalesProducts();

    api.setOnline(false);
    up = false;
    await offlineApi.api.createAdminOrder(input({ items: [{ productId: "p1", quantity: 3, discountPercent: 0 }] }));
    expect((await offlineApi.api.getSalesProducts())[0].stock).toBe(7);

    api.setOnline(true);
    up = true;
    api.getSalesSync.mockClear();
    await offlineApi.api.createAdminOrder(input({ items: [{ productId: "p1", quantity: 2, discountPercent: 0 }] }));
    await new Promise((r) => setTimeout(r, 0));
    expect(api.getSalesSync).toHaveBeenCalled();
  });

  it("produto por caixa desconta caixas × unidades da caixa", async () => {
    const { api, offlineApi } = setup();
    let up = true;
    api.getSalesProducts.mockImplementation(() =>
      up ? Promise.resolve([{ id: "p1", name: "Leite", stock: 54, unitType: "un", boxQuantity: 27, isVariableWeight: false }] as never) : (offline() as never),
    );
    await offlineApi.api.getSalesProducts();
    api.setOnline(false);
    up = false;
    await offlineApi.api.createAdminOrder(input({ items: [{ productId: "p1", quantity: 1, discountPercent: 0 }] }));
    expect((await offlineApi.api.getSalesProducts())[0].stock).toBe(27);
  });
});

describe("app do vendedor sem internet", () => {
  it("reconhece falha de rede", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new Error("Load failed"))).toBe(true);
    expect(isNetworkError(new Error("PRICE_BELOW_MIN"))).toBe(false);
  });

  it("sem sinal, as telas usam a última cópia guardada", async () => {
    const { api, offlineApi } = setup();
    expect(await offlineApi.api.getSalesProducts()).toHaveLength(1);
    api.setOnline(false);
    expect(await offlineApi.api.getSalesProducts()).toEqual([{ id: "p1", name: "Arroz" }]);
    expect(offlineApi.getState().online).toBe(false);
    await expect(offlineApi.api.getSalesOrders()).rejects.toThrow(TypeError); // nunca carregou com sinal
  });

  it("pedido sem sinal vai pra fila e sobe sozinho quando volta, sem duplicar", async () => {
    const { api, offlineApi } = setup();
    api.setOnline(false);
    const result = await offlineApi.api.createAdminOrder(input(), { customerName: "Cliente 1", total: 50 });
    expect(result.queued).toBe(true);
    expect(offlineApi.getState().queue).toHaveLength(1);

    api.setOnline(true);
    expect(await offlineApi.sync()).toEqual({ sent: 1, failed: 0 });
    expect(offlineApi.getState().queue).toHaveLength(0);
    expect(api.created).toHaveLength(1);
    expect(api.created[0].clientRequestId).toMatch(/^00000000-/);

    // Se a resposta tivesse se perdido e o mesmo pedido fosse reenviado, o servidor devolve o mesmo (sem duplicar).
    await api.createAdminOrder(api.created[0]);
    expect(api.created).toHaveLength(1);
  });

  it("queda no meio da fila: para e tenta de novo depois", async () => {
    const { api, offlineApi } = setup();
    api.setOnline(false);
    await offlineApi.api.createAdminOrder(input());
    await offlineApi.api.createAdminOrder(input({ customerId: "c2" }));
    expect(await offlineApi.sync()).toEqual({ sent: 0, failed: 0, stoppedBy: "offline" });
    expect(offlineApi.getState().queue).toHaveLength(2);
    api.setOnline(true);
    expect((await offlineApi.sync()).sent).toBe(2);
  });

  it("pedido recusado pelo servidor fica marcado e pode voltar a ser rascunho", async () => {
    const { api, offlineApi } = setup();
    api.setOnline(false);
    await offlineApi.api.createAdminOrder(input({ note: "urgente" }));
    api.setOnline(true);
    api.createAdminOrder.mockImplementationOnce(() => Promise.reject(new Error("PRICE_BELOW_MIN")));
    expect(await offlineApi.sync()).toEqual({ sent: 0, failed: 1 });
    const [failed] = offlineApi.getState().queue;
    expect(failed).toMatchObject({ status: "failed", error: "PRICE_BELOW_MIN" });

    const draft = await offlineApi.queuedToDraft(failed.id);
    expect(draft?.data).toMatchObject({ note: "urgente", items: [{ productId: "p1", quantity: 2 }] });
    expect(offlineApi.getState().queue).toHaveLength(0);
    expect((await offlineApi.api.getOrderDrafts()).map((d) => d.id)).toContain(draft!.id);
  });

  it("rascunho salvo sem sinal fica no aparelho e sobe na sincronização", async () => {
    const { api, offlineApi } = setup();
    api.setOnline(false);
    await offlineApi.api.saveOrderDraft("d1", { customerId: "c1", data: { items: [] } });
    expect(offlineApi.getState().pendingDrafts).toBe(1);
    expect((await offlineApi.api.getOrderDrafts()).map((d) => d.id)).toEqual(["d1"]);
    api.setOnline(true);
    await offlineApi.sync();
    expect(api.serverDrafts.has("d1")).toBe(true);
    expect(offlineApi.getState().pendingDrafts).toBe(0);
  });

  it("rascunho que virou pedido na fila some da lista de rascunhos", async () => {
    const { api, offlineApi } = setup();
    await offlineApi.api.saveOrderDraft("d1", { customerId: "c1", data: { items: [] } });
    api.setOnline(false);
    await offlineApi.api.createAdminOrder(input({ draftId: "d1" }));
    expect((await offlineApi.api.getOrderDrafts()).map((d) => d.id)).toEqual([]);
  });

  it("login vencido (resposta vazia) para a fila e avisa", async () => {
    const { api, offlineApi } = setup();
    api.setOnline(false);
    await offlineApi.api.createAdminOrder(input());
    api.setOnline(true);
    api.createAdminOrder.mockImplementationOnce(() => Promise.resolve(null as unknown as Order));
    expect((await offlineApi.sync()).stoppedBy).toBe("login");
    expect(offlineApi.getState()).toMatchObject({ needsLogin: true });
    expect(offlineApi.getState().queue).toHaveLength(1);
  });

  it("cada vendedor tem a própria fila no mesmo aparelho", async () => {
    const api = fakeApi();
    const store = memoryStore();
    const a = createOfflineSalesApi({ api: api as never, store, namespace: "vendedor-a" });
    api.setOnline(false);
    await a.api.createAdminOrder(input());
    const b = createOfflineSalesApi({ api: api as never, store, namespace: "vendedor-b" });
    await b.ready;
    expect(a.getState().queue).toHaveLength(1);
    expect(b.getState().queue).toHaveLength(0);
  });
});

describe("botão Sincronizar", () => {
  it("baixa tudo da carteira: sem sinal, até o financeiro de cliente nunca aberto está no aparelho", async () => {
    const { api, offlineApi } = setup();
    const result = await offlineApi.syncAll();
    expect(result).toMatchObject({ sent: 0, failed: 0, downloaded: true });
    expect(offlineApi.getState().lastFullSyncAt).toBe("2026-11-28T15:00:00.000Z");
    api.setOnline(false);
    expect((await offlineApi.api.getSalesProducts()).map((p) => p.id)).toEqual(["p1", "p2"]);
    expect((await offlineApi.api.getSalesCustomerFinance("c1")).summary.blocked).toBe(true);
    expect(await offlineApi.api.getSalesCustomerOrders("c1")).toEqual([{ id: "o9" }]);
  });

  it("envia a fila antes de baixar; sem sinal não baixa nada", async () => {
    const { api, offlineApi } = setup();
    api.setOnline(false);
    await offlineApi.api.createAdminOrder(input());
    expect(await offlineApi.syncAll()).toMatchObject({ downloaded: false, stoppedBy: "offline" });
    api.setOnline(true);
    expect(await offlineApi.syncAll()).toMatchObject({ sent: 1, downloaded: true });
    expect(api.createAdminOrder.mock.invocationCallOrder[0]).toBeLessThan(api.getSalesSync.mock.invocationCallOrder[0]);
  });
});

describe("status de retorno", () => {
  it("guarda as divergências item a item e leva pro rascunho pra corrigir", async () => {
    const { api, offlineApi } = setup();
    api.setOnline(false);
    await offlineApi.api.createAdminOrder(input());
    api.setOnline(true);
    const issue = { productId: "p1", sku: "100011", name: "Arroz", code: "PRICE_CHANGED", sentPrice: 10, companyPrice: 11, message: "Preço divergente" };
    api.createAdminOrder.mockImplementationOnce(() => Promise.reject(Object.assign(new Error("PRICE_CHANGED"), { details: { issues: [issue] } })));
    await offlineApi.sync();
    const [failed] = offlineApi.getState().queue;
    expect(failed.issues).toEqual([issue]);
    const draft = await offlineApi.queuedToDraft(failed.id);
    expect(draft?.data.returnIssues).toEqual([issue]);
  });
});

describe("bloqueio comercial", () => {
  it("pedido da fila que caiu em autorização sai da fila (o servidor guardou)", async () => {
    const { api, offlineApi } = setup();
    api.setOnline(false);
    await offlineApi.api.createAdminOrder(input());
    api.setOnline(true);
    api.createAdminOrder.mockImplementationOnce(() => Promise.resolve({ kind: "authorization", id: "a1", status: "pending", issues: [] } as never));
    const result = await offlineApi.sync();
    expect(result.sent).toBe(1);
    expect(offlineApi.getState().queue).toEqual([]);
  });
});

describe("trava por aparelho", () => {
  it("aparelho não ativado deixa o pedido na fila (igual a sem sinal)", async () => {
    const { isNetworkError } = await import("./offline-sales");
    expect(isNetworkError(new Error("DEVICE_NOT_ACTIVATED"))).toBe(true);
    expect(isNetworkError(new Error("DEVICE_REVOKED"))).toBe(true);
    expect(isNetworkError(new Error("PRICE_CHANGED"))).toBe(false);
  });
});

