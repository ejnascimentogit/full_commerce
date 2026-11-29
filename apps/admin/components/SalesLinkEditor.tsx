"use client";

import { useState } from "react";
import { apiClient } from "@ecommerce/api-client";
import type { AdminUser, SalesPerson, SalesRole } from "@ecommerce/types";
import { salesCode, salesLabel } from "./SalesRepField";

// Informações comerciais do usuário (Equipe): cargo na Área de vendas, código (automático), código no ERP e superior.
// O perfil continua decidindo o que a pessoa acessa; isto decide de quem ela vê a carteira e quem responde a quem.
export const SALES_ROLE_LABEL: Record<SalesRole, string> = { vendedor: "Vendedor", supervisor: "Supervisor", gerente: "Gerente" };
const PARENT: Record<SalesRole, SalesRole | null> = { vendedor: "supervisor", supervisor: "gerente", gerente: null };
const ERRORS: Record<string, string> = {
  PARENT_REQUIRED: "Escolha o superior.",
  ERP_CODE_IN_USE: "Esse código do ERP já está em uso.",
  LOGIN_IN_USE: "Esse login já está vinculado a outro cadastro da Área de vendas.",
  NAME_REQUIRED: "Informe o nome.",
};

export type SalesLinkDraft = { role: SalesRole | ""; parentId: string; erpCode: string };

export function draftFor(team: SalesPerson[], adminId?: string): SalesLinkDraft {
  const current = adminId ? team.find((p) => p.adminId === adminId) : undefined;
  return { role: current?.role ?? "", parentId: current?.parentId ?? "", erpCode: current?.erpCode ?? "" };
}

/** Grava o vínculo comercial de um login: cria, atualiza, troca de cargo (novo cadastro) ou desvincula. */
export async function saveSalesLink(member: Pick<AdminUser, "id" | "name">, team: SalesPerson[], draft: SalesLinkDraft) {
  const current = team.find((p) => p.adminId === member.id);
  if (!draft.role) {
    if (current) await apiClient.updateSalesPerson(current.id, { adminId: null });
    return;
  }
  const fields = { parentId: PARENT[draft.role] ? draft.parentId : undefined, erpCode: draft.erpCode.trim() || null };
  if (current && current.role === draft.role) {
    await apiClient.updateSalesPerson(current.id, fields);
    return;
  }
  // Mudou de cargo: o cadastro antigo fica (histórico de vendas) e sai do login; nasce um novo com o código do cargo novo.
  if (current) await apiClient.updateSalesPerson(current.id, { adminId: null });
  await apiClient.createSalesPerson(draft.role, { name: member.name, adminId: member.id, ...fields });
}

export function salesErrorText(err: unknown) {
  const code = err instanceof Error ? err.message : "";
  return ERRORS[code] ?? "Não foi possível salvar as informações comerciais.";
}

export function SalesLinkFields({
  team,
  draft,
  onChange,
  currentId,
}: {
  team: SalesPerson[];
  draft: SalesLinkDraft;
  onChange: (d: SalesLinkDraft) => void;
  /** Cadastro atual do login (para mostrar o código). */
  currentId?: string;
}) {
  const current = currentId ? team.find((p) => p.id === currentId) : undefined;
  const parentRole = draft.role ? PARENT[draft.role] : null;
  const parents = parentRole ? team.filter((p) => p.role === parentRole && (p.active || p.id === draft.parentId)).sort((a, b) => a.code - b.code) : [];
  const parent = team.find((p) => p.id === draft.parentId);
  const grand = parent?.parentId ? team.find((p) => p.id === parent.parentId) : undefined;
  const sameRole = current && current.role === draft.role;
  const input = "w-full border border-slate-300 rounded-md px-3 py-2 text-sm bg-white";

  return (
    <div className="border border-slate-200 rounded-md p-3 space-y-3 bg-slate-50/50">
      <p className="text-sm font-medium text-slate-700">Informações comerciais (Área de vendas)</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Cargo comercial</label>
          <select value={draft.role} onChange={(e) => onChange({ ...draft, role: e.target.value as SalesRole | "", parentId: "" })} className={input}>
            <option value="">Nenhum (não é da área de vendas)</option>
            <option value="vendedor">Vendedor</option>
            <option value="supervisor">Supervisor</option>
            <option value="gerente">Gerente</option>
          </select>
        </div>
        {draft.role && (
          <div>
            <label className="block text-xs text-slate-500 mb-1">Código</label>
            <p className="border border-slate-200 bg-slate-100 rounded-md px-3 py-2 text-sm text-slate-600">
              {sameRole ? salesCode(current) : "gerado ao salvar"}
            </p>
          </div>
        )}
        {draft.role && (
          <div>
            <label className="block text-xs text-slate-500 mb-1">Código no ERP (opcional)</label>
            <input value={draft.erpCode} onChange={(e) => onChange({ ...draft, erpCode: e.target.value })} placeholder="Ex.: 1025" className={input} />
          </div>
        )}
        {parentRole && (
          <div>
            <label className="block text-xs text-slate-500 mb-1">{parentRole === "supervisor" ? "Supervisor responsável" : "Gerente responsável"}</label>
            <select value={draft.parentId} onChange={(e) => onChange({ ...draft, parentId: e.target.value })} className={input}>
              <option value="">Escolha…</option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {salesLabel(p)}
                </option>
              ))}
            </select>
            {parents.length === 0 && <p className="text-xs text-amber-700 mt-1">Cadastre antes um {parentRole} (Força de vendas → Área de vendas ou outro login).</p>}
          </div>
        )}
        {draft.role === "vendedor" && (
          <div>
            <label className="block text-xs text-slate-500 mb-1">Gerente responsável</label>
            <p className="border border-slate-200 bg-slate-100 rounded-md px-3 py-2 text-sm text-slate-600">{grand ? salesLabel(grand) : "vem do supervisor"}</p>
          </div>
        )}
      </div>
      {sameRole === false && current && (
        <p className="text-xs text-amber-700">
          Mudar de cargo cria um cadastro novo (código novo). O de {SALES_ROLE_LABEL[current.role].toLowerCase()} {salesCode(current)} fica no histórico, sem login.
        </p>
      )}
    </div>
  );
}
