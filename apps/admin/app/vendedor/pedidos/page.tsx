"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { OrderAuthorization, OrderStatus, SalesOrder } from "@ecommerce/types";
import { OrderTimeline } from "@/components/forca-vendas/OrderTimeline";
import { ShareOrderButton } from "@/components/forca-vendas/ShareOrderButton";
import { customerNumber, formatItemQuantity, ORDER_BLOCK_REASON_LABEL, ORDER_STATUS_LABEL, PAYMENT_METHOD_LABEL } from "@ecommerce/api-client";
import { money } from "@/lib/whatsapp";
import { useSalesApi } from "@/components/forca-vendas/sales-api-context";
import { useVendedorChrome } from "@/components/vendedor/VendedorShell";

// Motivos de recusa que o servidor devolve ao enviar a fila (mesmos códigos do Novo pedido).
const REFUSAL: Record<string, string> = {
  PRICE_CHANGED: "preço divergente (a empresa mudou o preço)",
  CUSTOMER_INCOMPLETE: "cadastro do cliente incompleto",
  ORDER_ITEMS_REJECTED: "itens com divergência",
  PRICE_BELOW_MIN: "desconto acima do máximo permitido",
  PRICE_ABOVE_MAX: "acréscimo acima do máximo permitido",
  BELOW_MIN_ORDER_VALUE: "abaixo do pedido mínimo",
  CUSTOMER_INACTIVE: "cliente inativo",
  CUSTOMER_NOT_FOUND: "cliente fora da sua carteira",
  PRODUCT_NOT_FOUND: "um produto saiu de linha",
  PLAN_CHANGE_FORBIDDEN: "plano de pagamento não permitido",
  PAYMENT_METHOD_DISABLED: "forma de pagamento desligada",
  ADDRESS_NOT_FOUND: "endereço de entrega inválido",
  CUSTOMER_BLOCKED: "cliente bloqueado por título vencido — contate o financeiro",
};

// App do vendedor -> Pedidos: barra de período (90 dias ou um mês, com o total) e os pedidos dos clientes da carteira (90 dias), com filtro por situação e
// detalhe ao tocar. Pedido novo começa pela ficha do cliente (aba Clientes).
type Filtro = "todos" | OrderStatus;

// Situação do pedido (mesmo fluxo do ERP): Bloqueado -> Liberado -> Montado -> Faturado -> Em entrega -> Entregue.
// Pagamento não é status (é do financeiro); o bloqueio mostra o motivo.
const TONE: Record<OrderStatus, string> = {
  BLOCKED: "bg-red-600 text-white",
  RELEASED: "bg-sky-50 text-sky-700",
  ASSEMBLED: "bg-violet-50 text-violet-700",
  INVOICED: "bg-indigo-50 text-indigo-700",
  OUT_FOR_DELIVERY: "bg-amber-50 text-amber-700",
  DELIVERED: "bg-green-50 text-green-700",
  CANCELLED: "bg-slate-100 text-slate-500",
};
type SellerStage = { key: OrderStatus; label: string; tone: string; step: number };
function sellerStage(o: SalesOrder): SellerStage {
  const step = STEPS_STATUS.indexOf(o.status);
  if (o.status === "BLOCKED") {
    const reasons = o.blockReasons?.length ? o.blockReasons : o.financialHold ? (["financeiro"] as const) : [];
    const why = reasons.map((r) => SHORT_REASON[r]).join(", ");
    return { key: "BLOCKED", label: `Bloqueado${why ? ` · ${why}` : ""}`, tone: TONE.BLOCKED, step: -1 };
  }
  return { key: o.status, label: ORDER_STATUS_LABEL[o.status], tone: TONE[o.status], step };
}
// Faixa lateral e avatar na cor do status (layout da família Full).
const STRIPE: Record<OrderStatus, string> = {
  BLOCKED: "#DC2626",
  RELEASED: "#1F6FA8",
  ASSEMBLED: "#6B46C1",
  INVOICED: "#4D6B00",
  OUT_FOR_DELIVERY: "#B4560F",
  DELIVERED: "#067A45",
  CANCELLED: "#94A3B8",
};
const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const monthKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 7);
// Busca da aba Pedidos: nome do cliente, código do cliente, nº do pedido (ou pré-número) e data ("29/11", "29/11/2026"
// ou "2026-11-29"). Sem acento e sem diferença de maiúscula.
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function orderMatches(o: SalesOrder, query: string, customerCode?: string): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  const date = new Date(o.createdAt);
  const br = date.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }); // 29/11/2026
  const iso = date.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); // 2026-11-29
  const digits = q.replace(/\D/g, "");
  return (
    fold(o.customerName ?? "").includes(q) ||
    fold(o.orderNumber).includes(q) ||
    (!!o.preNumber && o.preNumber.includes(q)) ||
    (!!customerCode && !!digits && digits === q && customerCode.includes(digits)) ||
    (!!digits && o.orderNumber.replace(/\D/g, "").includes(digits) && digits === q) ||
    br.startsWith(q) ||
    br.includes(q) ||
    iso.includes(q)
  );
}
const SHORT_REASON: Record<string, string> = { financeiro: "financeiro", pagamento: "pagamento", estoque: "estoque", cadastro: "cadastro" };
const STEPS_STATUS: OrderStatus[] = ["RELEASED", "ASSEMBLED", "INVOICED", "OUT_FOR_DELIVERY", "DELIVERED"];

