"use client";

import { useEffect, useMemo, useState } from "react";
import type { AdminUser, SalesPerson, SalesRole } from "@ecommerce/types";
import { apiClient } from "@ecommerce/api-client";
import { AdminShell } from "@/components/AdminShell";
import { salesCode, salesLabel } from "@/components/SalesRepField";
import { MetasTab } from "@/components/MetasTab";
import { SellerAccessSection } from "@/components/forca-vendas/SellerAccessSection";
import { useAdminAuth } from "@/lib/admin-auth-context";

// Força de vendas -> Área de vendas: gerente -> supervisor -> vendedor. Cada cargo tem o próprio código sequencial, gerado
// pelo sistema. O cliente é ligado ao vendedor; supervisor e gerente vêm daqui. A carteira (quem vê quais clientes) e a
// autorização de preço seguem essa hierarquia. O login da Equipe é vinculado ao cadastro (opcional).
const ROLES: { role: SalesRole; label: string; plural: string; parent?: SalesRole; parentLabel?: string }[] = [
  { role: "vendedor", label: "Vendedor", plural: "Vendedores", parent: "supervisor", parentLabel: "Supervisor" },
  { role: "supervisor", label: "Supervisor", plural: "Supervisores", parent: "gerente", parentLabel: "Gerente" },
  { role: "gerente", label: "Gerente", plural: "Gerentes" },
];
const ERRORS: Record<string, string> = {
  NAME_REQUIRED: "Informe o nome.",
  PARENT_REQUIRED: "Escolha o superior.",
  LOGIN_IN_USE: "Esse login já está vinculado a outra pessoa da Área de vendas.",
  LOGIN_NOT_FOUND: "Login não encontrado na Equipe.",
  ERP_CODE_IN_USE: "Esse código do ERP já está em uso.",
  HAS_ACTIVE_CHILDREN: "Antes de inativar, mude para outro superior a equipe que está abaixo dessa pessoa.",
};
const INPUT = "w-full border border-slate-300 rounded-md px-3 py-2 text-sm";

type Form = { id?: string; role: SalesRole; name: string; parentId: string; adminId: string; erpCode: string; active: boolean };

