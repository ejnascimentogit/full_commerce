"use client";

import { ShareOrderButton } from "./ShareOrderButton";
import { useEffect, useState } from "react";
import Link from "next/link";
import type {
  Customer,
  DeliveryRegion,
  Order,
  OrderDraft,
  OrderDraftData,
  SalesProduct,
  StoreSettings,
} from "@ecommerce/types";
import { isOrderAuthorization, userCan, type QueuedResult, customerDisplayName, customerPendingFields } from "@ecommerce/api-client";
import { useSalesApi } from "./sales-api-context";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { money } from "@/lib/whatsapp";
import { ClientePicker } from "@/components/forca-vendas/ClientePicker";
import { FichaCliente } from "@/components/forca-vendas/FichaCliente";
import { nextPreNumber } from "@/lib/pre-number";
import { newDraftId, PedidoEditor } from "@/components/forca-vendas/PedidoEditor";

type Step =
  | { kind: "clientes" }
  | { kind: "ficha"; customer: Customer }
  | { kind: "pedido"; customer: Customer; draft?: OrderDraft; financeBlocked?: boolean }
  | { kind: "enviado"; order: QueuedResult; customer: Customer };

// Fluxo do Novo pedido (carteira -> ficha do cliente -> pedido em abas -> enviado), usado em dois lugares: no painel
// (Comercial -> Vendas -> + Novo pedido) e no app do vendedor (/vendedor/clientes). Quem usa decide pra onde levam
// os links "Ver pedido" e o que fazer depois de enviar.
export function NovoPedidoFlow({
  orderHref,
  onStepChange,
  initialCustomerId,
  initialDraftId,
}: {
  /** Link do botão "Ver pedido" depois de enviar. */
  orderHref: (order: Order) => string;
  /** Avisa em que passo está (o app do vendedor esconde a barra de abas durante a ficha e o pedido). */
  onStepChange?: (kind: "clientes" | "ficha" | "pedido" | "enviado") => void;
  /** Abre direto a ficha deste cliente (ex.: vindo da aba Pedidos do app). */
  initialCustomerId?: string;
  /** Abre direto este rascunho no pedido (ex.: "Editar pedido" de um pedido que voltou no status de retorno). */
  initialDraftId?: string;
}) {
  const { user } = useAdminAuth();
  const api = useSalesApi();
  const allowed = userCan(user, "pedidos.criar");
  const [step, setStep] = useState<Step>({ kind: "clientes" });
  const [holdSeen, setHoldSeen] = useState(false);
  useEffect(() => {
    if (step.kind === "enviado") setHoldSeen(false);
  }, [step.kind]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [drafts, setDrafts] = useState<OrderDraft[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [regions, setRegions] = useState<DeliveryRegion[]>([]);
  const [products, setProducts] = useState<SalesProduct[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!user || !allowed) return;
    setLoading(true);
    Promise.all([
      api.getSalesCustomers(),
      api.getOrderDrafts(),
      api.getStoreSettings(),
    ])
      .then(([c, d, s]) => {
        setCustomers(c ?? []);
        // Pré-pedido sem item nenhum (o vendedor saiu sem digitar nada) não fica em "Pedidos em digitação".
        const empty = (d ?? []).filter((x) => x.data.items.length === 0 && x.id !== initialDraftId);
        for (const x of empty) api.deleteOrderDraft(x.id).catch(() => undefined);
        setDrafts((d ?? []).filter((x) => !empty.includes(x)));
        setSettings(s);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
    api
      .getRegions({ includeInactive: true })
      .then((r) => setRegions(r ?? []))
      .catch(() => setRegions([]));
  }, [user, allowed, api]);

  // A tabela de produtos carrega assim que o vendedor abre a ficha, pra já estar pronta quando ele iniciar o pedido.
  useEffect(() => {
    if (step.kind !== "ficha" && step.kind !== "pedido") return;
    if (products !== null) return;
    api
      .getSalesProducts()
      .then((p) => setProducts(p ?? []))
      .catch(() => setProducts([]));
  }, [step.kind, products, api]);

  async function deleteDraft(draft: OrderDraft) {
    await api.deleteOrderDraft(draft.id).catch(() => undefined);
    setDrafts((current) => current.filter((d) => d.id !== draft.id));
  }

  function rememberDraft(saved: OrderDraft) {
    setDrafts((current) => [
      saved,
      ...current.filter((d) => d.id !== saved.id),
    ]);
  }

  useEffect(() => {
    onStepChange?.(step.kind);
  }, [step.kind, onStepChange]);

  // Iniciar pedido: o pedido nasce como rascunho com pré-numeração e fica salvo; atualizar a página ou fechar o app
  // reabre do mesmo ponto (o endereço da página guarda o rascunho aberto).
  // Cadastro incompleto nunca abre pedido (nem rascunho antigo): vai para a ficha, que mostra o que falta.
  function openOrder(customer: Customer, draft: OrderDraft, financeBlocked?: boolean) {
    if (customerPendingFields(customer).length) {
      setStep({ kind: "ficha", customer });
      return;
    }
    setStep({ kind: "pedido", customer, draft, financeBlocked });
  }

  async function startOrder(customer: Customer, financeBlocked?: boolean) {
    if (customerPendingFields(customer).length) {
      setStep({ kind: "ficha", customer });
      return;
    }
    const id = newDraftId();
    const data: OrderDraftData = { items: [], preNumber: user ? nextPreNumber(user.id) : undefined };
    let draft: OrderDraft = { id, customerId: customer.id, data, updatedAt: new Date().toISOString() };
    try {
      const saved = await api.saveOrderDraft(id, { customerId: customer.id, data });
      if (saved) draft = saved;
    } catch {
      // sem conseguir salvar agora: segue com o rascunho em memória; o salvamento automático tenta de novo
    }
    rememberDraft(draft);
    setStep({ kind: "pedido", customer, draft, financeBlocked });
  }

  // Guarda no endereço onde o vendedor está (ficha do cliente ou pedido aberto): puxar pra atualizar não volta pro início.
  useEffect(() => {
    if (typeof window === "undefined" || loading) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("cliente");
    url.searchParams.delete("rascunho");
    if (step.kind === "ficha") url.searchParams.set("cliente", step.customer.id);
    if (step.kind === "pedido" && step.draft) url.searchParams.set("rascunho", step.draft.id);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url.href);
  }, [step, loading]);

  useEffect(() => {
    if (!initialDraftId || step.kind !== "clientes") return;
    const draft = drafts.find((d) => d.id === initialDraftId);
    const customer = draft && customers.find((c) => c.id === draft.customerId);
    if (draft && customer) openOrder(customer, draft, customer.financeBlocked);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao carregar a carteira e os rascunhos
  }, [drafts, customers, initialDraftId]);

  useEffect(() => {
    if (!initialCustomerId || step.kind !== "clientes") return;
    const customer = customers.find((c) => c.id === initialCustomerId);
    if (customer) setStep({ kind: "ficha", customer });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao carregar a carteira
  }, [customers, initialCustomerId]);

  return (
    <div>
      {user && !allowed ? (
        <p className="text-sm text-slate-600 bg-white border border-slate-200 rounded-lg p-4">
          Seu perfil não tem a permissão &ldquo;Digitar pedido (força de
          vendas)&rdquo;. Peça ao administrador em Configurações → Perfis de
          acesso.
        </p>
      ) : loadError ? (
        <p className="text-sm text-red-700 bg-red-50 rounded-lg p-4">
          Não deu para carregar a carteira. Atualize a página.
        </p>
      ) : step.kind === "clientes" ? (
        <ClientePicker
          customers={customers}
          drafts={drafts}
          loading={loading}
          onPick={(customer) => setStep({ kind: "ficha", customer })}
          onResumeDraft={(draft) => {
            const customer = customers.find((c) => c.id === draft.customerId);
            if (customer) openOrder(customer, draft, customer.financeBlocked);
          }}
          onDeleteDraft={deleteDraft}
        />
      ) : step.kind === "ficha" ? (
        <FichaCliente
          key={step.customer.id}
          customer={step.customer}
          settings={settings}
          regions={regions}
          onBack={() => setStep({ kind: "clientes" })}
          onStart={(finance) => startOrder(step.customer, finance?.summary.blocked ?? step.customer.financeBlocked)}
        />
      ) : step.kind === "pedido" && settings && user ? (
        <PedidoEditor
          key={step.draft?.id ?? step.customer.id}
          user={user}
          customer={step.customer}
          settings={settings}
          products={products}
          draft={step.draft}
          financeBlocked={step.financeBlocked}
          onBack={(emptyDraftId) => {
            // Voltou sem item nenhum: o pré-pedido vazio não fica na lista de rascunhos.
            const empty = emptyDraftId && drafts.find((d) => d.id === emptyDraftId);
            if (empty) deleteDraft(empty);
            setStep({ kind: "ficha", customer: step.customer });
          }}
          onDraftSaved={rememberDraft}
          onSent={(order) => {
            setDrafts((current) =>
              current.filter((d) => d.id !== step.draft?.id),
            );
            setStep({ kind: "enviado", order, customer: step.customer });
          }}
        />
      ) : step.kind === "enviado" && isOrderAuthorization(step.order) ? (
        <div className="bg-white border border-amber-300 rounded-lg p-6 text-center">
          <p className="text-4xl mb-2" aria-hidden>
            ⏳
          </p>
          <h2 className="text-lg font-semibold text-slate-900">Pedido aguardando autorização do comercial</h2>
          <p className="text-sm text-slate-600 mt-1">
            {customerDisplayName(step.customer)} · {money(step.order.total)}. Tem preço fora da faixa ou diferente do preço da empresa: o supervisor ou o
            gerente vai autorizar ou não. A resposta aparece na aba Pedidos.
          </p>
          <ul className="text-xs text-left text-amber-800 bg-amber-50 rounded-md p-3 mt-3 space-y-1">
            {step.order.issues.map((i) => (
              <li key={i.productId}>
                ⚠ {i.sku ? `Cód. ${i.sku} · ` : ""}
                {i.name}: {i.message}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setStep({ kind: "clientes" })}
            className="mt-5 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium px-4 py-2.5 rounded-md"
          >
            Novo pedido
          </button>
        </div>
      ) : step.kind === "enviado" && !isOrderAuthorization(step.order) ? (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-center">
          {step.order.financialHold && !holdSeen && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6">
              <div className="bg-white rounded-xl p-6 max-w-sm w-full text-center" role="alertdialog" aria-label="Pedido aguardando o financeiro">
                <p className="text-4xl mb-2" aria-hidden>
                  ⏳
                </p>
                <h3 className="text-lg font-semibold text-slate-900">Pedido enviado</h3>
                <p className="text-sm text-slate-600 mt-2">Aguardando liberação do financeiro: o cliente tem título vencido.</p>
                <button type="button" onClick={() => setHoldSeen(true)} className="mt-5 w-full bg-brand-600 text-white font-medium rounded-md py-2.5">
                  Ok
                </button>
              </div>
            </div>
          )}
          <p className="text-4xl mb-2" aria-hidden>
            {step.order.queued ? "📶" : step.order.financialHold ? "⏳" : "✅"}
          </p>
          <h2 className="text-lg font-semibold text-slate-900">
            {step.order.queued
              ? "Pedido salvo no aparelho"
              : step.order.financialHold
                ? `Pedido ${step.order.orderNumber} aguardando o financeiro`
                : `Pedido ${step.order.orderNumber} enviado`}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {step.order.queued
              ? `${customerDisplayName(step.customer)} · ${money(step.order.total)}. Sem internet agora: ele vai sozinho quando o sinal voltar.`
              : `${customerDisplayName(step.customer)} · ${step.order.items.length} ${step.order.items.length === 1 ? "item" : "itens"} · ${money(step.order.total)}`}
          </p>
          <div className="mt-5 max-w-sm mx-auto">
            <ShareOrderButton order={step.order} customerName={customerDisplayName(step.customer)} phone={step.customer.phone} />
          </div>
          <div className="flex flex-col sm:flex-row gap-2 justify-center mt-2">
            <Link
              href={step.order.queued ? orderHref({ ...step.order, id: "" }) : orderHref(step.order)}
              className="border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium px-4 py-2.5 rounded-md"
            >
              Ver pedido
            </Link>
            <button
              type="button"
              onClick={() => setStep({ kind: "clientes" })}
              className="bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium px-4 py-2.5 rounded-md"
            >
              Novo pedido
            </button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-500">Carregando…</p>
      )}
    </div>
  );
}
