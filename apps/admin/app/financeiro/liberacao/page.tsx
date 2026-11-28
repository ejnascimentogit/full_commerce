"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { FinancialHoldOrder } from "@ecommerce/types";
import { apiClient, userCan } from "@ecommerce/api-client";
import { AdminShell } from "@/components/AdminShell";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { money } from "@/lib/whatsapp";

// Financeiro -> Liberação de pedidos (bloqueio financeiro): pedidos JÁ no sistema de cliente com título vencido. O
// financeiro libera para separação/faturamento ou não libera — o pedido fica parado e a observação vai para o vendedor.
// Não liberado pode ser liberado depois (ex.: o cliente pagou).
type Filtro = "pending" | "rejected" | "all" | "payment";
const FILTROS: [Filtro, string][] = [
  ["pending", "Aguardando"],
  ["rejected", "Não liberados"],
  ["all", "Todos retidos"],
  ["payment", "Aguardando pagamento (loja)"],
];
const ERRORS: Record<string, string> = {
  NOTE_REQUIRED: "Escreva a observação para o vendedor.",
  NOT_FOUND: "Este pedido não está mais aguardando o financeiro. A lista foi atualizada.",
};

export default function LiberacaoPage() {
  const { user } = useAdminAuth();
  const canDecide = userCan(user, "financeiro.liberar");
  const canConfirmPayment = userCan(user, "financeiro.titulos");
  const [filtro, setFiltro] = useState<Filtro>("pending");
  const [list, setList] = useState<FinancialHoldOrder[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"release" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const open = list?.find((o) => o.id === openId);

  async function load() {
    setList(await apiClient.getFinancialHolds(filtro).catch(() => []));
  }
  useEffect(() => {
    if (canDecide) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtro, canDecide]);

  async function decide(kind: "release" | "reject") {
    if (!open) return;
    if (kind === "reject" && !note.trim()) {
      setError(ERRORS.NOTE_REQUIRED);
      return;
    }
    setBusy(kind);
    setError(null);
    try {
      if (kind === "release") {
        await apiClient.releaseOrder(open.id, note);
        setDone(`Pedido ${open.orderNumber} liberado para separação.`);
      } else {
        await apiClient.rejectFinancialOrder(open.id, note);
        setDone(`Pedido ${open.orderNumber} não liberado: o vendedor vê a sua observação.`);
      }
      setOpenId(null);
      await load();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setError(ERRORS[code] ?? "Não deu para salvar. Tente de novo.");
      if (code === "NOT_FOUND") await load();
    } finally {
      setBusy(null);
    }
  }

  if (!canDecide) {
    return (
      <AdminShell>
        <p className="text-sm text-slate-500">Você não tem a permissão “Liberar pedido de cliente bloqueado”.</p>
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <Link href="/financeiro" className="text-sm text-slate-500 hover:text-slate-800">
        ‹ Financeiro
      </Link>
      <h1 className="text-2xl font-bold text-slate-900 mt-1">Liberação de pedidos</h1>
      <p className="text-sm text-slate-500 mt-1 mb-4">
        Bloqueio financeiro: pedidos de cliente com título vencido. Liberado segue para separação e faturamento; não liberado fica parado
        e a observação aparece para o vendedor.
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
      ) : list.length === 0 ? (
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-lg p-4">Nenhum pedido retido.</p>
      ) : (
        <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
          {list.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                onClick={async () => {
                  if (filtro === "payment") {
                    if (!canConfirmPayment) return;
                    if (!window.confirm(`Confirmar o pagamento do pedido ${o.orderNumber} (${money(o.total)})?`)) return;
                    await apiClient.confirmOrderPayment(o.id);
                    setDone(`Pagamento do pedido ${o.orderNumber} confirmado.`);
                    await load();
                    return;
                  }
                  setOpenId(o.id);
                  setNote(o.financialNote ?? "");
                  setError(null);
                }}
                className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-slate-50"
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-slate-900 truncate">{o.customerName ?? "Cliente"}</span>
                  <span className="block text-xs text-slate-500">
                    {o.orderNumber} · {new Date(o.createdAt).toLocaleDateString("pt-BR")} · vendedor {o.sellerName ?? "—"}
                  </span>
                  <span className="block text-xs text-red-700">
                    Vencido {money(o.finance.overdueTotal ?? 0)}
                    {o.finance.maxDaysOverdue ? ` · há ${o.finance.maxDaysOverdue} dias` : ""} · em aberto {money(o.finance.openTotal ?? 0)}
                  </span>
                  {o.financialStatus === "rejected" && o.financialNote && <span className="block text-xs text-slate-500">Não liberado: {o.financialNote}</span>}
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-sm font-semibold text-slate-900">{money(o.total)}</span>
                  {filtro === "payment" ? (
                    <span className="inline-block text-[11px] px-2 py-0.5 rounded-full mt-0.5 bg-emerald-600 text-white">
                      {canConfirmPayment ? "Confirmar pagamento" : "Aguardando pagamento"}
                    </span>
                  ) : (
                    <span
                      className={`inline-block text-[11px] px-2 py-0.5 rounded-full mt-0.5 ${o.financialStatus === "rejected" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}
                    >
                      {o.financialStatus === "rejected" ? "Não liberado" : "Aguardando"}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center" onClick={() => setOpenId(null)}>
          <div
            className="bg-white w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-xl p-5"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Liberação financeira"
          >
            <p className="text-xs text-slate-500">
              {open.orderNumber} · vendedor {open.sellerName ?? "—"} · {money(open.total)}
            </p>
            <h2 className="text-lg font-semibold text-slate-900">{open.customerName ?? "Cliente"}</h2>
            <div className="grid grid-cols-3 gap-2 mt-3 text-center text-sm">
              <div className="bg-red-50 rounded-md p-2">
                <p className="text-xs text-slate-500">Vencido</p>
                <p className="font-semibold text-red-700">{money(open.finance.overdueTotal ?? 0)}</p>
              </div>
              <div className="bg-slate-50 rounded-md p-2">
                <p className="text-xs text-slate-500">Em aberto</p>
                <p className="font-semibold text-slate-900">{money(open.finance.openTotal ?? 0)}</p>
              </div>
              <div className="bg-slate-50 rounded-md p-2">
                <p className="text-xs text-slate-500">Atraso</p>
                <p className="font-semibold text-slate-900">{open.finance.maxDaysOverdue ?? 0} dias</p>
              </div>
            </div>
            <Link href="/financeiro/titulos" className="text-xs text-brand-700 underline mt-2 inline-block">
              Ver títulos do cliente
            </Link>
            <label htmlFor="fin-note" className="block text-sm font-medium text-slate-700 mt-4">
              Observação para o vendedor <span className="text-slate-400 font-normal">(obrigatória para não liberar)</span>
            </label>
            <textarea
              id="fin-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Ex.: cliente com 2 boletos vencidos. Libera quando pagar."
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm mt-1"
            />
            {error && <p className="text-sm text-red-700 mt-2">{error}</p>}
            <div className="flex flex-wrap gap-2 mt-4 justify-end">
              <Link href={`/pedidos/${open.id}`} className="text-sm text-slate-600 px-3 py-2 mr-auto">
                Abrir pedido
              </Link>
              {open.financialStatus !== "rejected" && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => decide("reject")}
                  className="border border-red-300 text-red-700 hover:bg-red-50 text-sm font-medium px-4 py-2 rounded-md disabled:opacity-50"
                >
                  {busy === "reject" ? "Salvando…" : "Não liberar"}
                </button>
              )}
              <button
                type="button"
                disabled={!!busy}
                onClick={() => decide("release")}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2 rounded-md disabled:opacity-50"
              >
                {busy === "release" ? "Liberando…" : "Liberar para separação"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
