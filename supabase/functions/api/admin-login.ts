// Decide o que fazer ao criar o login de administrador de uma empresa quando o e-mail pode já existir no Supabase Auth.
// A pessoa usa vários sistemas da família Full no mesmo banco, então "e-mail já existe" não é erro: reaproveita a conta.
// Função pura (sem rede) para ser testada sem subir o Deno.

export type AdminLoginDecision =
  | { action: "create" }
  | { action: "link"; authUserId: string }
  | { action: "reject"; code: "ALREADY_ADMIN_HERE" | "ALREADY_ADMIN_ELSEWHERE" };

export interface ExistingAuthUser {
  id: string;
}

export interface ExistingAdminRow {
  company_id: string;
}

/**
 * existingUser: conta do Auth com esse e-mail (ou null se não existe).
 * adminRows: linhas de admin_users já ligadas a essa conta (em qualquer empresa).
 * Regra atual do sistema: um login = no máximo uma empresa como administrador (o login procura o admin pela conta).
 */
export function decideAdminLogin(
  companyId: string,
  existingUser: ExistingAuthUser | null,
  adminRows: ExistingAdminRow[],
): AdminLoginDecision {
  if (!existingUser) return { action: "create" };
  if (adminRows.some((r) => r.company_id === companyId)) return { action: "reject", code: "ALREADY_ADMIN_HERE" };
  if (adminRows.length > 0) return { action: "reject", code: "ALREADY_ADMIN_ELSEWHERE" };
  return { action: "link", authUserId: existingUser.id };
}
