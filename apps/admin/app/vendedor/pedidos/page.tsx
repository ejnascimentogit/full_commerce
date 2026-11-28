"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { OrderStatus, SalesOrder } from "@ecommerce/types";
import { formatItemQuantity, ORDER_STATUS_LABEL, PAYMENT_METHOD_LABEL } from "@ecommerce/api-client";
import { money } from "@/lib/whatsapp";
import { useSalesApi } from "@/components/forca-vendas/sales-api-context";
import { useVendedorChrome } from "@/components/vendedor/VendedorShell";

// Motivos de recusa que o servidor devolve ao enviar a fila (mesmos códigos do Novo pedido).
const REFUSAL: Record<string, string> = {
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

// App do vendedor -> Pedidos: resumo do dia e os pedidos dos clientes da carteira (90 dias), com filtro por situação e
// detalhe ao tocar. "+ Novo pedido" leva para a carteira (aba Clientes).
type Filtro = "todos" | "andamento" | "entregues" | "cancelados";

const ANDAMENTO: OrderStatus[] = ["PENDING", "AWAITING_PAYMENT", "PAID", "PREPARING", "OUT_FOR_DELIVERY"];
const STATUS_TONE: Partial<Record<OrderStatus, string>> = {
  DELIVERED: "bg-green-50 text-green-700",
  CANCELLED: "bg-red-50 text-red-700",
  REFUNDED: "bg-red-50 text-red-700",
  OUT_FOR_DELIVERY: "bg-amber-50 text-amber-700",
};

function sameDay(iso: string, d = new Date()) {
  const x = new Date(iso);
  return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth() && x.getDate() === d.getDate();
}

function PedidosInner() {
  const params = useSearchParams();
  const router = useRouter();
  const api = useSalesApi();
  const { offline, offlineState } = useVendedorChrome();
  const queue = offlineState?.queue ?? [];
  const [orders, setOrders] = useState<SalesOrder[] | null>(null);
  const [error, setError] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(params.get("pedido"));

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
  }, [api, pendingCount]);

  const valid = (o: SalesOrder) => o.status !== "CANCELLED" && o.status !== "REFUNDED";
  const today = (orders ?? []).filter((o) => sameDay(o.createdAt) && valid(o));
  const month = (orders ?? []).filter((o) => {
    const d = new Date(o.createdAt);
    const now = new Date();
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear() && valid(o);
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (orders ?? []).filter((o) => {
      if (filtro === "andamento" && !ANDAMENTO.includes(o.status)) return false;
      if (filtro === "entregues" && o.status !== "DELIVERED") return false;
      if (filtro === "cancelados" && valid(o)) return false;
      if (!q) return true;
      return o.orderNumber.toLowerCase().includes(q) || (o.customerName ?? "").toLowerCase().includes(q);
    });
  }, [orders, filtro, query]);

  const open = (orders ?? []).find((o) => o.id === openId);

  return (
    <div>
      <div className="grid grid-cols-2 gap-2 mb-4">
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <p className="text-xs text-slate-500">Hoje</p>
          <p className="text-lg font-bold text-slate-900">{money(today.reduce((s, o) => s + o.total, 0))}</p>
          <p className="text-xs text-slate-500">
            {today.length} {today.length === 1 ? "pedido" : "pedidos"}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <p className="text-xs text-slate-500">Este mês</p>
          <p className="text-lg font-bold text-slate-900">{money(month.reduce((s, o) => s + o.total, 0))}</p>
          <p className="text-xs text-slate-500">
            {month.length} {month.length === 1 ? "pedido" : "pedidos"}
          </p>
        </div>
      </div>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Buscar por cliente ou nº do pedido"
        className="w-full border border-slate-300 rounded-md px-3 py-2.5 text-sm mb-2 bg-white"
      />
      <div className="flex gap-2 overflow-x-auto mb-3 -mx-1 px-1">
        {(
          [
            ["todos", "Todos"],
            ["andamento", "Em andamento"],
            ["entregues", "Entregues"],
            ["cancelados", "Cancelados"],
          ] as [Filtro, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFiltro(id)}
            className={`shrink-0 text-xs font-medium rounded-full px-3 py-1.5 border ${
              filtro === id ? "bg-brand-600 text-white border-brand-600" : "bg-white text-slate-600 border-slate-300"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {queue.length > 0 && (
        <section className="mb-4">
          <h2 className="text-sm font-semibold text-slate-700 mb-2">No aparelho (aguardando envio)</h2>
          <ul className="bg-white border border-amber-300 rounded-lg divide-y divide-slate-100">
            {queue.map((q) => (
              <li key={q.id} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-slate-900 truncate">{q.meta.customerName ?? "Cliente"}</span>
                    <span className="block text-xs text-slate-500">
                      {new Date(q.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} · {q.input.items.length}{" "}
                      {q.input.items.length === 1 ? "item" : "itens"}
                    </span>
                  </span>
                  <span className="text-right shrink-0">
                    {q.meta.total != null && <span className="block text-sm font-semibold text-slate-900">{money(q.meta.total)}</span>}
                    <span
                      className={`inline-block text-[11px] px-2 py-0.5 rounded-full mt-0.5 ${
                        q.status === "failed" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {q.status === "failed" ? "Recusado" : "Aguardando sinal"}
                    </span>
                  </span>
                </div>
                {q.status === "failed" && offline && (
                  <div className="mt-2">
                    <p className="text-xs text-red-700">Motivo: {REFUSAL[q.error ?? ""] ?? q.error ?? "erro no servidor"}.</p>
                    <div className="flex gap-2 mt-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await offline.queuedToDraft(q.id);
                          router.push("/vendedor/clientes");
                        }}
                        className="flex-1 bg-brand-600 text-white text-xs font-semibold rounded-md py-2"
                      >
                        Abrir como rascunho
                      </button>
                      <button
                        type="button"
                        onClick={() => offline.discardQueued(q.id)}
                        className="border border-slate-300 text-slate-600 text-xs rounded-md px-3 py-2"
                      >
                        Descartar
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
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
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-lg p-4">Nenhum pedido aqui nos últimos 90 dias.</p>
      ) : (
        <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
          {filtered.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => setOpenId(o.id)} className="w-full text-left px-4 py-3 flex items-center gap-3 active:bg-slate-50">
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-slate-900 truncate">{o.customerName ?? "Cliente"}</span>
                  <span className="block text-xs text-slate-500">
                    {o.orderNumber} · {new Date(o.createdAt).toLocaleDateString("pt-BR")} · {o.origin === "painel" ? o.sellerName ?? "Vendedor" : "Loja"}
                  </span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-sm font-semibold text-slate-900">{money(o.total)}</span>
                  <span
                    className={`inline-block text-[11px] px-2 py-0.5 rounded-full mt-0.5 ${
                      o.financialHold ? "bg-amber-100 text-amber-800" : STATUS_TONE[o.status] ?? "bg-brand-50 text-brand-700"
                    }`}
                  >
                    {o.financialHold ? "Aguardando financeiro" : ORDER_STATUS_LABEL[o.status]}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Link
        href="/vendedor/clientes"
        className="fixed right-4 z-30 bg-brand-600 text-white font-semibold rounded-full shadow-lg px-5 py-3"
        style={{ bottom: "calc(var(--vnav-h, 0px) + 1rem)" }}
      >
        + Novo pedido
      </Link>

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
              <span className={`text-xs px-2 py-0.5 rounded-full shrink-0 ${STATUS_TONE[open.status] ?? "bg-brand-50 text-brand-700"}`}>
                {ORDER_STATUS_LABEL[open.status]}
              </span>
            </div>
            <ul className="mt-4 divide-y divide-slate-100 border-y border-slate-100">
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
            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => setOpenId(null)} className="flex-1 border border-slate-300 rounded-md py-2.5 text-sm font-medium text-slate-700">
                Fechar
              </button>
              <Link
                href={`/vendedor/clientes?cliente=${open.customerId}`}
                className="flex-1 text-center bg-brand-600 text-white rounded-md py-2.5 text-sm font-medium"
              >
                Novo pedido p/ cliente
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
