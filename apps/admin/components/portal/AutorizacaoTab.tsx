"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Order, OrderAuthorization } from "@ecommerce/types";
import { apiClient, userCan } from "@ecommerce/api-client";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { money } from "@/lib/whatsapp";

// Portal de vendas -> Autorização (bloqueio comercial): pedidos do app do vendedor com preço fora da faixa (desconto ou
// acréscimo acima do máximo) ou diferente do preço da empresa. Ainda não são pedidos. Supervisor, gerente ou diretor
// (permissão pedidos.autorizar) autoriza (vira pedido; se o cliente estiver bloqueado, segue para o financeiro) ou não
// autoriza com uma observação, que volta ao vendedor para ele editar e reenviar.
type Filtro = "pending" | "approved" | "rejected" | "all";
const FILTROS: [Filtro, string][] = [
  ["pending", "Aguardando"],
  ["approved", "Autorizados"],
  ["rejected", "Não autorizados"],
  ["all", "Todos (inclui os sem divergência)"],
];
const STATUS: Record<OrderAuthorization["status"], [string, string]> = {
  pending: ["Aguardando", "bg-amber-100 text-amber-800"],
  approved: ["Autorizado", "bg-emerald-100 text-emerald-800"],
  rejected: ["Não autorizado", "bg-red-100 text-red-700"],
};
const ERRORS: Record<string, string> = {
  NOTE_REQUIRED: "Escreva a observação para o vendedor.",
  ALREADY_DECIDED: "Alguém já decidiu esta autorização. A lista foi atualizada.",
  CUSTOMER_BLOCKED: "Cliente bloqueado no financeiro e a empresa não aceita pedido de cliente bloqueado.",
  PRODUCT_NOT_FOUND: "Um produto do pedido saiu de linha. Não autorize; devolva ao vendedor.",
  ORDER_ITEMS_REJECTED: "Um produto do pedido saiu de linha. Não autorize; devolva ao vendedor.",
  SELLER_NOT_FOUND: "O vendedor deste pedido não existe mais.",
};
const PAYMENT: Record<string, string> = { pix: "PIX", debit: "Débito", credit: "Crédito", cash: "Dinheiro", boleto: "Boleto" };