export default function AreaVendasPage() {
  const { user } = useAdminAuth();
  const canEdit = user?.role === "platformAdmin";
  const [tab, setTab] = useState<SalesRole | "metas">("vendedor");
  const [team, setTeam] = useState<SalesPerson[] | null>(null);
  const [logins, setLogins] = useState<AdminUser[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setTeam(await apiClient.getSalesTeam().catch(() => []));
  }
  useEffect(() => {
    load();
    apiClient.getTeamMembers().then(setLogins).catch(() => setLogins([]));
  }, []);

  const byId = useMemo(() => new Map((team ?? []).map((p) => [p.id, p])), [team]);
  const meta = ROLES.find((r) => r.role === tab) ?? ROLES[0];
  const list = (team ?? []).filter((p) => p.role === tab).sort((a, b) => a.code - b.code);
  const loginName = (id?: string) => (id ? logins.find((l) => l.id === id)?.name ?? (id === user?.id ? user?.name : "Login") : "");

  function openForm(p?: SalesPerson) {
    setError(null);
    setForm(
      p
        ? { id: p.id, role: p.role, name: p.name, parentId: p.parentId ?? "", adminId: p.adminId ?? "", erpCode: p.erpCode ?? "", active: p.active }
        : { role: meta.role, name: "", parentId: "", adminId: "", erpCode: "", active: true },
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const input = { name: form.name, parentId: form.parentId || undefined, adminId: form.adminId || null, erpCode: form.erpCode.trim() || null };
      if (form.id) await apiClient.updateSalesPerson(form.id, { ...input, active: form.active });
      else await apiClient.createSalesPerson(form.role, input);
      setForm(null);
      await load();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setError(ERRORS[code] ?? "Não deu para salvar. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  const formMeta = form ? ROLES.find((r) => r.role === form.role)! : meta;
  const parents = form && formMeta.parent ? (team ?? []).filter((p) => p.role === formMeta.parent && (p.active || p.id === form.parentId)) : [];
  const takenLogins = new Set((team ?? []).filter((p) => p.adminId && p.id !== form?.id).map((p) => p.adminId));

  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">Área de vendas</h1>
        {canEdit && tab !== "metas" && (
          <button type="button" onClick={() => openForm()} className="bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium px-4 py-2 rounded-md">
            + Novo {meta.label.toLowerCase()}
          </button>
        )}
      </div>
      <p className="text-sm text-slate-500 mt-1 mb-4">
        Gerente → supervisor → vendedor. Cada um tem o próprio código, gerado pelo sistema. O cliente é ligado ao vendedor e entra na carteira
        dele, do supervisor e do gerente; a autorização de preço vai para o supervisor do vendedor (o gerente também pode).
      </p>

      <div className="flex gap-1 border-b border-slate-200 mb-4" role="tablist">
        {ROLES.map((r) => {
          const count = (team ?? []).filter((p) => p.role === r.role && p.active).length;
          return (
            <button
              key={r.role}
              type="button"
              role="tab"
              aria-selected={tab === r.role}
              onClick={() => setTab(r.role)}
              className={`px-4 py-2 text-sm border-b-2 -mb-px ${tab === r.role ? "border-brand-600 text-brand-700 font-medium" : "border-transparent text-slate-500"}`}
            >
              {r.plural} <span className="text-xs text-slate-400">{count}</span>
            </button>
          );
        })}
        <button
          type="button"
          role="tab"
          aria-selected={tab === "metas"}
          onClick={() => setTab("metas")}
          className={`px-4 py-2 text-sm border-b-2 -mb-px ${tab === "metas" ? "border-brand-600 text-brand-700 font-medium" : "border-transparent text-slate-500"}`}
        >
          Metas
        </button>
      </div>

      {tab === "metas" ? (
        team === null ? <p className="text-sm text-slate-500">Carregando…</p> : <MetasTab team={team} canEdit={canEdit} />
      ) : team === null ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-lg p-4">
          Nenhum {meta.label.toLowerCase()} cadastrado.
          {meta.parent && !(team ?? []).some((p) => p.role === meta.parent) && ` Cadastre antes um ${meta.parentLabel?.toLowerCase()}.`}
        </p>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="px-4 py-2">Código</th>
                <th className="px-4 py-2">ERP</th>
                <th className="px-4 py-2">Nome</th>
                {meta.parent && <th className="px-4 py-2">{meta.parentLabel}</th>}
                {tab === "vendedor" && <th className="px-4 py-2">Gerente</th>}
                {tab !== "vendedor" && <th className="px-4 py-2">Equipe</th>}
                <th className="px-4 py-2">Login</th>
                <th className="px-4 py-2">Situação</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => {
                const parent = p.parentId ? byId.get(p.parentId) : undefined;
                const grand = parent?.parentId ? byId.get(parent.parentId) : undefined;
                const below = (team ?? []).filter((x) => x.parentId === p.id && x.active).length;
                return (
                  <tr
                    key={p.id}
                    onClick={() => canEdit && openForm(p)}
                    className={`border-b border-slate-100 ${canEdit ? "cursor-pointer hover:bg-slate-50" : ""} ${p.active ? "" : "text-slate-400"}`}
                  >
                    <td className="px-4 py-2.5 font-mono">{salesCode(p)}</td>
                    <td className="px-4 py-2.5 text-slate-500">{p.erpCode ?? "—"}</td>
                    <td className="px-4 py-2.5 font-medium">{p.name}</td>
                    {meta.parent && <td className="px-4 py-2.5">{salesLabel(parent)}</td>}
                    {tab === "vendedor" && <td className="px-4 py-2.5">{salesLabel(grand)}</td>}
                    {tab !== "vendedor" && (
                      <td className="px-4 py-2.5">
                        {below} {tab === "gerente" ? (below === 1 ? "supervisor" : "supervisores") : below === 1 ? "vendedor" : "vendedores"}
                      </td>
                    )}
                    <td className="px-4 py-2.5">{loginName(p.adminId) || <span className="text-slate-400">sem login</span>}</td>
                    <td className="px-4 py-2.5">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${p.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                        {p.active ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center" onClick={() => setForm(null)}>
          <form
            onSubmit={save}
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-xl p-5 space-y-3"
            role="dialog"
            aria-label={form.id ? `Editar ${formMeta.label.toLowerCase()}` : `Novo ${formMeta.label.toLowerCase()}`}
          >
            <h2 className="text-lg font-semibold text-slate-900">
              {form.id ? `${formMeta.label} ${salesCode(byId.get(form.id))}` : `Novo ${formMeta.label.toLowerCase()}`}
            </h2>
            {!form.id && <p className="text-xs text-slate-500">O código é gerado automaticamente ao salvar.</p>}
            <div>
              <label htmlFor="sp-name" className="block text-sm font-medium text-slate-700 mb-1">
                Nome
              </label>
              <input id="sp-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={INPUT} autoFocus />
            </div>
            <div>
              <label htmlFor="sp-erp" className="block text-sm font-medium text-slate-700 mb-1">
                Código no ERP <span className="text-slate-400 font-normal">(opcional)</span>
              </label>
              <input id="sp-erp" value={form.erpCode} onChange={(e) => setForm({ ...form, erpCode: e.target.value })} placeholder="Ex.: 1025" className={INPUT} />
            </div>
            {formMeta.parent && (
              <div>
                <label htmlFor="sp-parent" className="block text-sm font-medium text-slate-700 mb-1">
                  {formMeta.parentLabel}
                </label>
                <select id="sp-parent" value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })} className={INPUT}>
                  <option value="">Escolha…</option>
                  {parents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {salesLabel(p)}
                    </option>
                  ))}
                </select>
                {parents.length === 0 && <p className="text-xs text-amber-700 mt-1">Cadastre antes um {formMeta.parentLabel?.toLowerCase()}.</p>}
              </div>
            )}
            <div>
              <label htmlFor="sp-login" className="block text-sm font-medium text-slate-700 mb-1">
                Login da Equipe <span className="text-slate-400 font-normal">(opcional)</span>
              </label>
              <select id="sp-login" value={form.adminId} onChange={(e) => setForm({ ...form, adminId: e.target.value })} className={INPUT}>
                <option value="">Sem login</option>
                {logins
                  .filter((l) => !takenLogins.has(l.id) || l.id === form.adminId)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.email})
                    </option>
                  ))}
              </select>
              <p className="text-xs text-slate-400 mt-1">É com esse login que a pessoa entra no app do vendedor e no painel.</p>
            </div>
            {form.id && (
              <SellerAccessSection salesPersonId={form.id} sellerName={form.name} hasLogin={Boolean(byId.get(form.id)?.adminId)} />
            )}
            {form.id && (
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
                Ativo
              </label>
            )}
            {error && <p className="text-sm text-red-700">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setForm(null)} className="text-sm text-slate-600 px-3 py-2">
                Cancelar
              </button>
              <button type="submit" disabled={busy} className="bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium px-4 py-2 rounded-md disabled:opacity-50">
                {busy ? "Salvando…" : "Salvar"}
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminShell>
  );
}
