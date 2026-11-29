"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Customer, Receivable } from "@ecommerce/types";
import {
  apiClient,
  customerNumber,
  daysBetween,
  RECEIVABLE_SITUATION_LABEL,
  receivableSituation,
  receivablesSummary,
  todayInSaoPaulo,
  userCan, customerDisplayName } from "@ecommerce/api-client";
import { AdminShell } from "@/components/AdminShell";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { money } from "@/lib/whatsapp";

// Financeiro -> Contas a receber: títulos do cliente (boleto, duplicata, parcela) lançados aqui, com baixa (pago, valor
// pago e data do pagamento). Título vencido sem baixa bloqueia o cliente no Novo pedido / app do vendedor, conforme
// Configurações -> Força de vendas.
type Filtro = "open" | "overdue" | "paid" | "all";

const FILTROS: [Filtro, string][] = [
  ["open", "Em aberto"],
  ["overdue", "Vencidos"],
  ["paid", "Pagos"],
  ["all", "Todos"],
];

const ERRORS: Record<string, string> = {
  CUSTOMER_NOT_FOUND: "Escolha o cliente.",
  DOCUMENT_REQUIRED: "Informe o nº do título.",
  INVALID_DUE_DATE: "Vencimento inválido.",
  INVALID_AMOUNT: "Valor inválido.",
  ALREADY_PAID: "Esse título já tem baixa. Estorne antes.",
};