export function AutorizacaoTab() {
  const { user } = useAdminAuth();
  const canDecide = userCan(user, "pedidos.autorizar");
  const [filtro, setFiltro] = useState<Filtro>("pending");
  const [list, setList] = useState<OrderAuthorization[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const open = list?.find((a) => a.id === openId);
  // "Todos": também os pedidos do vendedor que passaram direto (sem divergência de preço).
  const [direct, setDirect] = useState<Order[]>([]);

  async function load() {
    setList(await apiClient.getOrderAuthorizations(filtro).catch(() => []));
    if (filtro === "all") {
      const orders = await apiClient.getAdminOrders().catch(() => [] as Order[]);
      setDirect((orders ?? []).filter((o) => o.origin === "painel" && !o.commercialAuthorizedBy));
    } else setDirect([]);
  }
  useEffect(() => {
    if (canDecide) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtro, canDecide]);

  function openOne(id: string) {
    setOpenId(id);
    setNote("");
    setError(null);
  }

  async function decide(kind: "approve" | "reject") {
    if (!open) return;
    if (kind === "reject" && !note.trim()) {
      setError(ERRORS.NOTE_REQUIRED);
      return;
    }
    setBusy(kind);
    setError(null);
    try {
      if (kind === "approve") {
        const { order } = await apiClient.approveOrderAuthorization(open.id, note);
        setDone(
          order.financialHold
            ? `Autorizado: pedido ${order.orderNumber} criado e enviado ao financeiro (cliente bloqueado).`
            : `Autorizado: pedido ${order.orderNumber} criado.`,
        );
      } else {
        await apiClient.rejectOrderAuthorization(open.id, note);
        setDone("Não autorizado: o pedido voltou para o vendedor com a sua observação.");
      }
      setOpenId(null);
      await load();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setError(ERRORS[code] ?? "Não deu para salvar. Tente de novo.");
      if (code === "ALREADY_DECIDED") await load();
    } finally {
      setBusy(null);
    }
  }

  if (!canDecide) {
    return <p className="text-sm text-slate-500">Você não tem a permissão “Autorizar preço de pedido”.</p>;
  }

  return (
    <div>
      <p className="text-sm text-slate-500 mb-4">
        Bloqueio comercial: pedidos do app do vendedor com preço fora da faixa ou diferente do preço da empresa. Autorizado vira pedido;
        não autorizado volta ao vendedor com a sua observação.
      </p>
      {done && <p className="text-sm bg-emerald-50 text-emerald-800 rounded-md px-3 py-2 mb-3">{done}</p>}
      <div className="flex flex-wrap gap-2 mb-4">
        {FILTROS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFiltro(key)}
            className={`text-sm px-3 py-1.5 rounded-full border ${filtro === key ? "bg-brand-600 text-white border-brand-600" : "border-slate-300 text-slate-600"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {list === null ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : list.length === 0 && direct.length === 0 ? (
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-lg p-4">Nada por aqui.</p>
      ) : (
        <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
          {direct.map((o) => (
            <li key={`o-${o.id}`}>
              <Link href={`/pedidos/${o.id}`} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-slate-50">
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-slate-900 truncate">{o.orderNumber}</span>
                  <span className="block text-xs text-slate-500">
                    {new Date(o.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} · vendedor {o.sellerName ?? "—"}
                  </span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-sm font-semibold text-slate-900">{money(o.total)}</span>
                  <span className="inline-block text-[11px] px-2 py-0.5 rounded-full mt-0.5 bg-sky-50 text-sky-700">Sem divergência</span>
                </span>
              </Link>
            </li>
          ))}
          {list.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => openOne(a.id)} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-slate-50">
                {a.status === "pending" && (
                  <span className="text-amber-600 text-lg" aria-hidden>
                    ⚠
                  </span>
                )}
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-slate-900 truncate">{a.customerName ?? "Cliente"}</span>
                  <span className="block text-xs text-slate-500">
                    {new Date(a.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} · vendedor {a.sellerName ?? "—"} ·{" "}
                    {a.issues.length} {a.issues.length === 1 ? "item com preço fora" : "itens com preço fora"}
                  </span>
                  {a.status !== "pending" && a.decidedBy && (
                    <span className="block text-xs text-slate-500">
                      {STATUS[a.status][0]} por {a.decidedBy}
                      {a.note ? `: ${a.note}` : ""}
                    </span>
                  )}
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-sm font-semibold text-slate-900">{money(a.total)}</span>
                  <span className={`inline-block text-[11px] px-2 py-0.5 rounded-full mt-0.5 ${STATUS[a.status][1]}`}>{STATUS[a.status][0]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center" onClick={() => setOpenId(null)}>
          <div
            className="bg-white w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-xl p-5"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Autorização de preço"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-slate-500">
                  {new Date(open.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} · vendedor {open.sellerName ?? "—"} ·{" "}
                  {PAYMENT[open.paymentMethod ?? ""] ?? open.paymentMethod}
                  {open.installments ? ` ${open.installments}x` : ""}
                </p>
                <h2 className="text-lg font-semibold text-slate-900">{open.customerName ?? "Cliente"}</h2>
              </div>
              <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS[open.status][1]}`}>{STATUS[open.status][0]}</span>
            </div>

            <h3 className="text-sm font-semibold text-red-700 mt-4 mb-2">⚠ Itens com preço fora</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                    <th className="py-1.5 pr-2">Produto</th>
                    <th className="py-1.5 px-2 text-right">Empresa</th>
                    <th className="py-1.5 px-2 text-right">Vendedor</th>
                    <th className="py-1.5 px-2 text-right">Diferença</th>
                    <th className="py-1.5 pl-2 text-right">Faixa</th>
                  </tr>
                </thead>
                <tbody>
                  {open.issues.map((i) => {
                    const diff = i.companyPrice && i.sentPrice != null ? ((i.sentPrice - i.companyPrice) / i.companyPrice) * 100 : null;
                    return (
                      <tr key={i.productId} className="border-b border-slate-100 align-top">
                        <td className="py-2 pr-2">
                          <span className="block text-slate-900">
                            {i.sku ? `${i.sku} · ` : ""}
                            {i.name}
                          </span>
                          <span className="block text-xs text-red-700">{i.message}</span>
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap">{i.companyPrice != null ? money(i.companyPrice) : "—"}</td>
                        <td className="py-2 px-2 text-right font-semibold text-red-700 whitespace-nowrap">{i.sentPrice != null ? money(i.sentPrice) : "—"}</td>
                        <td className={`py-2 px-2 text-right ${diff != null && diff < 0 ? "text-red-700" : "text-slate-700"}`}>
                          {diff != null ? `${diff > 0 ? "+" : ""}${diff.toFixed(1).replace(".", ",")}%` : "—"}
                        </td>
                        <td className="py-2 pl-2 text-right text-xs text-slate-500">
                          {i.minPrice != null && i.maxPrice != null ? `${money(i.minPrice)} a ${money(i.maxPrice)}` : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <h3 className="text-sm font-semibold text-slate-700 mt-4 mb-1">Pedido completo</h3>
            <ul className="text-sm divide-y divide-slate-100 border-y border-slate-100">
              {open.items.map((l) => (
                <li key={l.productId} className="py-1.5 flex justify-between gap-3">
                  <span className="text-slate-800">
                    {l.sku ? `${l.sku} · ` : ""}
                    {l.name} <span className="text-slate-500">× {l.quantity}</span>
                  </span>
                  <span className="text-slate-600 shrink-0">
                    {l.unitPrice != null ? money(l.unitPrice) : l.discountPercent ? `${l.discountPercent > 0 ? "−" : "+"}${Math.abs(l.discountPercent)}%` : "tabela"}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-sm text-right mt-2">
              Total estimado <strong>{money(open.total)}</strong>
            </p>
            {open.orderNote && <p className="text-xs text-slate-500 mt-1">Observação do vendedor: {open.orderNote}</p>}

            {open.status === "pending" ? (
              <>
                <label htmlFor="auth-note" className="block text-sm font-medium text-slate-700 mt-4">
                  Observação para o vendedor <span className="text-slate-400 font-normal">(obrigatória para não autorizar)</span>
                </label>
                <textarea
                  id="auth-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder="Ex.: desconto máximo para esse cliente é 5%. Ajuste o preço do arroz e reenvie."
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm mt-1"
                />
                {error && <p className="text-sm text-red-700 mt-2">{error}</p>}
                <div className="flex flex-wrap gap-2 mt-4 justify-end">
                  <button type="button" onClick={() => setOpenId(null)} className="text-sm text-slate-600 px-3 py-2">
                    Fechar
                  </button>
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => decide("reject")}
                    className="border border-red-300 text-red-700 hover:bg-red-50 text-sm font-medium px-4 py-2 rounded-md disabled:opacity-50"
                  >
                    {busy === "reject" ? "Salvando…" : "Não autorizar"}
                  </button>
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => decide("approve")}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2 rounded-md disabled:opacity-50"
                  >
                    {busy === "approve" ? "Autorizando…" : "Autorizar preço"}
                  </button>
                </div>
              </>
            ) : (
              <div className="mt-4 text-sm text-slate-600">
                {STATUS[open.status][0]} por {open.decidedBy ?? "—"}
                {open.decidedAt ? ` em ${new Date(open.decidedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : ""}
                {open.note ? ` · ${open.note}` : ""}
                {open.orderId && (
                  <Link href={`/pedidos/${open.orderId}`} className="block text-brand-700 underline mt-1">
                    Ver o pedido
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
