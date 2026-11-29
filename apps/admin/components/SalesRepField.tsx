"use client";

import type { SalesPerson } from "@ecommerce/types";

export const salesCode = (p?: SalesPerson) => (p ? String(p.code).padStart(3, "0") : "");
export const salesLabel = (p?: SalesPerson) => (p ? `${salesCode(p)} · ${p.name}` : "—");

/** Supervisor e gerente de um vendedor, pela hierarquia da Área de vendas. */
export function salesChain(team: SalesPerson[], repId?: string) {
  const byId = new Map(team.map((p) => [p.id, p]));
  const rep = repId ? byId.get(repId) : undefined;
  const supervisor = rep?.parentId ? byId.get(rep.parentId) : undefined;
  const manager = supervisor?.parentId ? byId.get(supervisor.parentId) : undefined;
  return { rep, supervisor, manager };
}

// Cliente -> vendedor (escolhe) + supervisor e gerente (automáticos, pela hierarquia do vendedor).
export function SalesRepField({
  team,
  value,
  onChange,
  inputClassName,
}: {
  team: SalesPerson[];
  value: string;
  onChange: (id: string) => void;
  inputClassName: string;
}) {
  const reps = team.filter((p) => p.role === "vendedor" && (p.active || p.id === value)).sort((a, b) => a.code - b.code);
  const { supervisor, manager } = salesChain(team, value);
  return (
    <div className="sm:col-span-2 border border-slate-200 rounded-md p-3">
      <p className="text-sm font-medium text-slate-700 mb-2">Área de vendas</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="sales-rep" className="block text-xs text-slate-500 mb-1">
            Vendedor
          </label>
          <select id="sales-rep" value={value} onChange={(e) => onChange(e.target.value)} className={inputClassName}>
            <option value="">Sem vendedor</option>
            {reps.map((p) => (
              <option key={p.id} value={p.id}>
                {salesLabel(p)}
                {p.active ? "" : " (inativo)"}
              </option>
            ))}
          </select>
        </div>
        <div>
          <p className="block text-xs text-slate-500 mb-1">Supervisor</p>
          <p className="border border-slate-200 bg-slate-50 rounded-md px-3 py-2 text-sm text-slate-700 truncate">{salesLabel(supervisor)}</p>
        </div>
        <div>
          <p className="block text-xs text-slate-500 mb-1">Gerente</p>
          <p className="border border-slate-200 bg-slate-50 rounded-md px-3 py-2 text-sm text-slate-700 truncate">{salesLabel(manager)}</p>
        </div>
      </div>
      <p className="text-xs text-slate-400 mt-1">
        Supervisor e gerente vêm do cadastro do vendedor (Força de vendas → Área de vendas). O cliente entra na carteira dos três.
      </p>
    </div>
  );
}