function PedidosInner() {
  const params = useSearchParams();
  const router = useRouter();
  const api = useSalesApi();
  const { offline, offlineState } = useVendedorChrome();
  const queue = offlineState?.queue ?? [];
  const [orders, setOrders] = useState<SalesOrder[] | null>(null);
  const [error, setError] = useState(false);
  // ?filtro=atencao (vem do aviso da Início) abre já nos bloqueados.
  const [filtro, setFiltro] = useState<Filtro>(params.get("filtro") === "atencao" ? "BLOCKED" : "todos");
  const [period, setPeriod] = useState<string>("tudo");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(params.get("pedido"));
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [returnId, setReturnId] = useState<string | null>(null);
  const [authorizations, setAuthorizations] = useState<OrderAuthorization[]>([]);
  // Código do cliente (ex.: 1004) por id, pra mostrar na linha e buscar por ele.
  const [codes, setCodes] = useState<Map<string, string>>(new Map());
  const [authId, setAuthId] = useState<string | null>(null);
  const openAuth = authorizations.find((a) => a.id === authId);
  const returned = queue.find((q) => q.id === returnId);

  // Recarrega quando a fila esvazia (pedido que estava no aparelho acabou de subir).
  const pendingCount = queue.length;
  useEffect(() => {
    api
      .getSalesOrders()
      .then((o) => {
        setOrders(o ?? []);
        setError(false);
      })
      .catch(() => setError(true));
    api
      .getSalesCustomers()
      .then((list) => setCodes(new Map((list ?? []).filter((c) => c.code).map((c) => [c.id, customerNumber(c.code!)]))))
      .catch(() => undefined);
    api
      .getSalesAuthorizations()
      .then((a) => setAuthorizations(a ?? []))
      .catch(() => undefined);
  }, [api, pendingCount, offlineState?.lastFullSyncAt]);
  // Aguardando o comercial e não autorizados (últimos 15 dias) ficam no topo.
  const recentAuth = authorizations.filter(
    (a) => a.status === "pending" || (a.status === "rejected" && Date.now() - new Date(a.decidedAt ?? a.createdAt).getTime() < 15 * 86_400_000),
  );

  // Barra de período: padrão "90 dias" (tudo que o aparelho tem) ou um mês; o total é do período, sem os cancelados.
  const months = useMemo(() => [...new Set((orders ?? []).map((o) => monthKey(o.createdAt)))].sort().reverse(), [orders]);
  const inPeriod = useMemo(() => (orders ?? []).filter((o) => period === "tudo" || monthKey(o.createdAt) === period), [orders, period]);
  const periodTotal = inPeriod.filter((o) => o.status !== "CANCELLED").reduce((s, o) => s + o.total, 0);
  const countBy = useMemo(() => {
    const m = new Map<Filtro, number>([["todos", inPeriod.length]]);
    for (const o of inPeriod) m.set(sellerStage(o).key, (m.get(sellerStage(o).key) ?? 0) + 1);
    return m;
  }, [inPeriod]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inPeriod.filter((o) => {
      if (filtro !== "todos" && sellerStage(o).key !== filtro) return false;
      if (!q) return true;
      return orderMatches(o, q, codes.get(o.customerId));
    });
  }, [inPeriod, filtro, query]);

  const open = (orders ?? []).find((o) => o.id === openId);

  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 flex-1">
          {["tudo", ...months].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setPeriod(m)}
              className={`shrink-0 text-xs font-medium rounded-full px-3 py-1.5 border ${
                period === m ? "bg-[var(--full-navy)] text-white border-[var(--full-navy)]" : "bg-white text-slate-600 border-slate-300"
              }`}
            >
              {m === "tudo" ? "90 dias" : `${MONTHS[Number(m.slice(5, 7)) - 1]}${m.slice(0, 4) !== String(new Date().getFullYear()) ? ` ${m.slice(0, 4)}` : ""}`}
            </button>
          ))}
        </div>
        <p className="shrink-0 text-right leading-tight">
          <span className="block text-sm font-extrabold text-slate-900 tabular-nums">{money(periodTotal)}</span>
          <span className="block text-[10.5px] uppercase tracking-[.05em] text-slate-500">no período</span>
        </p>
      </div>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Cliente, código, nº do pedido ou data"
        className="w-full border border-slate-300 rounded-md px-3 py-2.5 text-sm mb-2 bg-white"
      />
      <div className="flex gap-2 overflow-x-auto mb-3 -mx-1 px-1">
        {(
          [
            ["todos", "Todos"],
            ["BLOCKED", "Bloqueados"],
            ["RELEASED", "Liberados"],
            ["ASSEMBLED", "Montados"],
            ["INVOICED", "Faturados"],
            ["OUT_FOR_DELIVERY", "Em entrega"],
            ["DELIVERED", "Entregues"],
            ["CANCELLED", "Cancelados"],
          ] as [Filtro, string][]
        )
          .filter(([id]) => id === "todos" || id === filtro || (countBy.get(id) ?? 0) > 0)
          .map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFiltro(id)}
            className={`shrink-0 text-xs font-medium rounded-full px-3 py-1.5 border ${
              filtro === id ? "bg-[var(--full-navy)] text-white border-[var(--full-navy)]" : "bg-white text-slate-600 border-slate-300"
            }`}
          >
            {label}{" "}
            <b className={filtro === id ? "text-[var(--full-green)]" : id === "BLOCKED" ? "text-red-600" : "text-[var(--full-ink)]"}>{countBy.get(id) ?? 0}</b>
          </button>
        ))}
      </div>

      {queue.length > 0 && (
        <section className="mb-4">
          <h2 className="text-sm font-semibold text-slate-700 mb-2">No aparelho (não transmitidos)</h2>
          <ul className="bg-white border border-amber-300 rounded-lg divide-y divide-slate-100">
            {queue.map((q) => {
              const failed = q.status === "failed";
              return (
                <li key={q.id}>
                  <button
                    type="button"
                    disabled={!failed}
                    onClick={() => setReturnId(q.id)}
                    className={`w-full text-left px-4 py-3 flex items-center gap-3 ${failed ? "bg-red-50 border-l-4 border-red-500" : ""}`}
                  >
                    {failed && (
                      <span className="text-red-600 text-lg leading-none shrink-0" aria-label="Retorno com problema">
                        ⚠
                      </span>
                    )}
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-slate-900 truncate">{q.meta.customerName ?? "Cliente"}</span>
                      <span className="block text-xs text-slate-500">
                        {new Date(q.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} · {q.input.items.length}{" "}
                        {q.input.items.length === 1 ? "item" : "itens"}
                      </span>
                      {failed && (
                        <span className="block text-xs text-red-700 font-medium">
                          Não sincronizado: {q.issues?.length ? `${q.issues.length} ${q.issues.length === 1 ? "item com divergência" : "itens com divergência"}` : REFUSAL[q.error ?? ""] ?? q.error} — toque para ver
                        </span>
                      )}
                    </span>
                    <span className="text-right shrink-0">
                      {q.meta.total != null && <span className="block text-sm font-semibold text-slate-900">{money(q.meta.total)}</span>}
                      <span className={`inline-block text-[11px] px-2 py-0.5 rounded-full mt-0.5 ${failed ? "bg-red-600 text-white" : "bg-amber-50 text-amber-700"}`}>
                        {failed ? "Retorno" : "Aguardando sinal"}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {recentAuth.length > 0 && (
        <section className="mb-4">
          <h2 className="text-sm font-semibold text-slate-700 mb-2">Bloqueio comercial (preço)</h2>
          <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            {recentAuth.map((a) => {
              const rejected = a.status === "rejected";
              return (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => setAuthId(a.id)}
                    className={`w-full text-left px-4 py-3 flex items-center gap-3 ${rejected ? "bg-red-50 border-l-4 border-red-500" : "bg-amber-50/50 border-l-4 border-amber-400"}`}
                  >
                    <span className={`text-lg leading-none shrink-0 ${rejected ? "text-red-600" : "text-amber-600"}`} aria-hidden>
                      {rejected ? "⚠" : "⏳"}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-slate-900 truncate">{a.customerName ?? "Cliente"}</span>
                      <span className={`block text-xs ${rejected ? "text-red-700 font-medium" : "text-amber-800"}`}>
                        {rejected ? `Não autorizado: ${a.note ?? ""}` : "Aguardando autorização do supervisor/gerente"}
                      </span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className="block text-sm font-semibold text-slate-900">{money(a.total)}</span>
                      <span className={`inline-block text-[11px] px-2 py-0.5 rounded-full mt-0.5 ${rejected ? "bg-red-600 text-white" : "bg-amber-100 text-amber-800"}`}>
                        {rejected ? "Retorno" : "Em autorização"}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {error ? (
        <p className="text-sm text-red-700 bg-red-50 rounded-lg p-3">
          Não deu para carregar os pedidos. Sem internet, a lista só aparece depois de abrir esta aba uma vez com sinal.
        </p>
      ) : orders === null ? (
        <p className="text-sm text-slate-500">Carregando pedidos…</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-lg p-4">
          {period === "tudo" ? "Nenhum pedido aqui nos últimos 90 dias." : "Nenhum pedido aqui neste mês."}
        </p>
      ) : (
        <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
          {filtered.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                // Toca no pedido -> abre o resumo do pedido (itens, totais, situação). A ficha do cliente só pelo botão do resumo.
                onClick={() => {
                  setTimelineOpen(false);
                  setItemsOpen(false);
                  setOpenId(o.id);
                }}
                className="full-stripe w-full text-left px-4 py-3 flex items-center gap-3 active:bg-slate-50"
                style={{ ["--e" as string]: STRIPE[o.status] }}
              >
                {/* Ícone de pedido (prancheta) na cor do status — não um círculo com letra, que lembra moeda/financeiro. */}
                <span
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ color: STRIPE[o.status], background: `color-mix(in srgb, ${STRIPE[o.status]} 12%, transparent)` }}
                  aria-hidden
                >
                  <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1ZM8 6H6.5A1.5 1.5 0 0 0 5 7.5v12A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-12A1.5 1.5 0 0 0 17.5 6H16M9 11h6M9 15h4" />
                  </svg>
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-slate-900 truncate">{o.customerName ?? "Cliente"}</span>
                  <span className="block text-xs text-slate-500">
                    {o.orderNumber} · {new Date(o.createdAt).toLocaleDateString("pt-BR")}
                    {codes.get(o.customerId) ? ` · Cliente ${codes.get(o.customerId)}` : ""} · {o.origin === "painel" ? o.sellerName ?? "Vendedor" : "Loja"}
                  </span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-sm font-extrabold text-slate-900 tabular-nums">{money(o.total)}</span>
                  <span className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full mt-0.5 ${sellerStage(o).tone}`}>{sellerStage(o).label}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {openAuth && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end" onClick={() => setAuthId(null)}>
          <div
            className="bg-white w-full max-h-[85vh] overflow-y-auto rounded-t-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Bloqueio comercial"
          >
            <p className={`text-xs font-semibold uppercase tracking-wide ${openAuth.status === "rejected" ? "text-red-600" : "text-amber-700"}`}>
              {openAuth.status === "rejected" ? "⚠ Status de retorno: não autorizado" : "⏳ Aguardando autorização do comercial"}
            </p>
            <h2 className="text-lg font-semibold text-slate-900">{openAuth.customerName ?? "Cliente"}</h2>
            {openAuth.status === "rejected" ? (
              <div className="bg-red-50 border border-red-300 rounded-lg p-3 mt-2 text-sm text-red-800">
                <p className="font-semibold">O pedido não foi aceito.</p>
                <p className="text-xs mt-1">
                  Observação de {openAuth.decidedBy ?? "quem analisou"}: {openAuth.note}
                </p>
                <p className="text-xs mt-1">Por favor, edite o pedido e transmita de novo.</p>
              </div>
            ) : (
              <p className="text-sm text-slate-600 mt-1">O preço está fora da faixa ou diferente do preço da empresa. O supervisor ou o gerente vai autorizar ou não.</p>
            )}
            <ul className="mt-3 space-y-2">
              {openAuth.issues.map((i) => (
                <li key={i.productId} className="border border-slate-200 rounded-lg p-3 text-sm">
                  <p className="font-semibold text-slate-900">
                    {i.sku ? `Cód. ${i.sku} · ` : ""}
                    {i.name}
                  </p>
                  <p className="text-xs text-slate-600">{i.message}</p>
                  {i.companyPrice != null && (
                    <p className="text-xs mt-1">
                      Empresa <strong>{money(i.companyPrice)}</strong> · Pedido <strong className="text-red-700">{i.sentPrice != null ? money(i.sentPrice) : "—"}</strong>
                    </p>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => setAuthId(null)} className="border border-slate-300 text-slate-600 text-sm rounded-md px-4 py-2.5">
                Fechar
              </button>
              {openAuth.status === "rejected" && (
                <button
                  type="button"
                  onClick={() => router.push(`/vendedor/clientes?rascunho=${openAuth.id}`)}
                  className="flex-1 bg-brand-600 text-white text-sm font-semibold rounded-md py-2.5"
                >
                  Editar pedido
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {returned && offline && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end" onClick={() => setReturnId(null)}>
          <div
            className="bg-white w-full max-h-[85vh] overflow-y-auto rounded-t-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Status de retorno"
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-red-600">⚠ Status de retorno</p>
            <h2 className="text-lg font-semibold text-slate-900">{returned.meta.customerName ?? "Cliente"}</h2>
            <p className="text-sm text-red-700 mt-1">O pedido não foi sincronizado. Por favor, edite o pedido e transmita de novo.</p>
            {returned.issues?.length ? (
              <ul className="mt-3 space-y-2">
                {returned.issues.map((i) => (
                  <li key={i.productId} className="border border-red-200 bg-red-50 rounded-lg p-3 text-sm">
                    <p className="font-semibold text-slate-900">
                      {i.sku ? `Cód. ${i.sku} · ` : ""}
                      {i.name}
                    </p>
                    <p className="text-xs text-red-700">{i.message}</p>
                    {i.companyPrice != null && (
                      <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
                        <div className="bg-white rounded-md p-2 border border-slate-200">
                          <p className="text-slate-500">Preço na empresa</p>
                          <p className="font-semibold text-slate-900">{money(i.companyPrice)}</p>
                        </div>
                        <div className="bg-white rounded-md p-2 border border-red-200">
                          <p className="text-slate-500">Preço no pedido</p>
                          <p className="font-semibold text-red-700">{i.sentPrice != null ? money(i.sentPrice) : "—"}</p>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-700 mt-3">Motivo: {REFUSAL[returned.error ?? ""] ?? returned.error ?? "erro no servidor"}.</p>
            )}
            <div className="flex gap-2 mt-5">
              <button
                type="button"
                onClick={() => {
                  offline.discardQueued(returned.id);
                  setReturnId(null);
                }}
                className="border border-slate-300 text-slate-600 text-sm rounded-md px-4 py-2.5"
              >
                Descartar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const draft = await offline.queuedToDraft(returned.id);
                  setReturnId(null);
                  router.push(draft ? `/vendedor/clientes?rascunho=${draft.id}` : "/vendedor/clientes");
                }}
                className="flex-1 bg-brand-600 text-white text-sm font-semibold rounded-md py-2.5"
              >
                Editar pedido
              </button>
            </div>
          </div>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end" onClick={() => setOpenId(null)}>
          <div
            className="bg-white w-full max-h-[85vh] overflow-y-auto rounded-t-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={`Pedido ${open.orderNumber}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-slate-500">
                  {open.orderNumber} · {new Date(open.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                </p>
                <h2 className="text-lg font-semibold text-slate-900 truncate">{open.customerName ?? "Cliente"}</h2>
              </div>
              <span className={`text-xs px-2 py-0.5 rounded-full shrink-0 ${sellerStage(open).tone}`}>{sellerStage(open).label}</span>
            </div>

            {open.status === "BLOCKED" && (open.blockReasons ?? []).some((r) => r !== "financeiro") && (
              <div className="mt-3 rounded-lg p-3 text-sm bg-red-50 border border-red-300 text-red-800">
                <p className="font-semibold">⛔ Pedido bloqueado: ainda não foi para a logística.</p>
                <p className="text-xs mt-1">
                  Motivo:{" "}
                  {(open.blockReasons ?? [])
                    .filter((r) => r !== "financeiro")
                    .map((r) => ORDER_BLOCK_REASON_LABEL[r])
                    .join(", ")}
                  .
                </p>
              </div>
            )}
            {open.financialHold && (
              <div
                className={`mt-3 rounded-lg p-3 text-sm ${open.financialStatus === "rejected" ? "bg-red-50 border border-red-300 text-red-800" : "bg-amber-50 border border-amber-200 text-amber-800"}`}
              >
                {open.financialStatus === "rejected" ? (
                  <>
                    <p className="font-semibold">⚠ Bloqueado no financeiro: o pedido não vai seguir para entrega.</p>
                    {open.financialNote && <p className="text-xs mt-1">Observação do financeiro: {open.financialNote}</p>}
                  </>
                ) : (
                  <p>⏳ Aguardando liberação do financeiro (cliente com título vencido).</p>
                )}
              </div>
            )}
            {/* Itens fechados: o resumo mostra só os dados básicos; a lista abre quando o vendedor pede. */}
            <button
              type="button"
              onClick={() => setItemsOpen(!itemsOpen)}
              aria-expanded={itemsOpen}
              className="mt-4 w-full flex items-center justify-between gap-2 border-y border-slate-100 py-2.5 text-sm"
            >
              <span className="font-medium text-slate-900">
                {itemsOpen ? "▾" : "▸"} Itens <span className="text-slate-500 font-normal">({open.items.length})</span>
              </span>
              <span className="text-xs text-[var(--full-ink)] font-semibold">{itemsOpen ? "Ocultar" : "Ver itens"}</span>
            </button>
            {itemsOpen && (
            <ul className="divide-y divide-slate-100 border-b border-slate-100">
              {open.items.map((i) => (
                <li key={i.productId} className="py-2.5 flex gap-3 text-sm">
                  <span className="flex-1 min-w-0">
                    <span className="block text-slate-900">{i.name}</span>
                    <span className="block text-xs text-slate-500">
                      {formatItemQuantity(i)} × {money(i.unitPrice)}/{i.unitType}
                      {!!i.discountPercent && (i.discountPercent > 0 ? ` · −${i.discountPercent}%` : ` · +${-i.discountPercent}%`)}
                    </span>
                  </span>
                  <span className="text-slate-900 shrink-0">{money(i.finalSubtotal ?? i.estimatedSubtotal)}</span>
                </li>
              ))}
            </ul>
            )}
            <dl className="mt-3 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Frete</dt>
                <dd>{open.shipping === 0 ? "Grátis" : money(open.shipping)}</dd>
              </div>
              {open.discount > 0 && (
                <div className="flex justify-between">
                  <dt className="text-slate-500">Desconto</dt>
                  <dd className="text-green-700">− {money(open.discount)}</dd>
                </div>
              )}
              <div className="flex justify-between font-semibold text-base">
                <dt>Total</dt>
                <dd>{money(open.total)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Pagamento</dt>
                <dd>
                  {PAYMENT_METHOD_LABEL[open.paymentMethod] ?? open.paymentMethod}
                  {open.installments && open.installments > 1 ? ` em ${open.installments}x` : ""}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500 shrink-0">Entrega</dt>
                <dd className="text-right">
                  {open.shippingAddress.street}, {open.shippingAddress.number} · {open.shippingAddress.neighborhood}
                </dd>
              </div>
              {open.note && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500 shrink-0">Observação</dt>
                  <dd className="text-right">{open.note}</dd>
                </div>
              )}
            </dl>
            {/* Linha do tempo: fechada; abre só quando o vendedor pede. */}
            <button
              type="button"
              onClick={() => setTimelineOpen(!timelineOpen)}
              aria-expanded={timelineOpen}
              className="mt-3 text-sm font-medium text-brand-700"
            >
              {timelineOpen ? "▾ Ocultar linha do tempo" : "▸ Ver linha do tempo"}
            </button>
            {timelineOpen && (
              <div className="mt-2">
                <OrderTimeline order={open} />
              </div>
            )}
            <p className="text-xs text-slate-500 mt-3">Pedido transmitido: alterações só pela empresa.</p>
            <div className="mt-3">
              <ShareOrderButton order={open} customerName={open.customerName} />
            </div>
            <div className="flex gap-2 mt-3">
              <button type="button" onClick={() => setOpenId(null)} className="flex-1 border border-slate-300 rounded-md py-2.5 text-sm font-medium text-slate-700">
                Fechar
              </button>
              <Link
                href={`/vendedor/clientes?cliente=${open.customerId}`}
                className="flex-1 text-center bg-[var(--full-navy)] text-white rounded-md py-2.5 text-sm font-medium"
              >
                Abrir ficha do cliente
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function VendedorPedidosPage() {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Carregando…</p>}>
      <PedidosInner />
    </Suspense>
  );
}
