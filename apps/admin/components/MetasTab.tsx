"use client";

import { useEffect, useState } from "react";
import type { SalesGoal, SalesPerson } from "@ecommerce/types";
import { apiClient } from "@ecommerce/api-client";
import { salesCode } from "@/components/SalesRepField";

// Área de vendas -> Metas: valor a vender e clientes a positivar no mês, por pessoa. Tudo começa zerado (0 = sem meta).
// O app do vendedor só mostra a meta com a chave "Meta do mês" ligada em Configurações -> App de vendas.
const ROLE_LABEL = { vendedor: "Vendedor", supervisor: "Supervisor", gerente: "Gerente" } as const;
const ROLE_ORDER = { vendedor: 0, supervisor: 1, gerente: 2 } as const;

function thisMonth() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 7);
}
const num = (v: string) => Math.max(0, Number(v.replace(/\./g, "").replace(",", ".")) || 0);

export function MetasTab({ team, canEdit }: { team: SalesPerson[]; canEdit: boolean }) {
  const [month, setMonth] = useState(thisMonth());
  const [rows, setRows] = useState<Record<string, { value: string; positivation: string }>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const people = team.filter((p) => p.active).sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.code - b.code);

  function fill(goals: SalesGoal[]) {
    const byId = new Map(goals.map((g) => [g.salesPersonId, g]));
    setRows(
      Object.fromEntries(
        team.map((p) => {
          const g = byId.get(p.id);
          return [p.id, { value: g && g.targetValue > 0 ? String(g.targetValue).replace(".", ",") : "", positivation: g && g.targetPositivation > 0 ? String(g.targetPositivation) : "" }];
        }),
      ),
    );
  }

  useEffect(() => {
    setLoading(true);
    setMessage(null);
    apiClient
      .getSalesGoals(month)
      .then(fill)
      .catch(() => setMessage({ ok: false, text: "Não deu para carregar as metas." }))
      .finally(() => setLoading(false));
  }, [month, team]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const saved = await apiClient.saveSalesGoals(
        month,
        people.map((p) => ({ salesPersonId: p.id, targetValue: num(rows[p.id]?.value ?? ""), targetPositivation: Math.trunc(num(rows[p.id]?.positivation ?? "")) })),
      );
      fill(saved);
      setMessage({ ok: true, text: "Metas salvas. O vendedor vê na próxima sincronização (com a chave ligada)." });
    } catch {
      setMessage({ ok: false, text: "Não foi possível salvar as metas." });
    } finally {
      setSaving(false);
    }
  }

  const set = (id: string, field: "value" | "positivation", v: string) => setRows((r) => ({ ...r, [id]: { ...(r[id] ?? { value: "", positivation: "" }), [field]: v } }));

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3 mb-3">
        <label className="text-sm">
          <span className="block text-xs text-slate-500 mb-1">Mês</span>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="border border-slate-300 rounded-md px-3 py-2 text-sm" />
        </label>
        <p className="text-xs text-slate-500 flex-1 min-w-[16rem]">
          Deixe em branco (ou 0) para não ter meta. A meta só aparece no app com a chave <b>Meta do mês</b> ligada em Configurações → App de vendas.
        </p>
      </div>
      {people.length === 0 ? (
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-lg p-4">Cadastre a equipe nas outras abas primeiro.</p>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="px-4 py-2">Código</th>
                <th className="px-4 py-2">Nome</th>
                <th className="px-4 py-2">Cargo</th>
                <th className="px-4 py-2 text-right">Meta de venda (R$)</th>
                <th className="px-4 py-2 text-right">Clientes a positivar</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id} className="border-b border-slate-100">
                  <td className="px-4 py-2 font-mono">{salesCode(p)}</td>
                  <td className="px-4 py-2 font-medium">{p.name}</td>
                  <td className="px-4 py-2 text-slate-500">{ROLE_LABEL[p.role]}</td>
                  <td className="px-4 py-2 text-right">
                    <input
                      inputMode="decimal"
                      aria-label={`Meta de venda de ${p.name}`}
                      value={rows[p.id]?.value ?? ""}
                      onChange={(e) => set(p.id, "value", e.target.value)}
                      disabled={!canEdit || loading}
                      placeholder="0"
                      className="w-32 border border-slate-300 rounded-md px-2 py-1.5 text-sm text-right tabular-nums disabled:bg-slate-50"
                    />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <input
                      inputMode="numeric"
                      aria-label={`Clientes a positivar de ${p.name}`}
                      value={rows[p.id]?.positivation ?? ""}
                      onChange={(e) => set(p.id, "positivation", e.target.value.replace(/\D/g, ""))}
                      disabled={!canEdit || loading}
                      placeholder="0"
                      className="w-24 border border-slate-300 rounded-md px-2 py-1.5 text-sm text-right tabular-nums disabled:bg-slate-50"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex items-center gap-3 mt-3">
        {canEdit && people.length > 0 && (
          <button type="button" onClick={save} disabled={saving || loading} className="bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium px-4 py-2 rounded-md disabled:opacity-50">
            {saving ? "Salvando…" : "Salvar metas"}
          </button>
        )}
        {message && <p className={`text-sm ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>}
      </div>
    </div>
  );
}