const br = (iso?: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const toNumber = (v: string) => Number(v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v);

type FormState = { id?: string; customerId: string; documentNumber: string; issueDate: string; dueDate: string; amount: string; note: string };

export default function ContasAReceberPage() {
  const { user } = useAdminAuth();
  const canEdit = userCan(user, "financeiro.titulos");
  const today = todayInSaoPaulo();
  const [filtro, setFiltro] = useState<Filtro>("open");
  const [query, setQuery] = useState("");
  const [list, setList] = useState<Receivable[] | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [paying, setPaying] = useState<{ r: Receivable; amount: string; date: string; method: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setList(null);
    const data = await apiClient.getReceivables({ status: filtro }).catch(() => []);
    setList(data ?? []);
  }

  useEffect(() => {
    if (!user) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega ao trocar o filtro
  }, [user, filtro]);

  useEffect(() => {
    if (!user || !canEdit) return;
    apiClient
      .getAdminCustomers()
      .then((c) => setCustomers((c ?? []).sort((a, b) => customerDisplayName(a).localeCompare(customerDisplayName(b)))))
      .catch(() => setCustomers([]));
  }, [user, canEdit]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (list ?? []).filter((r) => !q || r.documentNumber.toLowerCase().includes(q) || (r.customerName ?? "").toLowerCase().includes(q));
  }, [list, query]);
  const summary = receivablesSummary(filtered, today);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
      return true;
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setError(ERRORS[code] ?? "Não deu para salvar. Tente de novo.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveForm() {
    if (!form) return;
    const amount = toNumber(form.amount);
    const ok = await run(() =>
      form.id
        ? apiClient.updateReceivable(form.id, {
            documentNumber: form.documentNumber,
            issueDate: form.issueDate,
            dueDate: form.dueDate,
            amount,
            note: form.note,
          })
        : apiClient.createReceivable({
            customerId: form.customerId,
            documentNumber: form.documentNumber,
            issueDate: form.issueDate,
            dueDate: form.dueDate,
            amount,
            note: form.note || undefined,
          }),
    );
    if (ok) setForm(null);
  }

  async function savePayment() {
    if (!paying) return;
    const ok = await run(() =>
      apiClient.payReceivable(paying.r.id, { paidAmount: toNumber(paying.amount), paidAt: paying.date, paymentMethod: paying.method || undefined }),
    );
    if (ok) setPaying(null);
  }

  return (
    <AdminShell>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <Link href="/financeiro" className="text-sm text-slate-500 hover:text-slate-800">
            ‹ Financeiro
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">Contas a receber</h1>
          <p className="text-sm text-slate-500 mt-1">Títulos dos clientes. Título vencido sem baixa bloqueia o cliente no Novo pedido.</p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setForm({ customerId: "", documentNumber: "", issueDate: today, dueDate: "", amount: "", note: "" });
            }}
            className="bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium px-4 py-2 rounded-md"
          >
            + Novo título
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <p className="text-xs text-slate-500">Em aberto (na lista)</p>
          <p className="text-lg font-bold text-slate-900">{money(summary.openTotal)}</p>
          <p className="text-xs text-slate-500">{summary.openCount} títulos</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <p className="text-xs text-slate-500">Vencido (na lista)</p>
          <p className="text-lg font-bold text-red-700">{money(summary.overdueTotal)}</p>
          <p className="text-xs text-slate-500">{summary.overdueCount} títulos</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        {FILTROS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFiltro(id)}
            className={`text-xs font-medium rounded-full px-3 py-1.5 border ${
              filtro === id ? "bg-brand-600 text-white border-brand-600" : "bg-white text-slate-600 border-slate-300"
            }`}
          >
            {label}
          </button>
        ))}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar cliente ou nº do título"
          className="flex-1 min-w-48 border border-slate-300 rounded-md px-3 py-1.5 text-sm"
        />
      </div>

      {error && !form && !paying && <p className="text-sm text-red-700 bg-red-50 rounded-md p-2.5 mb-3">{error}</p>}

      {list === null ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-lg p-4">Nenhum título aqui.</p>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 text-xs">
              <tr>
                <th className="text-left px-3 py-2">Cliente</th>
                <th className="text-left px-3 py-2">Nº título</th>
                <th className="text-left px-3 py-2">Emissão</th>
                <th className="text-left px-3 py-2">Vencimento</th>
                <th className="text-right px-3 py-2">Valor</th>
                <th className="text-center px-3 py-2">Pago</th>
                <th className="text-right px-3 py-2">Valor pago</th>
                <th className="text-left px-3 py-2">Data pagamento</th>
                <th className="text-left px-3 py-2">Situação</th>
                {canEdit && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((r) => {
                const situation = receivableSituation(r, today);
                return (
                  <tr key={r.id}>
                    <td className="px-3 py-2 text-slate-900">{r.customerName ?? "—"}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{r.documentNumber}</td>
                    <td className="px-3 py-2 text-slate-600">{br(r.issueDate)}</td>
                    <td className="px-3 py-2 text-slate-900">{br(r.dueDate)}</td>
                    <td className="px-3 py-2 text-right text-slate-900">{money(r.amount)}</td>
                    <td className={`px-3 py-2 text-center font-medium ${r.paid ? "text-green-700" : "text-slate-500"}`}>{r.paid ? "Sim" : "Não"}</td>
                    <td className="px-3 py-2 text-right text-slate-900">{r.paidAmount != null ? money(r.paidAmount) : "—"}</td>
                    <td className="px-3 py-2 text-slate-600">{br(r.paidAt)}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${
                          situation === "pago" ? "bg-green-50 text-green-700" : situation === "vencido" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {situation === "vencido" ? `Vencido ${daysBetween(r.dueDate, today)}d` : RECEIVABLE_SITUATION_LABEL[situation]}
                      </span>
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2 whitespace-nowrap text-right">
                        {r.paid ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm(`Estornar a baixa do título ${r.documentNumber}? Ele volta a ficar em aberto.`)) run(() => apiClient.unpayReceivable(r.id));
                            }}
                            className="text-xs text-slate-600 hover:text-red-700"
                          >
                            Estornar
                          </button>
                        ) : (
                          <span className="inline-flex gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                setError(null);
                                setPaying({ r, amount: r.amount.toFixed(2).replace(".", ","), date: today, method: "" });
                              }}
                              className="text-xs font-semibold text-brand-700"
                            >
                              Dar baixa
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setError(null);
                                setForm({
                                  id: r.id,
                                  customerId: r.customerId,
                                  documentNumber: r.documentNumber,
                                  issueDate: r.issueDate,
                                  dueDate: r.dueDate,
                                  amount: r.amount.toFixed(2).replace(".", ","),
                                  note: r.note ?? "",
                                });
                              }}
                              className="text-xs text-slate-600"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                if (window.confirm(`Excluir o título ${r.documentNumber}?`)) run(() => apiClient.deleteReceivable(r.id));
                              }}
                              className="text-xs text-slate-500 hover:text-red-700"
                            >
                              Excluir
                            </button>
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <Modal title={form.id ? "Editar título" : "Novo título"} onClose={() => setForm(null)}>
          {!form.id && (
            <label className="block text-sm mb-3">
              <span className="block text-slate-700 font-medium mb-1">Cliente</span>
              <select
                value={form.customerId}
                onChange={(e) => setForm({ ...form, customerId: e.target.value })}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              >
                <option value="">Escolha…</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code ? `${customerNumber(c.code)} · ` : ""}
                    {customerDisplayName(c)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Input label="Nº do título" value={form.documentNumber} onChange={(v) => setForm({ ...form, documentNumber: v })} />
            <Input label="Valor (R$)" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} inputMode="decimal" />
            <Input label="Emissão" type="date" value={form.issueDate} onChange={(v) => setForm({ ...form, issueDate: v })} />
            <Input label="Vencimento" type="date" value={form.dueDate} onChange={(v) => setForm({ ...form, dueDate: v })} />
          </div>
          <Input label="Observação (opcional)" value={form.note} onChange={(v) => setForm({ ...form, note: v })} />
          {error && <p className="text-sm text-red-700 mt-2">{error}</p>}
          <ModalActions busy={busy} onCancel={() => setForm(null)} onSave={saveForm} label="Salvar título" />
        </Modal>
      )}

      {paying && (
        <Modal title={`Dar baixa: ${paying.r.documentNumber}`} onClose={() => setPaying(null)}>
          <p className="text-sm text-slate-600 mb-3">
            {paying.r.customerName} · valor {money(paying.r.amount)} · vencimento {br(paying.r.dueDate)}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Valor pago (R$)" value={paying.amount} onChange={(v) => setPaying({ ...paying, amount: v })} inputMode="decimal" />
            <Input label="Data do pagamento" type="date" value={paying.date} onChange={(v) => setPaying({ ...paying, date: v })} />
          </div>
          <Input label="Forma (opcional: boleto, pix, dinheiro…)" value={paying.method} onChange={(v) => setPaying({ ...paying, method: v })} />
          {error && <p className="text-sm text-red-700 mt-2">{error}</p>}
          <ModalActions busy={busy} onCancel={() => setPaying(null)} onSave={savePayment} label="Confirmar baixa" />
        </Modal>
      )}
    </AdminShell>
  );
}

function Input({
  label,
  value,
  onChange,
  type = "text",
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  inputMode?: "decimal";
}) {
  return (
    <label className="block text-sm mb-3">
      <span className="block text-slate-700 font-medium mb-1">{label}</span>
      <input type={type} inputMode={inputMode} value={value} onChange={(e) => onChange(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
    </label>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl p-5 w-full max-w-md" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold text-slate-900 mb-4">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function ModalActions({ busy, onCancel, onSave, label }: { busy: boolean; onCancel: () => void; onSave: () => void; label: string }) {
  return (
    <div className="flex justify-end gap-2 mt-4">
      <button type="button" onClick={onCancel} className="text-sm text-slate-600 px-3 py-2">
        Cancelar
      </button>
      <button type="button" disabled={busy} onClick={onSave} className="bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-medium px-4 py-2 rounded-md">
        {busy ? "Salvando…" : label}
      </button>
    </div>
  );
}
