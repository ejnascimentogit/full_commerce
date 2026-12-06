// Backend real do full-commerce — Supabase Edge Function (Deno) implementando o
// contrato documentado em .claude/skills/ecommerce/references/api-contract.md.
// Espelha as regras de packages/api-client/src/domain.ts (mesma lógica, runtime
// diferente) para que mock e rest se comportem de forma idêntica.
//
// Autenticação: Supabase Auth (auth.users) — sem senha em texto puro em lugar
// nenhum. Login/registro retornam {token, ...}; o cliente manda esse token como
// "Authorization: Bearer <token>" nas chamadas autenticadas.
//
// verify_jwt=false no deploy: este arquivo faz sua própria verificação (rotas
// públicas como catálogo e login não têm token ainda).

import { Hono, type Context } from "npm:hono@4";
import { cors } from "npm:hono/cors";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  effectivePermissions,
  legacyTabsFor,
  PERMISSIONS,
  sanitizePermissionList,
  withRequirements,
  type Permission,
} from "./permissions.ts";
import { decideAdminLogin } from "./admin-login.ts";
import { slugify, uniqueSlug } from "./slug.ts";
import { ADMIN_LOGIN_MARK, adminCustomerName, validCpfFromSeed } from "./test-customer.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

function db(): SupabaseClient {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
}

// "Esqueci minha senha" manda um e-mail de verdade com link de recuperação — só quem
// tem acesso à caixa de entrada consegue trocar a senha (troca direta por e-mail, sem
// esse link, deixava QUALQUER UM que soubesse o e-mail sequestrar a conta). O Supabase
// responde com sucesso mesmo se o e-mail não existir, de propósito — evita que alguém
// descubra quais e-mails têm conta cadastrada só tentando essa rota.
async function sendRecoveryEmail(email: string, redirectTo: string): Promise<void> {
  await fetch(`${SUPABASE_URL}/auth/v1/recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: ANON_KEY },
    body: JSON.stringify({ email, options: { redirectTo } }),
  });
}
function eco() {
  return db().schema("ecommerce");
}

class ApiError extends Error {
  status: number;
  code: string;
  /** Detalhes estruturados opcionais (ex.: divergências item a item de um pedido recusado). */
  details?: unknown;
  constructor(status: number, code: string, message?: string, details?: unknown) {
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const ALLOWED_ORIGINS = [
  "https://fullcommerce-storefront.ejnascimento1.workers.dev",
  "https://fullcommerce-admin.ejnascimento1.workers.dev",
  "https://odoya-storefront.ejnascimento1.workers.dev",
  "https://odoya-admin.ejnascimento1.workers.dev",
  "http://localhost:3000",
  "http://localhost:3001",
];

// As origens acima passam direto. Qualquer outra so passa se for o dominio (loja ou admin) de uma empresa ATIVA cadastrada
// em Empresas -- assim empresa nova (ex: Almir) nao exige editar nem redeployar o backend pra liberar o CORS.
async function isAllowedOrigin(origin: string | undefined): Promise<boolean> {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  let hostname: string;
  try {
    hostname = new URL(origin).hostname;
  } catch {
    return false;
  }
  if (!/^[a-z0-9.-]+$/i.test(hostname)) return false;
  const { data } = await eco()
    .from("companies")
    .select("id")
    .or(`domain.eq.${hostname},admin_domain.eq.${hostname}`)
    .eq("active", true)
    .maybeSingle();
  return !!data;
}

// O Supabase remove só "/functions/v1" antes de invocar esta function — o slug
// "api" continua fazendo parte do caminho (confirmado via debug), por isso o
// basePath aqui é "/api" e as rotas abaixo (ex: "/settings") ficam relativas a ele.
const app = new Hono().basePath("/api");

app.use(
  "*",
  cors({
    origin: async (origin) => ((await isAllowedOrigin(origin)) ? origin : ALLOWED_ORIGINS[0]),
    allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Client-Channel", "X-Device-Key"],
  }),
);

app.notFound((c) => c.json({ error: { code: "NOT_FOUND", message: "Rota inexistente" } }, 404));

app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json({ error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } }, err.status as 400);
  }
  console.error(err);
  return c.json({ error: { code: "INTERNAL_ERROR", message: String(err) } }, 500);
});

// ---------- Auth helpers ----------

async function bearerUser(c: Context) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const { data, error } = await db().auth.getUser(header.slice(7));
  if (error || !data.user) return null;
  return data.user;
}

async function requireCustomer(c: Context) {
  const user = await bearerUser(c);
  if (!user) throw new ApiError(401, "UNAUTHENTICATED");
  const { data } = await eco().from("customers").select("*").eq("auth_user_id", user.id).maybeSingle();
  if (!data) throw new ApiError(401, "UNAUTHENTICATED");
  return data;
}

async function requireAdmin(c: Context, opts: { skipDevice?: boolean } = {}) {
  const user = await bearerUser(c);
  if (!user) throw new ApiError(401, "UNAUTHENTICATED");
  const { data } = await eco().from("admin_users").select("*").eq("auth_user_id", user.id).maybeSingle();
  // active === false só existe pra login "staff" desativado pelo dono da empresa —
  // platformAdmin/vendorAdmin nunca têm essa coluna setada como false.
  if (!data || data.active === false) throw new ApiError(401, "UNAUTHENTICATED");
  // Equipe com perfil de acesso: carrega as permissoes do perfil junto com a pessoa. Se o perfil nao puder ser lido, a porta
  // fecha (nenhuma permissao) em vez de cair na lista antiga.
  if (data.role === "staff" && data.profile_id) {
    const { data: profile, error: profileError } = await eco().from("access_profiles").select("*").eq("id", data.profile_id).maybeSingle();
    data.profile_permissions = profileError ? [] : profilePermissionList(profile);
  }
  assertChannel(c, data);
  if (!opts.skipDevice) await assertDevice(c, data);
  return data;
}

// Aparelho do vendedor: com a trava ligada (Configurações -> App de vendas), a equipe só usa o app com a chave do aparelho
// ativado pelo link do cadastro do vendedor. Painel (canal adm) e dono da empresa não passam por aqui.
async function assertDevice(c: Context, admin: Row) {
  if (admin.role !== "staff" || c.req.header("X-Client-Channel") !== "app") return;
  const state = await deviceState(c, admin);
  if (state.status === "revoked") throw new ApiError(403, "DEVICE_REVOKED", "Este aparelho foi desligado. Peça um link novo ao administrador.");
  if (state.status === "not_activated") throw new ApiError(403, "DEVICE_NOT_ACTIVATED", "Ative este aparelho com o link enviado pelo administrador.");
}

async function deviceLockOn(companyId: unknown): Promise<boolean> {
  const { data } = await eco().from("store_settings").select("seller_app").eq("company_id", companyId).maybeSingle();
  return sellerAppOf(data?.seller_app).deviceLock === true;
}

async function deviceState(c: Context, admin: Row): Promise<{ lockOn: boolean; status: "ok" | "not_activated" | "revoked" | "not_needed" }> {
  if (admin.role !== "staff") return { lockOn: false, status: "not_needed" };
  const lockOn = await deviceLockOn(admin.company_id);
  if (!lockOn) return { lockOn, status: "not_needed" };
  const key = c.req.header("X-Device-Key");
  if (!key) return { lockOn, status: "not_activated" };
  const { data: dev } = await eco().from("seller_devices").select("id, admin_id, revoked_at, last_seen_at").eq("key_hash", await sha256Hex(key)).maybeSingle();
  if (!dev || dev.admin_id !== admin.id) return { lockOn, status: "not_activated" };
  if (dev.revoked_at) return { lockOn, status: "revoked" };
  if (!dev.last_seen_at || Date.now() - Date.parse(String(dev.last_seen_at)) > 10 * 60_000) {
    await eco().from("seller_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", dev.id);
  }
  return { lockOn, status: "ok" };
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomKey(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Código de ativação: 8 caracteres sem os que confundem (0/O, 1/I/L), mostrado como K7P4-QX9M.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
function randomCode(): string {
  const a = crypto.getRandomValues(new Uint8Array(8));
  const raw = [...a].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}
function normalizeCode(code: unknown): string {
  return String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// Canal: o painel (ADM) e o app do vendedor mandam o cabeçalho X-Client-Channel. Equipe só entra no canal que a
// permissão libera (acesso.adm / acesso.app). É controle de entrada; o que protege os dados continuam sendo as
// permissões por ação e a carteira, conferidas em cada rota.
function assertChannel(c: Context, admin: Row, forced?: "app" | "adm") {
  if (admin.role !== "staff") return;
  const channel = (forced ?? (c.req.header("X-Client-Channel") === "app" ? "app" : "adm")) === "app" ? "acesso.app" : "acesso.adm";
  if (!staffPermissions(admin).has(channel)) {
    throw new ApiError(
      403,
      "CHANNEL_FORBIDDEN",
      channel === "acesso.app" ? "Seu usuário não tem acesso ao app de vendas." : "Seu usuário não tem acesso ao painel. Use o app de vendas.",
    );
  }
}

// Só o admin da empresa 1 (fullcommerce, quem opera a plataforma) pode
// criar/editar outras empresas — o platformAdmin de cada empresa cliente
// (ex: Odoya) é dono só da própria loja, não enxerga as outras.
async function requirePlatformOwner(c: Context) {
  const admin = await requireAdmin(c);
  if (admin.company_id !== DEMO_COMPANY_ID) throw new ApiError(403, "FORBIDDEN");
  return admin;
}

// Dono da própria empresa (platformAdmin, qualquer empresa) — não confundir com
// requirePlatformOwner acima, que é só o operador da plataforma (empresa 1).
// Usado pra ações que só o dono de cada empresa pode fazer sobre a própria
// equipe (staff), como criar/editar login de vendedor/financeiro.
async function requirePlatformAdmin(c: Context) {
  const admin = await requireAdmin(c);
  if (admin.role !== "platformAdmin") throw new ApiError(403, "FORBIDDEN");
  return admin;
}

// Gate de acesso por aba pra login "staff" (vendedor/financeiro) — só adiciona
// restrição pro papel novo "staff"; platformAdmin e vendorAdmin mantêm
// exatamente o acesso que já tinham antes dessa função existir. Um staff sem a
// permissão listada em `permissions` recebe 403, não só fica escondido no menu.
async function requirePermission(c: Context, key: string) {
  const admin = await requireAdmin(c);
  if (admin.role === "staff") {
    if (Array.isArray(admin.permissions) && admin.permissions.includes(key)) return admin;
    throw new ApiError(403, "FORBIDDEN");
  }
  return admin;
}

// Permissao por acao (catalogo e calculo em permissions.ts). platformAdmin e vendorAdmin passam como antes (o vendorAdmin segue
// limitado ao proprio fornecedor dentro de cada rota); a equipe (staff) precisa ter a permissao efetiva. Perfil e ajustes por
// pessoa entram na etapa 2: as colunas ainda nao existem, entao hoje a base vem da lista antiga por aba (`permissions`).
function staffPermissions(admin: Record<string, unknown>): Set<Permission> {
  return effectivePermissions({
    role: admin.role as string,
    permissions: admin.permissions as string[] | null,
    profilePermissions: admin.profile_permissions as string[] | null | undefined,
    grants: admin.permission_grants as string[] | null | undefined,
    revokes: admin.permission_revokes as string[] | null | undefined,
  });
}

async function requirePerm(c: Context, key: Permission) {
  const admin = await requireAdmin(c);
  if (admin.role === "staff" && !staffPermissions(admin).has(key)) throw new ApiError(403, "FORBIDDEN");
  return admin;
}

// Listas de apoio usadas por mais de uma tela (ex: produtos na tela de promocoes): basta uma das permissoes.
async function requireAnyPerm(c: Context, keys: Permission[]) {
  const admin = await requireAdmin(c);
  if (admin.role === "staff") {
    const mine = staffPermissions(admin);
    if (!keys.some((k) => mine.has(k))) throw new ApiError(403, "FORBIDDEN");
  }
  return admin;
}

// ---------- Perfis de acesso (apoio) ----------

type Row = Record<string, unknown>;

// Permissoes que um perfil concede. O perfil Administrador (is_admin) sempre tem tudo, qualquer que seja o conteudo gravado.
function profilePermissionList(profile: Row | null | undefined): string[] {
  if (!profile) return [];
  return profile.is_admin ? [...PERMISSIONS] : ((profile.permissions as string[] | null) ?? []);
}

async function fetchProfile(companyId: unknown, profileId: unknown): Promise<Row | null> {
  if (typeof profileId !== "string" || !profileId) return null;
  const { data } = await eco().from("access_profiles").select("*").eq("id", profileId).eq("company_id", companyId as string).maybeSingle();
  return data ?? null;
}

async function companyProfilesById(companyId: unknown): Promise<Map<string, Row>> {
  const { data } = await eco().from("access_profiles").select("*").eq("company_id", companyId as string);
  return new Map<string, Row>((data ?? []).map((p: Row) => [p.id as string, p] as const));
}

async function countProfileMembers(companyId: unknown, profileId: unknown): Promise<number> {
  const { count } = await eco()
    .from("admin_users")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId as string)
    .eq("profile_id", profileId as string);
  return count ?? 0;
}

// Historico de mudancas de acesso. Melhor esforco: se o registro falhar, a mudanca ja feita nao e desfeita.
async function logAccess(admin: Row, action: string, targetType: string, target: { id?: unknown; name?: unknown }, details: Row = {}) {
  const { error } = await eco().from("access_audit_log").insert({
    company_id: admin.company_id,
    actor_admin_id: admin.id,
    actor_name: admin.name,
    action,
    target_type: targetType,
    target_id: target.id ?? null,
    target_name: String(target.name ?? ""),
    details,
  });
  if (error) console.error("access_audit_log", error.message);
}

function mapAccessProfile(p: Row, memberCount: number) {
  return {
    id: p.id,
    name: p.name,
    description: p.description ?? "",
    permissions: p.is_admin ? [...PERMISSIONS] : (p.permissions ?? []),
    isAdmin: !!p.is_admin,
    memberCount,
  };
}

// Hierarquia de visibilidade em Atividades: platformAdmin e quem é de um setor
// "vê tudo" (ex: Diretoria) não têm restrição (retorna null); supervisor do
// próprio setor vê todo mundo do mesmo setor; qualquer outro staff só vê as
// próprias atividades. vendorAdmin (sem sector_id) cai no caso "só as próprias"
// por segurança — ele não deveria acessar essa rota de qualquer forma (o menu
// já esconde), mas se acessar direto não vê nada de ninguém.
async function visibleAssigneeIds(admin: Record<string, unknown>): Promise<string[] | null> {
  if (admin.role === "platformAdmin") return null;
  // Gerente vê tudo igual à diretoria, mas concedido pessoa a pessoa — não
  // depende do setor da própria pessoa (por isso essa checagem vem antes de
  // olhar o sector_id, diferente do is_supervisor abaixo que é escopado ao setor).
  if (admin.is_manager) return null;
  if (!admin.sector_id) return [admin.id as string];
  const { data: sector } = await eco().from("staff_sectors").select("sees_all").eq("id", admin.sector_id as string).maybeSingle();
  if (sector?.sees_all) return null;
  if (!admin.is_supervisor) return [admin.id as string];
  const { data: sectorMates } = await eco()
    .from("admin_users")
    .select("id")
    .eq("company_id", admin.company_id as string)
    .eq("sector_id", admin.sector_id as string);
  return (sectorMates ?? []).map((m) => m.id as string);
}

async function signInAndGetToken(email: string, password: string) {
  return (await signInSession(email, password)).access_token;
}

async function signInSession(email: string, password: string) {
  const { data, error } = await db().auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new ApiError(401, "INVALID_CREDENTIALS");
  return data.session;
}

// Empresa 1 é o "fullcommerce" original, virado ambiente de demonstração —
// toda origem sem domínio próprio configurado cai aqui (hoje é sempre o caso,
// já que nenhum cliente configurou domínio ainda).
const DEMO_COMPANY_ID = "00000000-0000-0000-0000-000000000001";

// Rotas públicas (catálogo, cadastro) ainda não têm usuário logado pra saber
// a empresa — descobrem pelo domínio de onde veio a requisição (Origin do
// CORS). Cliente autenticado (admin ou customer) já carrega o company_id
// direto na própria linha (ver requireAdmin/requireCustomer), não precisa
// disso.
async function resolveCompanyId(c: Context): Promise<string> {
  const origin = c.req.header("Origin");
  if (!origin) return DEMO_COMPANY_ID;
  let hostname: string;
  try {
    hostname = new URL(origin).hostname;
  } catch {
    return DEMO_COMPANY_ID;
  }
  // Loja e admin de uma mesma empresa costumam ficar em subdomínios
  // diferentes (ex: odoya-storefront.* vs odoya-admin.*) — por isso duas
  // colunas de domínio, não uma. `domain` cobre a loja pública; `admin_domain`
  // cobre o admin (usado só na tela de autocadastro, antes do login existir).
  const { data } = await eco()
    .from("companies")
    .select("id")
    .or(`domain.eq.${hostname},admin_domain.eq.${hostname}`)
    .eq("active", true)
    .maybeSingle();
  return data?.id ?? DEMO_COMPANY_ID;
}

// ---------- Mappers (snake_case do banco -> camelCase do contrato) ----------

function mapAddress(a: Record<string, unknown>) {
  return {
    id: a.id,
    street: a.street,
    number: a.number,
    complement: a.complement ?? undefined,
    neighborhood: a.neighborhood,
    city: a.city,
    state: a.state,
    zipCode: a.zip_code,
    isDefault: a.is_default,
    label: a.label ?? undefined,
  };
}

// Nome do cliente para telas e listas: razão social (ou fantasia) da pessoa jurídica; `name` é só o contato.
// Cadastro mínimo (MVP) para vender. Mesma regra em packages/api-client/src/domain.ts (customerPendingFields).
function customerPendingFields(c: Row, addresses: Row[]): string[] {
  const out: string[] = [];
  const pj = c.document_type === "cnpj";
  const doc = String(c.document ?? "");
  if (!(pj ? isValidCNPJ(doc) : isValidCPF(doc))) out.push(pj ? "CNPJ válido" : "CPF válido");
  if (pj && !String(c.business_name ?? "").trim()) out.push("Razão social");
  if (!String(c.name ?? "").trim()) out.push(pj ? "Contato" : "Nome");
  if (String(c.phone ?? "").replace(/[^0-9]/g, "").length < 10) out.push("Telefone");
  if (!c.preferred_payment_method) out.push("Condição de pagamento");
  const a = addresses.find((x) => x.is_default) ?? addresses[0];
  const missing = !a
    ? ["rua", "número", "bairro", "cidade", "UF", "CEP"]
    : [
        !String(a.street ?? "").trim() && "rua",
        !String(a.number ?? "").trim() && "número",
        !String(a.neighborhood ?? "").trim() && "bairro",
        !String(a.city ?? "").trim() && "cidade",
        !String(a.state ?? "").trim() && "UF",
        String(a.zip_code ?? "").replace(/[^0-9]/g, "").length !== 8 && "CEP",
      ].filter(Boolean);
  if (missing.length) out.push(`Endereço de entrega (${missing.join(", ")})`);
  return out;
}

function customerDisplayName(c: Row): string {
  return String(c.business_name || c.trade_name || c.name || "").trim();
}

function mapCustomer(c: Record<string, unknown>, addresses: Record<string, unknown>[]) {
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    documentType: c.document_type,
    document: c.document,
    businessName: c.business_name ?? undefined,
    tradeName: c.trade_name ?? undefined,
    stateRegistration: c.state_registration ?? undefined,
    phone: c.phone,
    addresses: addresses.map(mapAddress),
    regionId: c.region_id ?? undefined,
    code: c.code ?? undefined,
    referenceCode: c.reference_code ?? undefined,
    preferredPaymentMethod: c.preferred_payment_method ?? undefined,
      assignedStaffId: c.assigned_staff_id ?? undefined,
    salesRepId: c.sales_rep_id ?? undefined,
    createdAt: c.created_at,
    createdVia: c.created_via ?? "loja",
    createdByName: c.created_by_name ?? undefined,
    status: c.status,
  };
}

function mapAdminUser(u: Record<string, unknown>, profile?: Record<string, unknown> | null) {
  const hasProfile = !!u.profile_id;
  const effective = effectivePermissions({
    role: u.role as string,
    permissions: u.permissions as string[] | null,
    profilePermissions: hasProfile ? profilePermissionList(profile) : undefined,
    grants: u.permission_grants as string[] | null | undefined,
    revokes: u.permission_revokes as string[] | null | undefined,
  });
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    vendorId: u.vendor_id ?? undefined,
    isPlatformOwner: u.company_id === DEMO_COMPANY_ID,
    // Lista antiga por aba, derivada da permissao efetiva: so pra telas antigas ainda publicadas. A tela nova usa effectivePermissions.
    permissions: u.role === "staff" ? legacyTabsFor(effective) : u.permissions ?? [],
    effectivePermissions: [...effective],
    profileId: u.profile_id ?? undefined,
    profileName: profile?.name ?? undefined,
    permissionGrants: u.permission_grants ?? [],
    permissionRevokes: u.permission_revokes ?? [],
    active: u.active ?? true,
    sectorId: u.sector_id ?? undefined,
    isSupervisor: u.is_supervisor ?? false,
    isManager: u.is_manager ?? false,
  };
}

function mapStaffSector(s: Record<string, unknown>) {
  return { id: s.id, name: s.name, seesAll: s.sees_all ?? false, defaultProfileId: s.default_profile_id ?? undefined };
}

function mapCompany(c: Record<string, unknown>) {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    domain: c.domain ?? undefined,
    adminDomain: c.admin_domain ?? undefined,
    active: c.active,
    createdAt: c.created_at,
    ecommerceType: c.ecommerce_type ?? "wholesale",
    branchCode: c.company_number,
    profile: c.profile ?? {},
  };
}

function mapVendor(v: Record<string, unknown>) {
  return {
    id: v.id,
    name: v.name,
    cnpj: v.cnpj,
    logoUrl: v.logo_url ?? undefined,
    description: v.description ?? undefined,
    active: v.active,
    isFeatured: v.is_featured,
    code: v.code ?? undefined,
    referenceCode: v.reference_code ?? undefined,
  };
}

function mapCategory(c: Record<string, unknown>) {
  return { id: c.id, name: c.name, slug: c.slug, icon: c.icon ?? undefined, parentCategoryId: c.parent_category_id ?? undefined };
}

function mapRegion(r: Record<string, unknown>) {
  return {
    id: r.id,
    name: r.name,
    active: r.active,
    cutoffTime: r.cutoff_time,
    estimatedDeliveryHours: r.estimated_delivery_hours,
    neighborhoods: r.neighborhoods ?? [],
  };
}

function mapVariant(v: Record<string, unknown>) {
  return { id: v.id, sku: v.sku, name: v.name, stock: v.stock, priceOverride: v.price_override ?? undefined };
}

function mapProduct(p: Record<string, unknown>, variants: Record<string, unknown>[] = [], autoPromotions: Record<string, unknown>[] = []) {
  const promoPrice = bestPromoPrice(p, autoPromotions);
  return {
    id: p.id,
    vendorId: p.vendor_id,
    name: p.name,
    description: p.description,
    sku: p.sku,
    customerReferenceCode: p.customer_reference_code ?? undefined,
    packaging: p.packaging ?? undefined,
    masterUnit: p.master_unit ?? undefined,
    categoryId: p.category_id,
    brand: p.brand ?? undefined,
    photos: p.photos ?? [],
    unitType: p.unit_type,
    basePrice: Number(p.base_price),
    salePrice: promoPrice ?? (p.sale_price != null && Number(p.sale_price) > 0 ? Number(p.sale_price) : undefined),
    promotionActive: promoPrice != null,
    boxQuantity: p.box_quantity ?? undefined,
    isVariableWeight: p.is_variable_weight,
    avgWeight: p.avg_weight != null ? Number(p.avg_weight) : undefined,
    isSeasonal: p.is_seasonal ?? false,
    sellerPrice: p.seller_price != null && Number(p.seller_price) > 0 ? Number(p.seller_price) : undefined,
    stock: p.stock,
    variants: variants.map(mapVariant),
    status: p.status,
    weight: p.weight != null ? Number(p.weight) : undefined,
  };
}

function mapPromotion(p: Record<string, unknown>) {
  return {
    id: p.id,
    type: p.type,
    rules: {
      productIds: p.product_ids?.length ? p.product_ids : undefined,
      categoryIds: p.category_ids?.length ? p.category_ids : undefined,
      vendorId: p.vendor_id ?? undefined,
      minOrderValue: p.min_order_value != null ? Number(p.min_order_value) : undefined,
    },
    value: Number(p.value),
    isFeatured: p.is_featured,
    startsAt: p.starts_at,
    endsAt: p.ends_at,
    couponCode: p.coupon_code ?? undefined,
    maxUses: p.max_uses ?? undefined,
    currentUses: p.current_uses,
  };
}

function mapSettings(s: Record<string, unknown>) {
  return {
    brandColor: s.brand_color,
    logoUrl: s.logo_url ?? undefined,
    banners: s.banners ?? [],
    promotionsEnabled: s.promotions_enabled,
    siteCopy: s.site_copy,
    footer: s.footer,
    minOrderValue: s.min_order_value != null ? Number(s.min_order_value) : undefined,
    freeShippingForCnpj: s.free_shipping_for_cnpj,
    shippingCost: Number(s.shipping_cost),
    pixKey: s.pix_key ?? undefined,
    pixReceiverName: s.pix_receiver_name ?? undefined,
    pixReceiverCity: s.pix_receiver_city ?? undefined,
    maxInstallments: s.max_installments,
    minInstallmentValue: Number(s.min_installment_value),
    interestFreeInstallments: s.interest_free_installments,
    monthlyInterestRate: Number(s.monthly_interest_rate),
    enabledPaymentMethods: s.enabled_payment_methods ?? ["pix", "debit", "credit", "cash"],
    allowAdjustmentsAfterDispatch: s.allow_adjustments_after_dispatch,
    whatsappTemplates: s.whatsapp_templates ?? undefined,
    // Atividades Automaticas (ver ecommerce.gerar_atividades_automaticas / atividades-automaticas-implementacao.md).
    // atividade_auto_round_robin_cursor NAO e exposto aqui de proposito -- e estado
    // interno so da funcao SQL do cron avancar o rodizio, nao um dado de configuracao
    // que a tela deva mostrar/editar.
    atividadeAutoAtivo: s.atividade_auto_ativo ?? false,
    atividadeAutoClienteInativoDias: s.atividade_auto_cliente_inativo_dias ?? 30,
    atividadeAutoCadastroSemCompraDias: s.atividade_auto_cadastro_sem_compra_dias ?? 15,
    atividadeAutoHorario: String(s.atividade_auto_horario ?? "08:00").slice(0, 5),
    atividadeAutoDiasSemana: s.atividade_auto_dias_semana ?? [1, 2, 3, 4, 5, 6, 7],
    atividadeAutoModoAtribuicao: s.atividade_auto_modo_atribuicao ?? "round_robin_todos",
    atividadeAutoSubconjuntoIds: s.atividade_auto_subconjunto_ids ?? undefined,
    sellerApp: sellerAppOf(s.seller_app),
    sellerAppMinVersion: s.seller_app_min_version ?? undefined,
    stockSource: stockSourceOf(s.stock_source),
  };
}

// Origem do estoque (Configurações -> Estoque): full (controle aqui), erp (integração) ou spreadsheet (planilha do cliente).
const STOCK_SOURCES = ["full", "erp", "spreadsheet"];
const STOCK_ERP_SYSTEMS = ["winthor", "sankhya", "protheus", "omie", "bling", "api", "other"];
const STOCK_SYNC_MINUTES = [15, 30, 60, 240, 1440];
function stockSourceOf(raw: unknown) {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const source = STOCK_SOURCES.includes(String(src.source)) ? String(src.source) : "full";
  const erpSystem = STOCK_ERP_SYSTEMS.includes(String(src.erpSystem)) ? String(src.erpSystem) : undefined;
  const erpName = typeof src.erpName === "string" && src.erpName.trim() ? src.erpName.trim().slice(0, 60) : undefined;
  const syncMinutes = STOCK_SYNC_MINUTES.includes(Number(src.syncMinutes)) ? Number(src.syncMinutes) : undefined;
  return { source, erpSystem, erpName, syncMinutes };
}

// App do vendedor: chaves que nascem desligadas (meta, comissão, conta corrente, mensagens). Ver SellerAppFeatures.
const SELLER_APP_KEYS = ["goals", "commission", "currentAccount", "messages", "supervisorMode", "managerMode", "leaderSellView", "orderOnBehalf", "deviceLock", "locationTracking"] as const;
function sellerAppOf(raw: unknown) {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(SELLER_APP_KEYS.map((k) => [k, src[k] === true]));
}

function mapOrder(o: Record<string, unknown>, items: Record<string, unknown>[], adjustments: Record<string, unknown>[] = []) {
  return {
    id: o.id,
    orderNumber: o.order_number,
    customerId: o.customer_id,
    items: items.map((i) => ({
      productId: i.product_id,
      vendorId: i.vendor_id,
      name: i.name,
      sku: i.sku,
      unitType: i.unit_type,
      unitPrice: Number(i.unit_price),
      quantity: Number(i.quantity),
      estimatedSubtotal: Number(i.estimated_subtotal),
      finalSubtotal: i.final_subtotal != null ? Number(i.final_subtotal) : undefined,
      listPrice: i.list_price != null ? Number(i.list_price) : undefined,
      packSize: Number(i.pack_size ?? 1) > 1 ? Number(i.pack_size) : undefined,
      packUnit: Number(i.pack_size ?? 1) > 1 ? i.pack_unit ?? undefined : undefined,
      packaging: Number(i.pack_size ?? 1) > 1 ? i.packaging ?? undefined : undefined,
      discountPercent: i.discount_percent != null && Number(i.discount_percent) > 0 ? Number(i.discount_percent) : undefined,
    })),
    shippingAddress: o.shipping_address,
    regionId: o.region_id ?? undefined,
    paymentMethod: o.payment_method,
    installments: o.installments ?? undefined,
    subtotal: Number(o.subtotal),
    discount: Number(o.discount),
    shipping: Number(o.shipping),
    total: Number(o.total),
    status: o.status,
    statusHistory: (o.order_status_history ?? []).map((h: Record<string, unknown>) => ({ status: h.status, changedAt: h.changed_at })),
    tracking: o.tracking ?? undefined,
    createdAt: o.created_at,
    origin: o.origin ?? "loja",
    sellerName: o.seller_name ?? undefined,
    note: o.note ?? undefined,
    financialHold: o.financial_hold ? true : undefined,
    financialStatus: o.financial_status ?? undefined,
    blockReasons: (o.block_reasons as string[] | null) ?? [],
    paymentStatus: o.payment_status ?? "pending",
    paymentConfirmedAt: o.payment_confirmed_at ?? undefined,
    paymentConfirmedBy: o.payment_confirmed_by ?? undefined,
    financialNote: o.financial_note ?? undefined,
    commercialAuthorizedBy: o.commercial_authorized_by ?? undefined,
    salesRepId: o.sales_rep_id ?? undefined,
    preNumber: o.pre_number ?? undefined,
    salesSupervisorId: o.sales_supervisor_id ?? undefined,
    salesManagerId: o.sales_manager_id ?? undefined,
    financialReleasedAt: o.financial_released_at ?? undefined,
    financialReleasedBy: o.financial_released_by ?? undefined,
    itemAdjustments: adjustments.map((a) => ({
      productId: a.product_id,
      productName: a.product_name,
      previousSubtotal: Number(a.previous_subtotal),
      newSubtotal: Number(a.new_subtotal),
      adminName: a.admin_name,
      changedAt: a.changed_at,
    })),
  };
}

async function fetchOrderAdjustments(orderId: string) {
  const { data } = await eco().from("order_item_adjustments").select("*").eq("order_id", orderId).order("changed_at", { ascending: true });
  return data ?? [];
}

function mapQuote(q: Record<string, unknown>, items: Record<string, unknown>[]) {
  return {
    id: q.id,
    quoteNumber: q.quote_number,
    customerId: q.customer_id,
    status: q.status,
    note: q.note ?? undefined,
    quotedTotal: q.quoted_total != null ? Number(q.quoted_total) : undefined,
    quotedAt: q.quoted_at ?? undefined,
    responseNote: q.response_note ?? undefined,
    addressId: q.address_id ?? undefined,
    convertedOrderId: q.converted_order_id ?? undefined,
    createdAt: q.created_at,
    items: items.map((i) => ({
      productId: i.product_id,
      vendorId: i.vendor_id,
      name: i.name,
      sku: i.sku,
      unitType: i.unit_type,
      quantity: Number(i.quantity),
      packSize: Number(i.pack_size ?? 1) > 1 ? Number(i.pack_size) : undefined,
      packUnit: Number(i.pack_size ?? 1) > 1 ? i.pack_unit ?? undefined : undefined,
      packaging: Number(i.pack_size ?? 1) > 1 ? i.packaging ?? undefined : undefined,
      referenceUnitPrice: i.reference_unit_price != null ? Number(i.reference_unit_price) : undefined,
    })),
  };
}

function mapCart(cart: Record<string, unknown>, items: Record<string, unknown>[]) {
  return {
    id: cart.id,
    customerId: cart.customer_id,
    localId: cart.local_id,
    isActive: cart.is_active,
    status: cart.status,
    items: items.map((i) => ({ productId: i.product_id, quantity: Number(i.quantity) })),
    updatedAt: cart.updated_at,
  };
}

// ---------- Domain (portado de packages/api-client/src/domain.ts) ----------

function unitPriceOf(p: Record<string, unknown>): number {
  return p.sale_price != null && Number(p.sale_price) > 0 ? Number(p.sale_price) : Number(p.base_price);
}

// Venda por embalagem (porte de packSizeOf em packages/api-client/src/domain.ts): produto padrão (un/kg, sem peso
// variável) com quant. master > 1 é vendido em embalagens — quantidade 2 numa CX 20KG = 40 × preço unitário. Produto
// "cx" (preço já por caixa) e peso variável não multiplicam.
function packSizeOf(p: Record<string, unknown>): number {
  if (p.is_variable_weight || p.unit_type === "cx") return 1;
  const n = Number(p.box_quantity);
  return Number.isFinite(n) && n > 1 ? n : 1;
}

// Colunas de embalagem congeladas no item (espelho do pedido/orçamento). Só preenche quando multiplica.
function packColumns(p: Record<string, unknown>) {
  const packSize = packSizeOf(p);
  return { pack_size: packSize, pack_unit: packSize > 1 ? p.master_unit ?? null : null, packaging: packSize > 1 ? p.packaging ?? null : null };
}

function buildOrderItem(p: Record<string, unknown>, quantity: number, autoPromotions: Record<string, unknown>[] = []) {
  const unitPrice = bestPromoPrice(p, autoPromotions) ?? unitPriceOf(p);
  const pack = packColumns(p);
  const estimatedSubtotal = p.is_variable_weight ? unitPrice * Number(p.avg_weight ?? 1) * quantity : unitPrice * quantity * pack.pack_size;
  return {
    product_id: p.id,
    vendor_id: p.vendor_id,
    name: p.name,
    sku: p.sku,
    unit_type: p.unit_type,
    unit_price: unitPrice,
    quantity,
    estimated_subtotal: Math.round(estimatedSubtotal * 100) / 100,
    ...pack,
  };
}

function matchRegionByNeighborhood(regions: Record<string, unknown>[], neighborhood: string) {
  const target = neighborhood.trim().toLowerCase();
  if (!target) return undefined;
  return regions.find((r) => r.active && (r.neighborhoods as string[]).some((n) => n.trim().toLowerCase() === target));
}

// A região só é resolvida uma vez, no cadastro. Se o admin cria a zona de entrega
// DEPOIS que o cliente já existia, o cliente ficaria "fora de zona" pra sempre sem
// isso — então toda vez que carregamos o cliente, tentamos casar de novo com o
// bairro do endereço padrão e persistimos se achar.
async function resolveCustomerRegion(customer: Record<string, unknown>) {
  if (customer.region_id) return customer;
  const { data: addresses } = await eco().from("addresses").select("*").eq("customer_id", customer.id);
  const defaultAddress = (addresses ?? []).find((a) => a.is_default) ?? addresses?.[0];
  if (!defaultAddress) return customer;
  const { data: regions } = await eco().from("delivery_regions").select("*").eq("company_id", customer.company_id);
  const region = matchRegionByNeighborhood(regions ?? [], defaultAddress.neighborhood as string);
  if (!region) return customer;
  const { data: updated } = await eco().from("customers").update({ region_id: region.id }).eq("id", customer.id).select("*").single();
  return updated ?? customer;
}

function calculateShipping(documentType: string, settings: Record<string, unknown>): number {
  if (documentType === "cnpj" && settings.free_shipping_for_cnpj) return 0;
  return Number(settings.shipping_cost);
}

function isPromotionActive(p: Record<string, unknown>, at: string = new Date().toISOString()): boolean {
  if ((p.starts_at as string) > at || (p.ends_at as string) < at) return false;
  if (p.max_uses != null && (p.current_uses as number) >= (p.max_uses as number)) return false;
  return true;
}

function calculatePromotionDiscount(
  promotion: Record<string, unknown>,
  lines: { product: Record<string, unknown>; subtotal: number }[],
  orderSubtotal: number,
): number {
  if (promotion.min_order_value && orderSubtotal < Number(promotion.min_order_value)) return 0;
  const categoryIds = (promotion.category_ids as string[]) ?? [];
  const productIds = (promotion.product_ids as string[]) ?? [];
  const eligible = lines.filter((line) => {
    if (categoryIds.length && !categoryIds.includes(line.product.category_id as string)) return false;
    if (promotion.vendor_id && line.product.vendor_id !== promotion.vendor_id) return false;
    if (productIds.length && !productIds.includes(line.product.id as string)) return false;
    return true;
  });
  const eligibleSubtotal = eligible.reduce((sum, l) => sum + l.subtotal, 0);
  if (eligibleSubtotal <= 0) return 0;
  if (promotion.type === "percentage") return Math.round(eligibleSubtotal * (Number(promotion.value) / 100) * 100) / 100;
  if (promotion.type === "fixed" || promotion.type === "coupon") return Math.min(Number(promotion.value), eligibleSubtotal);
  return 0;
}

// Extraído de POST /orders — cálculo de frete/desconto/total a partir de um
// subtotal já pronto (subtotal em si é responsabilidade de quem chama, porque
// o carrinho normal soma preço vivo de produto e a conversão de orçamento usa
// o valor já congelado em quotes/quote_items — ver convertQuoteToOrderInternal
// abaixo). `promotionLines` só é necessário quando `couponCode` é informado
// (a checagem de elegibilidade da promoção por categoria/fornecedor/produto).
async function calculateOrderTotals(
  companyId: string,
  documentType: string,
  subtotal: number,
  couponCode: string | null | undefined,
  promotionLines: { product: Record<string, unknown>; subtotal: number }[],
): Promise<{ discount: number; shipping: number; total: number; appliedPromotion: Record<string, unknown> | null }> {
  const { data: settings } = await eco().from("store_settings").select("*").eq("company_id", companyId).single();
  if (settings.min_order_value && subtotal < Number(settings.min_order_value)) throw new ApiError(422, "BELOW_MIN_ORDER_VALUE");

  let discount = 0;
  let shipping = calculateShipping(documentType, settings);
  let appliedPromotion: Record<string, unknown> | null = null;
  if (couponCode && settings.promotions_enabled) {
    const { data: promotion } = await eco()
      .from("promotions")
      .select("*")
      .eq("company_id", companyId)
      .ilike("coupon_code", couponCode.trim())
      .maybeSingle();
    if (promotion && isPromotionActive(promotion)) {
      appliedPromotion = promotion;
      if (promotion.type === "freeShipping") shipping = 0;
      else discount = calculatePromotionDiscount(promotion, promotionLines, subtotal);
    }
  }
  const total = Math.max(0, subtotal - discount) + shipping;
  return { discount, shipping, total, appliedPromotion };
}

// Extraído de POST /orders — grava orders/order_items/order_status_history.
// `items` já vem no formato de linha pronta pra `order_items` (mesmo shape que
// `buildOrderItem()` devolve), faltando só `company_id`/`order_id` (preenchidos
// aqui na hora do insert).
async function insertOrder(params: {
  companyId: string;
  customerId: string;
  items: Record<string, unknown>[];
  shippingAddress: Record<string, unknown>;
  regionId?: string | null;
  paymentMethod: string;
  installments?: number | null;
  subtotal: number;
  discount: number;
  shipping: number;
  total: number;
  couponCode?: string | null;
  // Colunas a mais (ex.: pedido digitado pelo vendedor: origin, seller_admin_id, seller_name, note). Opcional: a loja e a
  // conversão de orçamento não passam nada e continuam gravando igual a antes.
  extra?: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const { data: orderNumberRow } = await eco().rpc("next_order_number");
  const orderNumber = orderNumberRow as unknown as string;
  const now = new Date().toISOString();
  const state = await orderInitialState({
    origin: (params.extra?.origin as string) === "painel" ? "painel" : "loja",
    paymentMethod: params.paymentMethod,
    financialHold: !!params.extra?.financial_hold,
    items: params.items as Row[],
  });

  const { data: order, error: orderError } = await eco()
    .from("orders")
    .insert({
      company_id: params.companyId,
      order_number: orderNumber,
      customer_id: params.customerId,
      shipping_address: params.shippingAddress,
      region_id: params.regionId ?? null,
      payment_method: params.paymentMethod,
      installments: params.paymentMethod === "credit" ? params.installments ?? null : null,
      subtotal: params.subtotal,
      discount: params.discount,
      shipping: params.shipping,
      total: params.total,
      status: state.status,
      block_reasons: state.blockReasons,
      payment_status: "pending",
      coupon_code: params.couponCode ?? null,
      ...(params.extra ?? {}),
    })
    .select("*")
    .single();
  if (orderError) throw new ApiError(500, "DB_ERROR", orderError.message);

  await eco()
    .from("order_items")
    .insert(params.items.map((i) => ({ ...i, company_id: params.companyId, order_id: order.id })));
  await eco()
    .from("order_status_history")
    .insert([{ company_id: params.companyId, order_id: order.id, status: state.status, changed_at: now }]);
  return order;
}

// ---------- Situação do pedido ----------
// Bloqueado -> Liberado -> Montado -> Faturado -> Em entrega -> Entregue (ou Cancelado). Pagamento é do financeiro
// (payment_status), não é status. Mesma regra em packages/api-client/src/domain.ts (initialOrderState).
const ORDER_FLOW = ["BLOCKED", "RELEASED", "ASSEMBLED", "INVOICED", "OUT_FOR_DELIVERY", "DELIVERED"];
const PREPAID_METHODS = new Set(["pix", "credit", "debit"]);

async function orderInitialState(input: { origin: "loja" | "painel"; paymentMethod: string; financialHold: boolean; items: Row[] }) {
  const reasons: string[] = [];
  if (input.financialHold) reasons.push("financeiro");
  if (input.origin === "loja" && PREPAID_METHODS.has(input.paymentMethod)) reasons.push("pagamento");
  // Estoque: quantidade (na unidade do produto: caixa × quant. master) acima do disponível.
  const ids = [...new Set(input.items.map((i) => i.product_id as string))];
  if (ids.length) {
    const { data: products } = await eco().from("products").select("*").in("id", ids);
    const byId = new Map((products ?? []).map((p) => [p.id as string, p]));
    const short = input.items.some((i) => {
      const p = byId.get(i.product_id as string);
      if (!p) return false;
      const qty = Number(i.quantity) * (p.is_variable_weight ? 1 : packSizeOf(p));
      return qty > Number(p.stock ?? 0);
    });
    if (short) reasons.push("estoque");
  }
  return { status: reasons.length ? "BLOCKED" : "RELEASED", blockReasons: reasons };
}

// Tira um motivo de bloqueio (e o que mais vier em `patch`). Sem motivos, Bloqueado vira Liberado (com histórico).
async function releaseOrderReason(companyId: string, orderId: string, reason: string, patch: Row = {}) {
  const { data: order } = await eco().from("orders").select("*").eq("id", orderId).eq("company_id", companyId).maybeSingle();
  if (!order) throw new ApiError(404, "NOT_FOUND");
  const reasons = ((order.block_reasons as string[] | null) ?? []).filter((r) => r !== reason);
  const status = order.status === "BLOCKED" && reasons.length === 0 ? "RELEASED" : order.status;
  const { data: updated, error } = await eco()
    .from("orders")
    .update({ ...patch, block_reasons: reasons, status })
    .eq("id", order.id)
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  if (status !== order.status) {
    await eco().from("order_status_history").insert({ company_id: companyId, order_id: order.id, status, changed_at: new Date().toISOString() });
  }
  return updated;
}

async function fullOrder(order: Row) {
  const [{ data: items }, { data: history }] = await Promise.all([
    eco().from("order_items").select("*").eq("order_id", order.id),
    eco().from("order_status_history").select("*").eq("order_id", order.id),
  ]);
  return mapOrder({ ...order, order_status_history: history }, items ?? [], await fetchOrderAdjustments(order.id as string));
}

// Converte um orçamento (`quotes`) já aceito (`status = 'accepted'`) num
// `Order` de verdade, reaproveitando os `quote_items` (preço/sku/fornecedor já
// congelados no momento do orçamento) em vez de buscar preço vivo de produto —
// diferente do carrinho normal. Compartilhada por `POST /quotes/:id/convert`
// (cliente) e `POST /admin/quotes/:id/convert` (vendedor em nome do cliente) —
// só muda quem chama e como o dono do orçamento é resolvido, a lógica de
// conversão em si é uma só, pra nunca divergir entre os dois caminhos.
async function convertQuoteToOrderInternal(
  quoteId: string,
  companyId: string,
  customerId: string,
  paymentMethod: string,
  installments: number | null | undefined,
  addressIdInput: string | null | undefined,
): Promise<Record<string, unknown>> {
  const { data: quote } = await eco().from("quotes").select("*").eq("id", quoteId).eq("company_id", companyId).maybeSingle();
  if (!quote || quote.customer_id !== customerId) throw new ApiError(404, "NOT_FOUND");
  if (quote.converted_order_id) throw new ApiError(422, "QUOTE_ALREADY_CONVERTED");
  if (quote.status !== "accepted") throw new ApiError(422, "QUOTE_NOT_ACCEPTED");

  // address_id pode já estar confirmado (via POST /quotes/:id/address) ou vir
  // junto no mesmo payload da conversão — qualquer um dos dois caminhos serve,
  // mas se vier explícito aqui precisa mesmo assim pertencer a esse cliente.
  const finalAddressId = addressIdInput ?? (quote.address_id as string | null);
  if (!finalAddressId) throw new ApiError(422, "ADDRESS_REQUIRED");
  const { data: address } = await eco().from("addresses").select("*").eq("id", finalAddressId).eq("customer_id", customerId).maybeSingle();
  if (!address) throw new ApiError(422, "ADDRESS_NOT_FOUND");

  const { data: customer } = await eco().from("customers").select("*").eq("id", customerId).maybeSingle();
  if (!customer) throw new ApiError(404, "NOT_FOUND");

  const { data: quoteItems } = await eco().from("quote_items").select("*").eq("quote_id", quote.id);
  if (!quoteItems || quoteItems.length === 0) throw new ApiError(422, "QUOTE_EMPTY");

  const items = quoteItems.map((qi) => {
    const unitPrice = Number(qi.reference_unit_price ?? 0);
    const quantity = Number(qi.quantity);
    return {
      product_id: qi.product_id,
      vendor_id: qi.vendor_id,
      name: qi.name,
      sku: qi.sku,
      unit_type: qi.unit_type,
      unit_price: unitPrice,
      quantity,
      // Embalagem congelada no orçamento: quantidade em embalagens × quant. master.
      estimated_subtotal: Math.round(unitPrice * quantity * Number(qi.pack_size ?? 1) * 100) / 100,
      pack_size: Number(qi.pack_size ?? 1),
      pack_unit: qi.pack_unit ?? null,
      packaging: qi.packaging ?? null,
    };
  });
  const referenceSubtotal = items.reduce((sum, i) => sum + i.estimated_subtotal, 0);
  // O valor acordado com o cliente é `quoted_total` (definido pelo vendedor em
  // PATCH /admin/quotes/:id) — quando presente, é ele que vira o subtotal do
  // pedido (o vendedor pode ter negociado um valor diferente da soma "de
  // tabela" dos itens); os itens do pedido continuam guardando o preço de
  // referência individual de cada um, só o total do pedido reflete o valor
  // negociado. Sem `quoted_total` (não deveria acontecer pra um orçamento já
  // `accepted`, mas por segurança), cai pra soma dos preços de referência.
  const subtotal = quote.quoted_total != null ? Number(quote.quoted_total) : referenceSubtotal;

  const { discount, shipping, total } = await calculateOrderTotals(companyId, customer.document_type as string, subtotal, null, []);

  const order = await insertOrder({
    companyId,
    customerId: customer.id as string,
    items,
    shippingAddress: mapAddress(address),
    regionId: customer.region_id as string | null,
    paymentMethod,
    installments,
    subtotal,
    discount,
    shipping,
    total,
    couponCode: null,
  });

  const { error: quoteUpdateError } = await eco()
    .from("quotes")
    .update({ converted_order_id: order.id, status: "converted", address_id: finalAddressId })
    .eq("id", quote.id);
  if (quoteUpdateError) throw new ApiError(500, "DB_ERROR", quoteUpdateError.message);

  const { data: fullItems } = await eco().from("order_items").select("*").eq("order_id", order.id);
  const { data: history } = await eco().from("order_status_history").select("*").eq("order_id", order.id);
  return mapOrder({ ...order, order_status_history: history }, fullItems ?? [], await fetchOrderAdjustments(order.id as string));
}

// Promoções sem código de cupom são "automáticas": aplicam sozinhas, sem o
// cliente digitar nada — tanto no preço mostrado no catálogo quanto no total
// do pedido. Promoções com couponCode continuam exigindo que o cliente
// digite o código no checkout (ver calculatePromotionDiscount).
function activeAutoPromotions(promotions: Record<string, unknown>[]): Record<string, unknown>[] {
  return promotions.filter(
    (p) => isPromotionActive(p) && !p.coupon_code && (p.type === "percentage" || p.type === "fixed"),
  );
}

function bestPromoPrice(product: Record<string, unknown>, autoPromotions: Record<string, unknown>[]): number | null {
  const base = unitPriceOf(product);
  let best: number | null = null;
  for (const promo of autoPromotions) {
    const categoryIds = (promo.category_ids as string[]) ?? [];
    const productIds = (promo.product_ids as string[]) ?? [];
    if (categoryIds.length && !categoryIds.includes(product.category_id as string)) continue;
    if (promo.vendor_id && product.vendor_id !== promo.vendor_id) continue;
    if (productIds.length && !productIds.includes(product.id as string)) continue;
    const discounted = promo.type === "percentage" ? base * (1 - Number(promo.value) / 100) : Math.max(0, base - Number(promo.value));
    if (best === null || discounted < best) best = discounted;
  }
  if (best === null) return null;
  const rounded = Math.round(best * 100) / 100;
  return rounded < base ? rounded : null;
}

function isValidCPF(value: string): boolean {
  const cpf = value.replace(/\D/g, "");
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const checkDigit = (base: string) => {
    let sum = 0;
    let weight = base.length + 1;
    for (const digit of base) {
      sum += Number(digit) * weight;
      weight--;
    }
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  const d1 = checkDigit(cpf.slice(0, 9));
  const d2 = checkDigit(cpf.slice(0, 9) + d1);
  return cpf === cpf.slice(0, 9) + String(d1) + String(d2);
}

function isValidCNPJ(value: string): boolean {
  const cnpj = value.replace(/\D/g, "");
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const checkDigit = (base: string, weights: number[]) => {
    const sum = base.split("").reduce((acc, digit, i) => acc + Number(digit) * weights[i], 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = checkDigit(cnpj.slice(0, 12), w1);
  const d2 = checkDigit(cnpj.slice(0, 12) + d1, w2);
  return cnpj === cnpj.slice(0, 12) + String(d1) + String(d2);
}

// Já existe cliente com este CPF/CNPJ nesta empresa? Compara os números (aceita o documento gravado com ou sem pontuação).
async function documentInUse(companyId: string, documentValue: string): Promise<boolean> {
  const digits = String(documentValue ?? "").replace(/\D/g, "");
  if (!digits) return false;
  const masked =
    digits.length === 11
      ? digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4")
      : digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  const { data } = await eco().from("customers").select("id").eq("company_id", companyId).in("document", [digits, masked]).limit(1);
  return (data ?? []).length > 0;
}

// ---------- Rotas públicas (catálogo) ----------

app.get("/regions", async (c) => {
  const companyId = await resolveCompanyId(c);
  const includeInactive = c.req.query("includeInactive") === "true";
  let query = eco().from("delivery_regions").select("*").eq("company_id", companyId);
  if (!includeInactive) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapRegion));
});

app.get("/categories", async (c) => {
  const companyId = await resolveCompanyId(c);
  const { data, error } = await eco().from("categories").select("*").eq("company_id", companyId).order("name");
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapCategory));
});

app.get("/vendors", async (c) => {
  const companyId = await resolveCompanyId(c);
  const featured = c.req.query("featured") === "true";
  const includeInactive = c.req.query("includeInactive") === "true";
  let query = eco().from("vendors").select("*").eq("company_id", companyId);
  if (!includeInactive) query = query.eq("active", true);
  if (featured) query = query.eq("is_featured", true);
  const { data, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapVendor));
});

async function getActiveAutoPromotions(companyId: string): Promise<Record<string, unknown>[]> {
  const { data } = await eco().from("promotions").select("*").eq("company_id", companyId);
  return activeAutoPromotions(data ?? []);
}

app.get("/products", async (c) => {
  const companyId = await resolveCompanyId(c);
  const categoryId = c.req.query("categoryId");
  const vendorId = c.req.query("vendorId");
  const q = c.req.query("q");
  const page = Number(c.req.query("page") ?? "1");
  const pageSize = Number(c.req.query("pageSize") ?? "24");
  let query = eco().from("products").select("*", { count: "exact" }).eq("company_id", companyId).eq("status", "active");
  if (categoryId) query = query.eq("category_id", categoryId);
  if (vendorId) query = query.eq("vendor_id", vendorId);
  if (q) query = query.or(`name.ilike.%${q}%,sku.ilike.%${q}%`);
  const from = (page - 1) * pageSize;
  const [{ data, error, count }, autoPromotions] = await Promise.all([
    query.range(from, from + pageSize - 1),
    getActiveAutoPromotions(companyId),
  ]);
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json({ items: (data ?? []).map((p) => mapProduct(p, [], autoPromotions)), total: count ?? 0, page, pageSize });
});

app.get("/products/best-sellers", async (c) => {
  const companyId = await resolveCompanyId(c);
  const limit = Number(c.req.query("limit") ?? "12");
  const { data: items, error } = await eco()
    .from("order_items")
    .select("product_id, quantity, orders!inner(status, company_id)")
    .eq("orders.company_id", companyId)
    .not("orders.status", "in", "(CANCELLED,REFUNDED)");
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const totals = new Map<string, number>();
  for (const i of items ?? []) totals.set(i.product_id as string, (totals.get(i.product_id as string) ?? 0) + Number(i.quantity));
  const topIds = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
  if (topIds.length === 0) return c.json([]);
  const [{ data: products }, autoPromotions] = await Promise.all([
    eco().from("products").select("*").eq("company_id", companyId).in("id", topIds).eq("status", "active"),
    getActiveAutoPromotions(companyId),
  ]);
  const byId = new Map((products ?? []).map((p) => [p.id, p]));
  return c.json(topIds.map((id) => byId.get(id)).filter(Boolean).map((p) => mapProduct(p!, [], autoPromotions)));
});

app.get("/products/:id", async (c) => {
  const companyId = await resolveCompanyId(c);
  const { data: product, error } = await eco().from("products").select("*").eq("id", c.req.param("id")).eq("company_id", companyId).maybeSingle();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  if (!product) throw new ApiError(404, "NOT_FOUND");
  const [{ data: variants }, autoPromotions] = await Promise.all([
    eco().from("product_variants").select("*").eq("product_id", product.id),
    getActiveAutoPromotions(companyId),
  ]);
  return c.json(mapProduct(product, variants ?? [], autoPromotions));
});

app.get("/settings", async (c) => {
  const companyId = await resolveCompanyId(c);
  const { data, error } = await eco().from("store_settings").select("*").eq("company_id", companyId).maybeSingle();
  if (error || !data) throw new ApiError(500, "DB_ERROR", error?.message);
  return c.json(mapSettings(data));
});

app.get("/promotions/active", async (c) => {
  const companyId = await resolveCompanyId(c);
  const featuredOnly = c.req.query("featured") === "true";
  let query = eco().from("promotions").select("*").eq("company_id", companyId);
  if (featuredOnly) query = query.eq("is_featured", true);
  const { data, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).filter((p) => isPromotionActive(p)).map(mapPromotion));
});

app.get("/promotions/coupon/:code", async (c) => {
  const companyId = await resolveCompanyId(c);
  const { data: settings } = await eco().from("store_settings").select("promotions_enabled").eq("company_id", companyId).maybeSingle();
  if (!settings?.promotions_enabled) return c.json(null);
  const code = c.req.param("code").trim().toUpperCase();
  const { data } = await eco().from("promotions").select("*").eq("company_id", companyId).ilike("coupon_code", code).maybeSingle();
  if (!data || !isPromotionActive(data)) return c.json(null);
  return c.json(mapPromotion(data));
});

// ---------- Auth do cliente ----------

app.post("/auth/register", async (c) => {
  const companyId = await resolveCompanyId(c);
  const body = await c.req.json();
  const { name, email, password, documentType, document, businessName, phone, address, businessAddress, referenceCode } = body;
  const isValidDoc = documentType === "cpf" ? isValidCPF(document) : isValidCNPJ(document);
  if (!isValidDoc) throw new ApiError(422, "INVALID_DOCUMENT");
  if (await documentInUse(companyId, document)) throw new ApiError(422, "DOCUMENT_IN_USE");

  const { data: created, error: createError } = await db().auth.admin.createUser({ email, password, email_confirm: true });
  if (createError || !created.user) throw new ApiError(422, "EMAIL_IN_USE", createError?.message);

  const { data: regions } = await eco().from("delivery_regions").select("*").eq("company_id", companyId);
  const region = matchRegionByNeighborhood(regions ?? [], address.neighborhood);
  const { data: codeRow } = await eco().rpc("next_customer_code");

  const { data: customer, error: insertError } = await eco()
    .from("customers")
    .insert({
      company_id: companyId,
      auth_user_id: created.user.id,
      name,
      email,
      document_type: documentType,
      document,
      business_name: businessName ?? null,
      phone,
      region_id: region?.id ?? null,
      code: codeRow,
      reference_code: referenceCode ?? null,
      status: "active",
    })
    .select("*")
    .single();
  if (insertError) {
    await db().auth.admin.deleteUser(created.user.id);
    throw new ApiError(500, "DB_ERROR", insertError.message);
  }

  const addressRows = [
    { company_id: companyId, customer_id: customer.id, ...toAddressRow(address), is_default: true, label: address.label ?? "Entrega" },
  ];
  if (businessAddress) {
    addressRows.push({
      company_id: companyId,
      customer_id: customer.id,
      ...toAddressRow(businessAddress),
      is_default: false,
      label: businessAddress.label ?? "Endereço",
    });
  }
  const { data: insertedAddresses } = await eco().from("addresses").insert(addressRows).select("*");

  const token = await signInAndGetToken(email, password);
  return c.json({ token, customer: mapCustomer(customer, insertedAddresses ?? []) });
});

function toAddressRow(a: Record<string, unknown>) {
  return {
    street: a.street,
    number: a.number,
    complement: a.complement ?? null,
    neighborhood: a.neighborhood,
    city: a.city,
    state: a.state,
    zip_code: a.zipCode,
  };
}

app.post("/auth/login", async (c) => {
  const { email, password } = await c.req.json();
  const token = await signInAndGetToken(email, password);
  const { data: user } = await db().auth.getUser(token);
  let { data: customer } = await eco().from("customers").select("*").eq("auth_user_id", user.user!.id).maybeSingle();
  if (!customer) {
    // Senha certa, mas o login é de administrador (entra no painel). Quem sabe a senha, então nada é revelado a terceiros.
    const { data: adminRow } = await eco()
      .from("admin_users")
      .select("name, role, company_id")
      .eq("auth_user_id", user.user!.id)
      .limit(1)
      .maybeSingle();
    if (adminRow) {
      // Administrador da própria empresa entrando na loja dela: cria (uma vez) um cliente normal ligado ao login dele, para
      // poder usar e testar a loja com as mesmas credenciais. Os pedidos são de verdade; o administrador cancela pelo painel.
      const storeCompanyId = await resolveCompanyId(c);
      if (adminRow.role === "platformAdmin" && adminRow.company_id === storeCompanyId) {
        const { data: company } = await eco().from("companies").select("profile").eq("id", storeCompanyId).maybeSingle();
        const profile = (company?.profile ?? {}) as Record<string, unknown>;
        const { data: created, error: createError } = await eco()
          .from("customers")
          .insert({
            company_id: storeCompanyId,
            auth_user_id: user.user!.id,
            name: adminCustomerName(String(adminRow.name ?? "")),
            email: String(user.user!.email ?? email).toLowerCase(),
            document_type: "cpf",
            document: validCpfFromSeed(String(user.user!.id)),
            phone: String(profile.phone ?? "") || "(00) 00000-0000",
            created_via: "painel",
            created_by_name: ADMIN_LOGIN_MARK,
          })
          .select("*")
          .single();
        if (!createError && created) customer = created;
      }
      if (!customer) {
        // Outra empresa, ou o e-mail já é cliente em outro lugar: avisa e indica o painel dela.
        const { data: co } = await eco().from("companies").select("admin_domain").eq("id", adminRow.company_id).maybeSingle();
        const host = String(co?.admin_domain ?? "").replace(/^https?:\/\//, "");
        throw new ApiError(403, "ADMIN_ACCOUNT", "Login de administrador.", host ? { adminUrl: `https://${host}` } : undefined);
      }
    } else {
      throw new ApiError(401, "INVALID_CREDENTIALS");
    }
  }
  const resolved = await resolveCustomerRegion(customer);
  const { data: addresses } = await eco().from("addresses").select("*").eq("customer_id", resolved.id);
  return c.json({ token, customer: mapCustomer(resolved, addresses ?? []) });
});

// ---------- Primeiro acesso (cliente cadastrado pelo painel) ----------

async function findPendingFirstAccess(companyId: string, email: string) {
  // ilike sem curingas: escapa % e _ para o e-mail ser comparado literalmente (sem diferenciar maiúsculas).
  const literal = String(email ?? "").trim().replace(/[\\%_]/g, (m) => `\\${m}`);
  if (!literal) return null;
  const { data: customer } = await eco().from("customers").select("*").eq("company_id", companyId).ilike("email", literal).maybeSingle();
  if (!customer?.auth_user_id) return null;
  const { data: authUser } = await db().auth.admin.getUserById(customer.auth_user_id);
  if (authUser?.user?.app_metadata?.first_access_pending !== true) return null;
  return { customer, authUserId: customer.auth_user_id as string };
}

app.post("/auth/first-access/check", async (c) => {
  const companyId = await resolveCompanyId(c);
  const { email } = await c.req.json();
  return c.json({ pending: (await findPendingFirstAccess(companyId, email)) !== null });
});

// Só vale uma vez (a marca é apagada ao definir a senha) e exige o CPF/CNPJ do cadastro junto com o e-mail,
// para que saber só o e-mail não baste para tomar a conta.
app.post("/auth/first-access", async (c) => {
  const companyId = await resolveCompanyId(c);
  const { email, document, password } = await c.req.json();
  if (typeof password !== "string" || password.length < 6) throw new ApiError(422, "WEAK_PASSWORD");
  const pending = await findPendingFirstAccess(companyId, email);
  const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
  if (!pending || !digits(document) || digits(document) !== digits(pending.customer.document)) {
    throw new ApiError(403, "FIRST_ACCESS_INVALID");
  }
  const { error: updateError } = await db().auth.admin.updateUserById(pending.authUserId, {
    password,
    app_metadata: { first_access_pending: false },
  });
  if (updateError) throw new ApiError(500, "AUTH_ERROR", updateError.message);
  const token = await signInAndGetToken(pending.customer.email, password);
  const resolved = await resolveCustomerRegion(pending.customer);
  const { data: addresses } = await eco().from("addresses").select("*").eq("customer_id", resolved.id);
  return c.json({ token, customer: mapCustomer(resolved, addresses ?? []) });
});

app.post("/auth/forgot-password", async (c) => {
  const { email } = await c.req.json();
  const origin = c.req.header("Origin") ?? ALLOWED_ORIGINS[0];
  await sendRecoveryEmail(email, `${origin}/conta/redefinir-senha`);
  return c.body(null, 204);
});

app.post("/auth/logout", (c) => c.body(null, 204));

app.get("/customers/me", async (c) => {
  const user = await bearerUser(c);
  if (!user) return c.json(null);
  const { data: customer } = await eco().from("customers").select("*").eq("auth_user_id", user.id).maybeSingle();
  if (!customer) return c.json(null);
  const resolved = await resolveCustomerRegion(customer);
  const { data: addresses } = await eco().from("addresses").select("*").eq("customer_id", resolved.id);
  return c.json(mapCustomer(resolved, addresses ?? []));
});

// ---------- Pedidos (cliente) ----------

app.post("/orders", async (c) => {
  const customer = await requireCustomer(c);
  const input = await c.req.json();

  const { data: address } = await eco().from("addresses").select("*").eq("id", input.addressId).eq("customer_id", customer.id).maybeSingle();
  if (!address) throw new ApiError(422, "ADDRESS_NOT_FOUND");

  const productIds = input.items.map((i: { productId: string }) => i.productId);
  const [{ data: products }, autoPromotions] = await Promise.all([
    eco().from("products").select("*").eq("company_id", customer.company_id).in("id", productIds),
    getActiveAutoPromotions(customer.company_id),
  ]);
  const productById = new Map((products ?? []).map((p) => [p.id, p]));

  const items = input.items.map((i: { productId: string; quantity: number }) => {
    const product = productById.get(i.productId);
    if (!product) throw new ApiError(422, "PRODUCT_NOT_FOUND");
    return buildOrderItem(product, i.quantity, autoPromotions);
  });
  const subtotal = items.reduce((sum: number, i: { estimated_subtotal: number }) => sum + i.estimated_subtotal, 0);
  const promotionLines = items.map((it: { product_id: string; estimated_subtotal: number }) => ({
    product: productById.get(it.product_id)!,
    subtotal: it.estimated_subtotal,
  }));

  const { discount, shipping, total, appliedPromotion } = await calculateOrderTotals(
    customer.company_id,
    customer.document_type,
    subtotal,
    input.couponCode,
    promotionLines,
  );

  const order = await insertOrder({
    companyId: customer.company_id,
    customerId: customer.id,
    items,
    shippingAddress: mapAddress(address),
    regionId: customer.region_id,
    paymentMethod: input.paymentMethod,
    installments: input.installments,
    subtotal,
    discount,
    shipping,
    total,
    couponCode: appliedPromotion ? input.couponCode : null,
  });
  if (appliedPromotion) {
    await eco()
      .from("promotions")
      .update({ current_uses: (appliedPromotion.current_uses as number) + 1 })
      .eq("id", appliedPromotion.id);
  }

  const { data: fullItems } = await eco().from("order_items").select("*").eq("order_id", order.id);
  const { data: history } = await eco().from("order_status_history").select("*").eq("order_id", order.id);
  return c.json(mapOrder({ ...order, order_status_history: history }, fullItems ?? [], await fetchOrderAdjustments(order.id)));
});

app.get("/orders", async (c) => {
  const customer = await requireCustomer(c);
  const { data: orders } = await eco().from("orders").select("*").eq("customer_id", customer.id).order("created_at", { ascending: false });
  const results = await Promise.all(
    (orders ?? []).map(async (o) => {
      const { data: items } = await eco().from("order_items").select("*").eq("order_id", o.id);
      const { data: history } = await eco().from("order_status_history").select("*").eq("order_id", o.id);
      return mapOrder({ ...o, order_status_history: history }, items ?? [], await fetchOrderAdjustments(o.id));
    }),
  );
  return c.json(results);
});

app.get("/orders/:id", async (c) => {
  const customer = await requireCustomer(c);
  const { data: order } = await eco().from("orders").select("*").eq("id", c.req.param("id")).maybeSingle();
  if (!order || order.customer_id !== customer.id) throw new ApiError(404, "NOT_FOUND");
  const { data: items } = await eco().from("order_items").select("*").eq("order_id", order.id);
  const { data: history } = await eco().from("order_status_history").select("*").eq("order_id", order.id);
  return c.json(mapOrder({ ...order, order_status_history: history }, items ?? [], await fetchOrderAdjustments(order.id)));
});

// ---------- Orçamentos (cliente) ----------

app.post("/quotes", async (c) => {
  const customer = await requireCustomer(c);
  const input = await c.req.json();
  const productIds = input.items.map((i: { productId: string }) => i.productId);
  const { data: products } = await eco().from("products").select("*").eq("company_id", customer.company_id).in("id", productIds);
  const productById = new Map((products ?? []).map((p) => [p.id, p]));

  const { data: quoteNumberRow } = await eco().rpc("next_quote_number");
  const { data: quote, error } = await eco()
    .from("quotes")
    .insert({ company_id: customer.company_id, quote_number: quoteNumberRow, customer_id: customer.id, note: input.note ?? null })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);

  const itemRows = input.items.map((i: { productId: string; quantity: number }) => {
    const p = productById.get(i.productId);
    if (!p) throw new ApiError(422, "PRODUCT_NOT_FOUND");
    return {
      company_id: customer.company_id,
      quote_id: quote.id,
      product_id: p.id,
      vendor_id: p.vendor_id,
      name: p.name,
      sku: p.sku,
      unit_type: p.unit_type,
      quantity: i.quantity,
      reference_unit_price: unitPriceOf(p),
      ...packColumns(p),
    };
  });
  await eco().from("quote_items").insert(itemRows);
  const { data: fullItems } = await eco().from("quote_items").select("*").eq("quote_id", quote.id);
  return c.json(mapQuote(quote, fullItems ?? []));
});

app.get("/quotes", async (c) => {
  const customer = await requireCustomer(c);
  const { data: quotes } = await eco().from("quotes").select("*").eq("customer_id", customer.id).order("created_at", { ascending: false });
  const results = await Promise.all(
    (quotes ?? []).map(async (q) => {
      const { data: items } = await eco().from("quote_items").select("*").eq("quote_id", q.id);
      return mapQuote(q, items ?? []);
    }),
  );
  return c.json(results);
});

// Cliente confirma/anexa o endereço de entrega pra um orçamento já aceito
// (status = 'accepted') — só depois disso POST /quotes/:id/convert consegue
// converter em pedido de verdade. Aceita `addressId` (endereço já cadastrado
// desse cliente) OU `address` (dados de um endereço novo, mesmo formato usado
// em /auth/register e /admin/customers/:id/addresses), criando-o na hora.
app.post("/quotes/:id/address", async (c) => {
  const customer = await requireCustomer(c);
  const input = await c.req.json();
  const { data: quote } = await eco().from("quotes").select("*").eq("id", c.req.param("id")).eq("customer_id", customer.id).maybeSingle();
  if (!quote) throw new ApiError(404, "NOT_FOUND");
  if (quote.status !== "accepted") throw new ApiError(422, "QUOTE_NOT_ACCEPTED");

  let addressId: string;
  if (input.addressId) {
    const { data: address } = await eco().from("addresses").select("id").eq("id", input.addressId).eq("customer_id", customer.id).maybeSingle();
    if (!address) throw new ApiError(422, "ADDRESS_NOT_FOUND");
    addressId = address.id as string;
  } else if (input.address) {
    if (input.address.isDefault) {
      await eco().from("addresses").update({ is_default: false }).eq("customer_id", customer.id);
    }
    const { data: created, error } = await eco()
      .from("addresses")
      .insert({
        company_id: customer.company_id,
        customer_id: customer.id,
        ...toAddressRow(input.address),
        is_default: input.address.isDefault ?? false,
        label: input.address.label ?? null,
      })
      .select("*")
      .single();
    if (error) throw new ApiError(500, "DB_ERROR", error.message);
    addressId = created.id as string;
  } else {
    throw new ApiError(422, "ADDRESS_REQUIRED");
  }

  const { data: updated, error } = await eco().from("quotes").update({ address_id: addressId }).eq("id", quote.id).select("*").single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const { data: items } = await eco().from("quote_items").select("*").eq("quote_id", quote.id);
  return c.json(mapQuote(updated, items ?? []));
});

// Converte o orçamento em `Order` de verdade — ver convertQuoteToOrderInternal.
// `addressId` no corpo é opcional: o endereço já pode ter sido confirmado via
// POST /quotes/:id/address; se vier aqui também, precisa bater com esse
// mesmo cliente (checado dentro da função compartilhada).
app.post("/quotes/:id/convert", async (c) => {
  const customer = await requireCustomer(c);
  const input = await c.req.json();
  const order = await convertQuoteToOrderInternal(
    c.req.param("id"),
    customer.company_id,
    customer.id,
    input.paymentMethod,
    input.installments,
    input.addressId,
  );
  return c.json(order);
});

// ---------- Carrinhos persistidos (cliente) ----------
// O cliente pode ter varios carrinhos (o ativo + os deixados pra tras, "Meus carrinhos" na loja). Todos
// vao pro servidor pra equipe de vendas conseguir contatar quem abandonou. A loja identifica cada um pelo
// proprio id local (local_id) e manda o estado completo; quem foi mexido por ultimo (updatedAt) ganha, entao
// um aparelho com dados velhos nunca sobrescreve um carrinho mais novo.

async function listOpenCarts(customerId: string) {
  const { data: carts } = await eco()
    .from("carts")
    .select("*")
    .eq("customer_id", customerId)
    .eq("status", "open")
    .order("updated_at", { ascending: false });
  const ids = (carts ?? []).map((cart) => cart.id as string);
  const { data: items } = ids.length
    ? await eco().from("cart_items").select("*").in("cart_id", ids)
    : { data: [] as Record<string, unknown>[] };
  return (carts ?? []).map((cart) =>
    mapCart(
      cart,
      (items ?? []).filter((i) => i.cart_id === cart.id),
    ),
  );
}

app.get("/carts", async (c) => {
  const customer = await requireCustomer(c);
  return c.json(await listOpenCarts(customer.id));
});

app.put("/carts", async (c) => {
  const customer = await requireCustomer(c);
  const input = await c.req.json();
  const incoming = (input.carts ?? []) as {
    localId: string;
    items?: { productId: string; quantity: number }[];
    isActive?: boolean;
    updatedAt?: string;
    discarded?: boolean;
  }[];

  const { data: existingRows } = await eco().from("carts").select("*").eq("customer_id", customer.id);
  const existingByLocalId = new Map((existingRows ?? []).map((row) => [row.local_id as string, row]));
  let activeLocalId: string | null = null;

  for (const cart of incoming) {
    if (!cart.localId) continue;
    const existing = existingByLocalId.get(cart.localId);

    // Cliente apagou o carrinho em "Meus carrinhos": guarda os itens mas tira da lista de abandonados.
    if (cart.discarded) {
      if (existing && existing.status !== "discarded") {
        await eco().from("carts").update({ status: "discarded", is_active: false }).eq("id", existing.id);
      }
      continue;
    }
    if (existing?.status === "discarded") continue;

    const clientTs =
      cart.updatedAt && !Number.isNaN(Date.parse(cart.updatedAt)) ? new Date(cart.updatedAt).toISOString() : new Date().toISOString();
    if (cart.isActive) activeLocalId = cart.localId;

    let cartId: string;
    let replaceItems: boolean;
    if (!existing) {
      const { data: created, error } = await eco()
        .from("carts")
        .insert({
          company_id: customer.company_id,
          customer_id: customer.id,
          local_id: cart.localId,
          is_active: !!cart.isActive,
          updated_at: clientTs,
        })
        .select("id")
        .single();
      if (error) throw new ApiError(500, "DB_ERROR", error.message);
      cartId = created.id as string;
      replaceItems = true;
    } else {
      cartId = existing.id as string;
      replaceItems = Date.parse(clientTs) > Date.parse(existing.updated_at as string);
      if (replaceItems) await eco().from("carts").update({ updated_at: clientTs }).eq("id", cartId);
    }
    if (!replaceItems) continue;

    await eco().from("cart_items").delete().eq("cart_id", cartId);
    const wanted = (cart.items ?? []).filter((i) => i.productId && Number(i.quantity) > 0);
    if (wanted.length > 0) {
      const { data: validProducts } = await eco()
        .from("products")
        .select("id")
        .eq("company_id", customer.company_id)
        .in(
          "id",
          wanted.map((i) => i.productId),
        );
      const validIds = new Set((validProducts ?? []).map((p) => p.id as string));
      const rows = wanted
        .filter((i) => validIds.has(i.productId))
        .map((i) => ({
          company_id: customer.company_id,
          cart_id: cartId,
          product_id: i.productId,
          quantity: Number(i.quantity),
        }));
      if (rows.length > 0) {
        const { error } = await eco().from("cart_items").insert(rows);
        if (error) throw new ApiError(500, "DB_ERROR", error.message);
      }
    }
  }

  // So um carrinho ativo por cliente.
  if (activeLocalId) {
    await eco().from("carts").update({ is_active: false }).eq("customer_id", customer.id).neq("local_id", activeLocalId);
    await eco().from("carts").update({ is_active: true }).eq("customer_id", customer.id).eq("local_id", activeLocalId);
  }

  return c.json(await listOpenCarts(customer.id));
});

// ---------- Auth do admin ----------

app.post("/admin/auth/register", async (c) => {
  const companyId = await resolveCompanyId(c);
  const { name, email, password } = await c.req.json();
  const { data: created, error: createError } = await db().auth.admin.createUser({ email, password, email_confirm: true });
  if (createError || !created.user) throw new ApiError(422, "EMAIL_IN_USE", createError?.message);
  const { data: adminUser, error } = await eco()
    .from("admin_users")
    .insert({ company_id: companyId, auth_user_id: created.user.id, name, email, role: "platformAdmin" })
    .select("*")
    .single();
  if (error) {
    await db().auth.admin.deleteUser(created.user.id);
    throw new ApiError(500, "DB_ERROR", error.message);
  }
  const token = await signInAndGetToken(email, password);
  return c.json({ token, adminUser: mapAdminUser(adminUser) });
});

app.post("/admin/auth/login", async (c) => {
  const { email, password } = await c.req.json();
  const session = await signInSession(email, password);
  const token = session.access_token;
  const { data: user } = await db().auth.getUser(token);
  const { data: adminUser } = await eco().from("admin_users").select("*").eq("auth_user_id", user.user!.id).maybeSingle();
  if (!adminUser) throw new ApiError(401, "INVALID_CREDENTIALS");
  if (adminUser.active === false) throw new ApiError(401, "INVALID_CREDENTIALS");
  const profile = adminUser.profile_id ? await fetchProfile(adminUser.company_id, adminUser.profile_id) : null;
  if (adminUser.role === "staff" && adminUser.profile_id) adminUser.profile_permissions = profile ? profilePermissionList(profile) : [];
  assertChannel(c, adminUser);
  // refreshToken: só o app do vendedor guarda (pra renovar o acesso sozinho e conseguir mandar a fila de pedidos
  // depois de horas sem sinal). O painel ignora e continua com o token de 1 hora.
  return c.json({ token, refreshToken: session.refresh_token, adminUser: mapAdminUser(adminUser, profile) });
});

// Renova o acesso do app do vendedor com o refreshToken do login. Cada renovação devolve um par novo (o anterior deixa
// de valer). Pública: quem valida é o próprio Supabase Auth.
app.post("/admin/auth/refresh", async (c) => {
  const { refreshToken } = await c.req.json().catch(() => ({}));
  if (typeof refreshToken !== "string" || !refreshToken) throw new ApiError(401, "INVALID_REFRESH");
  const { data, error } = await db().auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session) throw new ApiError(401, "INVALID_REFRESH");
  return c.json({ token: data.session.access_token, refreshToken: data.session.refresh_token });
});

app.post("/admin/auth/forgot-password", async (c) => {
  const { email } = await c.req.json();
  const origin = c.req.header("Origin") ?? ALLOWED_ORIGINS[0];
  await sendRecoveryEmail(email, `${origin}/redefinir-senha`);
  return c.body(null, 204);
});

app.post("/admin/auth/logout", (c) => c.body(null, 204));

app.get("/admin/auth/me", async (c) => {
  const user = await bearerUser(c);
  if (!user) return c.json(null);
  const { data: adminUser } = await eco().from("admin_users").select("*").eq("auth_user_id", user.id).maybeSingle();
  const profile = adminUser?.profile_id ? await fetchProfile(adminUser.company_id, adminUser.profile_id) : null;
  return c.json(adminUser ? mapAdminUser(adminUser, profile) : null);
});

// ---------- Admin: produtos ----------

app.post("/products", async (c) => {
  const admin = await requirePerm(c, "produtos.editar");
  const input = await c.req.json();
  const vendorId = admin.role === "vendorAdmin" ? admin.vendor_id : input.vendorId;
  // Campos obrigatórios conferidos ANTES de gerar o SKU: antes, um fornecedor/categoria vazio só falhava no banco (erro 500) e
  // ainda gastava um número de código de produto.
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (typeof vendorId !== "string" || !UUID.test(vendorId)) throw new ApiError(422, "MISSING_FIELD", "Escolha o fornecedor.");
  if (typeof input.categoryId !== "string" || !UUID.test(input.categoryId)) throw new ApiError(422, "MISSING_FIELD", "Escolha a categoria.");
  if (typeof input.name !== "string" || !input.name.trim()) throw new ApiError(422, "MISSING_FIELD", "Informe o nome do produto.");
  if (!["un", "kg", "cx"].includes(input.unitType)) throw new ApiError(422, "MISSING_FIELD", "Escolha a unidade base.");
  if (!Number.isFinite(Number(input.basePrice)) || input.basePrice === "" || input.basePrice === null) throw new ApiError(422, "MISSING_FIELD", "Informe o preço de tabela.");
  // SKU nunca vem do admin — sempre gerado pelo banco ({número da empresa} + sequencial
  // de 5 dígitos, ex: empresa 1 → 100001, 100002...). Evita o admin digitar o código
  // errado (de outro produto) por engano, e garante que nunca colide entre empresas.
  const { data: skuRow, error: skuError } = await eco().rpc("next_product_code", { p_company_id: admin.company_id });
  if (skuError) throw new ApiError(500, "DB_ERROR", skuError.message);
  const { data, error } = await eco()
    .from("products")
    .insert({
      company_id: admin.company_id,
      vendor_id: vendorId,
      category_id: input.categoryId,
      name: input.name,
      description: input.description ?? "",
      sku: skuRow as unknown as string,
      customer_reference_code: input.customerReferenceCode || null,
      packaging: typeof input.packaging === "string" && input.packaging.trim() ? input.packaging.trim().slice(0, 40) : null,
      master_unit: typeof input.masterUnit === "string" && input.masterUnit.trim() ? input.masterUnit.trim().toUpperCase().slice(0, 10) : null,
      brand: input.brand ?? null,
      photos: input.photos ?? [],
      unit_type: input.unitType,
      base_price: input.basePrice,
      sale_price: input.salePrice && input.salePrice > 0 ? input.salePrice : null,
      box_quantity: input.boxQuantity ?? null,
      is_variable_weight: input.isVariableWeight ?? false,
      avg_weight: input.avgWeight ?? null,
      is_seasonal: input.isSeasonal ?? false,
      seller_price: admin.role === "vendorAdmin" ? null : priceOrNull(input.sellerPrice),
      // Limites de preço do Novo pedido: fornecedor (vendorAdmin) não define a margem da plataforma.
      max_discount_percent: admin.role === "vendorAdmin" ? null : productLimitValue(input.maxDiscountPercent),
      max_surcharge_percent: admin.role === "vendorAdmin" ? null : productLimitValue(input.maxSurchargePercent),
      stock: input.stock ?? 0,
      status: input.status ?? "active",
      weight: input.weight ?? null,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") throw new ApiError(422, "DUPLICATE_REFERENCE_CODE", "Já existe um produto com esse código de referência do cliente.");
    throw new ApiError(500, "DB_ERROR", error.message);
  }
  // Produto novo já nasce com a unidade de venda equivalente ao cadastro (o admin ajusta em Unidades e preços).
  await eco().from("product_sale_units").insert(defaultSaleUnitRows(data));
  return c.json(mapAdminProduct(data));
});

app.patch("/products/:id", async (c) => {
  const admin = await requirePerm(c, "produtos.editar");
  const patch = await c.req.json();
  const { data: existing } = await eco().from("products").select("vendor_id, company_id").eq("id", c.req.param("id")).maybeSingle();
  if (!existing || existing.company_id !== admin.company_id) throw new ApiError(404, "NOT_FOUND");
  if (admin.role === "vendorAdmin" && existing.vendor_id !== admin.vendor_id) throw new ApiError(403, "FORBIDDEN");

  const row: Record<string, unknown> = {};
  // "sku" de propósito fora daqui — o código do produto é gerado uma vez na criação
  // (next_product_code) e nunca mais muda, pra não correr risco de alguém editar pro
  // código de outro produto por engano.
  const map: Record<string, string> = {
    vendorId: "vendor_id",
    categoryId: "category_id",
    name: "name",
    description: "description",
    customerReferenceCode: "customer_reference_code",
    packaging: "packaging",
    masterUnit: "master_unit",
    brand: "brand",
    photos: "photos",
    unitType: "unit_type",
    basePrice: "base_price",
    salePrice: "sale_price",
    boxQuantity: "box_quantity",
    isVariableWeight: "is_variable_weight",
    avgWeight: "avg_weight",
    isSeasonal: "is_seasonal",
    stock: "stock",
    status: "status",
    weight: "weight",
  };
  for (const [k, v] of Object.entries(patch)) if (map[k]) row[map[k]] = v;
  if ("vendor_id" in row && admin.role !== "platformAdmin") delete row.vendor_id;
  if ("sale_price" in row && (!row.sale_price || Number(row.sale_price) <= 0)) row.sale_price = null;
  if ("customer_reference_code" in row && !row.customer_reference_code) row.customer_reference_code = null;
  if ("packaging" in row) row.packaging = typeof row.packaging === "string" && row.packaging.trim() ? row.packaging.trim().slice(0, 40) : null;
  if ("master_unit" in row) {
    row.master_unit = typeof row.master_unit === "string" && row.master_unit.trim() ? row.master_unit.trim().toUpperCase().slice(0, 10) : null;
  }
  if (admin.role !== "vendorAdmin") {
    if ("maxDiscountPercent" in patch) row.max_discount_percent = productLimitValue(patch.maxDiscountPercent);
    if ("maxSurchargePercent" in patch) row.max_surcharge_percent = productLimitValue(patch.maxSurchargePercent);
    if ("sellerPrice" in patch) row.seller_price = priceOrNull(patch.sellerPrice);
  }

  const { data, error } = await eco().from("products").update(row).eq("id", c.req.param("id")).eq("company_id", admin.company_id).select("*").single();
  if (error) {
    if (error.code === "23505") throw new ApiError(422, "DUPLICATE_REFERENCE_CODE", "Já existe um produto com esse código de referência do cliente.");
    throw new ApiError(500, "DB_ERROR", error.message);
  }
  return c.json(mapAdminProduct(data));
});

app.post("/products/:id/photos", async (c) => {
  await requirePerm(c, "produtos.editar");
  const form = await c.req.formData();
  const file = form.get("file") as File;
  if (!file) throw new ApiError(422, "FILE_REQUIRED");
  const path = `${c.req.param("id")}/${Date.now()}-${file.name}`;
  const { error } = await db().storage.from("ecommerce-product-photos").upload(path, file, { contentType: file.type });
  if (error) throw new ApiError(500, "STORAGE_ERROR", error.message);
  const { data } = db().storage.from("ecommerce-product-photos").getPublicUrl(path);
  return c.json({ url: data.publicUrl });
});

app.get("/admin/products", async (c) => {
  const admin = await requireAnyPerm(c, ["produtos.ver", "pedidos.ver", "promocoes.ver", "promocoes.editar"]);
  let query = eco().from("products").select("*").eq("company_id", admin.company_id).order("name");
  if (admin.role === "vendorAdmin") query = query.eq("vendor_id", admin.vendor_id);
  const { data, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map((p) => mapAdminProduct(p)));
});

// Sem aplicar bestPromoPrice de propósito: o admin precisa ver/editar o
// preço promocional de verdade que está gravado no produto, não o preço já
// misturado com uma Promoção de campanha (isso é só pra exibição pública).
app.get("/admin/products/:id", async (c) => {
  const admin = await requireAnyPerm(c, ["produtos.ver", "pedidos.ver", "promocoes.ver", "promocoes.editar"]);
  const { data: product, error } = await eco().from("products").select("*").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  if (!product) throw new ApiError(404, "NOT_FOUND");
  if (admin.role === "vendorAdmin" && product.vendor_id !== admin.vendor_id) throw new ApiError(403, "FORBIDDEN");
  const { data: variants } = await eco().from("product_variants").select("*").eq("product_id", product.id);
  return c.json(mapAdminProduct(product, variants ?? []));
});

// ---------- Admin: unidades de venda do produto (Produtos → Unidades e preços) ----------
// Cada unidade tem fator sobre a unidade base do produto e o jeito de precificar em cada canal (loja e força de vendas).
// O PUT troca a lista inteira (o que não vier é apagado). Pedido ainda não usa (Entrega 2).

const SALE_UNIT_MODES = ["factor", "discount", "fixed"];

function mapSaleUnit(u: Row) {
  const num = (v: unknown) => (v != null ? Number(v) : undefined);
  return {
    id: u.id,
    productId: u.product_id,
    unit: u.unit,
    factor: Number(u.factor),
    variableWeight: u.variable_weight,
    minQty: Number(u.min_qty),
    step: Number(u.step),
    storeMode: u.store_mode,
    storeDiscountPercent: Number(u.store_discount_percent),
    storePrice: num(u.store_price),
    sellerMode: u.seller_mode,
    sellerDiscountPercent: Number(u.seller_discount_percent),
    sellerPrice: num(u.seller_price),
    isDefault: u.is_default,
    active: u.active,
    sort: u.sort,
  };
}

function defaultSaleUnitRows(p: Row) {
  const base = { company_id: p.company_id, product_id: p.id };
  const unitType = String(p.unit_type);
  const box = Number(p.box_quantity ?? 0);
  if (p.is_variable_weight) {
    return [{ ...base, unit: "PC", factor: Number(p.avg_weight) > 0 ? Number(p.avg_weight) : 1, variable_weight: true, is_default: true, sort: 0 }];
  }
  if (unitType === "cx") return [{ ...base, unit: "CX", factor: 1, is_default: true, sort: 0 }];
  const loose = { ...base, unit: unitType.toUpperCase(), factor: 1, step: unitType === "kg" ? 0.001 : 1 };
  if (box > 1) {
    const sigla = String(p.master_unit ?? "").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 4) || "CX";
    return [
      { ...base, unit: sigla, factor: box, is_default: true, sort: 0 },
      { ...loose, active: false, sort: 1 },
    ];
  }
  return [{ ...loose, is_default: true, sort: 0 }];
}

async function productForSaleUnits(c: Context, admin: Row) {
  const { data: product } = await eco().from("products").select("id, company_id, vendor_id").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!product) throw new ApiError(404, "NOT_FOUND");
  if (admin.role === "vendorAdmin" && product.vendor_id !== admin.vendor_id) throw new ApiError(403, "FORBIDDEN");
  return product;
}

app.get("/admin/products/:id/sale-units", async (c) => {
  const admin = await requireAnyPerm(c, ["produtos.ver", "pedidos.ver", "pedidos.criar"]);
  const product = await productForSaleUnits(c, admin);
  const { data, error } = await eco().from("product_sale_units").select("*").eq("product_id", product.id).order("sort").order("factor");
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapSaleUnit));
});

app.put("/admin/products/:id/sale-units", async (c) => {
  const admin = await requirePerm(c, "produtos.editar");
  const product = await productForSaleUnits(c, admin);
  const body = await c.req.json();
  const list = Array.isArray(body?.units) ? body.units : null;
  if (!list || list.length === 0 || list.length > 12) throw new ApiError(422, "INVALID_UNITS", "Envie de 1 a 12 unidades.");
  const pct = (v: unknown) => Math.max(0, Math.min(99.99, Number(v) || 0));
  const pos = (v: unknown, d: number) => (Number(v) > 0 ? Math.round(Number(v) * 1000) / 1000 : d);
  const mode = (v: unknown) => (SALE_UNIT_MODES.includes(String(v)) ? String(v) : "factor");
  // Fornecedor (vendorAdmin) não mexe no preço da força de vendas — mantém o que já estava (ou fator).
  const { data: current } = await eco().from("product_sale_units").select("*").eq("product_id", product.id);
  const before = new Map((current ?? []).map((u) => [`${u.unit}|${Number(u.factor)}`, u]));
  const seen = new Set<string>();
  let defaults = 0;
  const rows = list.map((u: Row, i: number) => {
    const unit = String(u.unit ?? "").trim().toUpperCase();
    if (!/^[A-Z]{1,4}$/.test(unit)) throw new ApiError(422, "INVALID_UNIT", `Sigla inválida: ${unit || "(vazia)"}.`);
    const factor = pos(u.factor, 0);
    if (!(factor > 0)) throw new ApiError(422, "INVALID_FACTOR", `Fator de ${unit} precisa ser maior que zero.`);
    const key = `${unit}|${factor}`;
    if (seen.has(key)) throw new ApiError(422, "DUPLICATE_UNIT", `${unit} com fator ${factor} está repetida.`);
    seen.add(key);
    const isDefault = u.isDefault === true && u.active !== false;
    if (isDefault) defaults++;
    const prev = before.get(key);
    const vendorLocked = admin.role === "vendorAdmin";
    const row: Row = {
      company_id: admin.company_id,
      product_id: product.id,
      unit,
      factor,
      variable_weight: u.variableWeight === true,
      min_qty: pos(u.minQty, 1),
      step: pos(u.step, 1),
      store_mode: mode(u.storeMode),
      store_discount_percent: pct(u.storeDiscountPercent),
      store_price: priceOrNull(u.storePrice),
      seller_mode: vendorLocked ? (prev?.seller_mode ?? "factor") : mode(u.sellerMode),
      seller_discount_percent: vendorLocked ? Number(prev?.seller_discount_percent ?? 0) : pct(u.sellerDiscountPercent),
      seller_price: vendorLocked ? (prev?.seller_price ?? null) : priceOrNull(u.sellerPrice),
      is_default: isDefault,
      active: u.active !== false,
      sort: i,
      updated_at: new Date().toISOString(),
    };
    if (row.store_mode === "fixed" && row.store_price == null) throw new ApiError(422, "PRICE_REQUIRED", `${unit}: informe o preço próprio da loja.`);
    if (row.seller_mode === "fixed" && row.seller_price == null) throw new ApiError(422, "PRICE_REQUIRED", `${unit}: informe o preço próprio da força de vendas.`);
    return row;
  });
  if (!rows.some((r: Row) => r.active)) throw new ApiError(422, "NO_ACTIVE_UNIT", "Deixe pelo menos uma unidade ativa.");
  if (defaults > 1) throw new ApiError(422, "MANY_DEFAULTS", "Só uma unidade pode ser a padrão.");
  if (defaults === 0) rows[rows.findIndex((r: Row) => r.active)].is_default = true;

  const del = await eco().from("product_sale_units").delete().eq("product_id", product.id);
  if (del.error) throw new ApiError(500, "DB_ERROR", del.error.message);
  const { data, error } = await eco().from("product_sale_units").insert(rows).select("*");
  if (error) {
    // Volta a lista anterior se a gravação nova falhar.
    if (current?.length) await eco().from("product_sale_units").insert(current);
    throw new ApiError(500, "DB_ERROR", error.message);
  }
  return c.json((data ?? []).sort((a, b) => a.sort - b.sort).map(mapSaleUnit));
});

// ---------- Admin: fornecedores ----------

app.post("/vendors", async (c) => {
  const admin = await requirePerm(c, "fornecedores.gerenciar");
  const input = await c.req.json();
  const { data, error } = await eco()
    .from("vendors")
    .insert({
      company_id: admin.company_id,
      name: input.name,
      cnpj: input.cnpj,
      logo_url: input.logoUrl ?? null,
      description: input.description ?? null,
      active: input.active ?? true,
      is_featured: input.isFeatured ?? false,
      code: input.code ?? null,
      reference_code: input.referenceCode ?? null,
    })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapVendor(data));
});

app.patch("/vendors/:id", async (c) => {
  const admin = await requirePerm(c, "fornecedores.gerenciar");
  const patch = await c.req.json();
  const row: Record<string, unknown> = {};
  if ("name" in patch) row.name = patch.name;
  if ("cnpj" in patch) row.cnpj = patch.cnpj;
  if ("logoUrl" in patch) row.logo_url = patch.logoUrl;
  if ("description" in patch) row.description = patch.description;
  if ("active" in patch) row.active = patch.active;
  if ("isFeatured" in patch) row.is_featured = patch.isFeatured;
  if ("code" in patch) row.code = patch.code;
  if ("referenceCode" in patch) row.reference_code = patch.referenceCode;
  const { data, error } = await eco().from("vendors").update(row).eq("id", c.req.param("id")).eq("company_id", admin.company_id).select("*").single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapVendor(data));
});

// Logo de fornecedor (marca da loja): so quem gerencia fornecedores. O logo da loja (/settings/logo) continua so do administrador.
app.post("/vendors/logo", async (c) => {
  await requirePerm(c, "fornecedores.gerenciar");
  const form = await c.req.formData();
  const file = form.get("file") as File;
  if (!file) throw new ApiError(422, "FILE_REQUIRED");
  const path = `vendor-logo-${Date.now()}-${file.name}`;
  const { error } = await db().storage.from("ecommerce-site-assets").upload(path, file, { contentType: file.type, upsert: true });
  if (error) throw new ApiError(500, "STORAGE_ERROR", error.message);
  const { data } = db().storage.from("ecommerce-site-assets").getPublicUrl(path);
  return c.json({ url: data.publicUrl });
});

// ---------- Admin: roteirização ----------

app.post("/regions", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const input = await c.req.json();
  const { data, error } = await eco()
    .from("delivery_regions")
    .insert({
      company_id: admin.company_id,
      name: input.name,
      active: input.active ?? true,
      cutoff_time: input.cutoffTime,
      estimated_delivery_hours: input.estimatedDeliveryHours,
      neighborhoods: input.neighborhoods ?? [],
    })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapRegion(data));
});

app.patch("/regions/:id", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const patch = await c.req.json();
  const row: Record<string, unknown> = {};
  if ("name" in patch) row.name = patch.name;
  if ("active" in patch) row.active = patch.active;
  if ("cutoffTime" in patch) row.cutoff_time = patch.cutoffTime;
  if ("estimatedDeliveryHours" in patch) row.estimated_delivery_hours = patch.estimatedDeliveryHours;
  if ("neighborhoods" in patch) row.neighborhoods = patch.neighborhoods;
  const { data, error } = await eco().from("delivery_regions").update(row).eq("id", c.req.param("id")).eq("company_id", admin.company_id).select("*").single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapRegion(data));
});

// Exclui uma zona de entrega. Clientes ligados a ela ficam sem região (o banco zera o vínculo e a região é resolvida de novo
// pelo bairro). Zona que já tem pedido NÃO pode ser excluída (o pedido guarda a região): nesse caso, a saída é desativar.
app.delete("/regions/:id", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const id = c.req.param("id");
  const { data: region } = await eco().from("delivery_regions").select("id").eq("id", id).eq("company_id", admin.company_id).maybeSingle();
  if (!region) throw new ApiError(404, "NOT_FOUND");
  const { count } = await eco().from("orders").select("id", { count: "exact", head: true }).eq("region_id", id);
  if ((count ?? 0) > 0) throw new ApiError(422, "REGION_IN_USE", "Esta zona já tem pedidos. Desative em vez de excluir.");
  const { error } = await eco().from("delivery_regions").delete().eq("id", id).eq("company_id", admin.company_id);
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.body(null, 204);
});

// ---------- Admin: clientes ----------

app.get("/admin/customers", async (c) => {
  const admin = await requireAnyPerm(c, ["clientes.ver", "financeiro.ver"]);
  const filter = await adminCustomerFilter(admin);
  if (filter === "") return c.json([]);
  let customersQuery = eco().from("customers").select("*").eq("company_id", admin.company_id).order("created_at", { ascending: false });
  if (filter) customersQuery = customersQuery.or(filter);
  const { data: customers, error } = await customersQuery;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const results = await Promise.all(
    (customers ?? []).map(async (cust) => {
      const { data: addresses } = await eco().from("addresses").select("*").eq("customer_id", cust.id);
      return mapCustomer(cust, addresses ?? []);
    }),
  );
  return c.json(results);
});

app.post("/admin/customers", async (c) => {
  const admin = await requirePerm(c, "clientes.editar");
  const { name, email, documentType, document, businessName, tradeName, stateRegistration, phone, address, businessAddress, referenceCode, preferredPaymentMethod, assignedStaffId, salesRepId } =
    await c.req.json();
  const rep = salesRepId ? await salesRepForCustomer(admin.company_id as string, salesRepId) : null;
  const isValidDoc = documentType === "cpf" ? isValidCPF(document) : isValidCNPJ(document);
  if (!isValidDoc) throw new ApiError(422, "INVALID_DOCUMENT");
  if (!name || !email || !phone || !address?.street || !address?.neighborhood) throw new ApiError(422, "MISSING_FIELDS");
  {
    const pending = customerPendingFields(
      { document_type: documentType, document, business_name: businessName, name, phone, preferred_payment_method: preferredPaymentMethod },
      [{ ...address, zip_code: address.zipCode, is_default: true }],
    );
    if (pending.length) throw new ApiError(422, "CUSTOMER_INCOMPLETE", `Faltam: ${pending.join("; ")}.`, { fields: pending });
  }
  if (await documentInUse(admin.company_id, document)) throw new ApiError(422, "DOCUMENT_IN_USE");

  // O cliente não recebe senha do admin: a conta nasce com senha aleatória e ele define a dele em "Esqueci minha senha".
  const { data: created, error: createError } = await db().auth.admin.createUser({
    email,
    password: crypto.randomUUID() + crypto.randomUUID(),
    email_confirm: true,
    // Marca a conta como "sem senha própria": a loja mostra a tela de primeiro acesso (/auth/first-access).
    app_metadata: { first_access_pending: true },
  });
  if (createError || !created.user) throw new ApiError(422, "EMAIL_IN_USE", createError?.message);

  const { data: regions } = await eco().from("delivery_regions").select("*").eq("company_id", admin.company_id);
  const region = matchRegionByNeighborhood(regions ?? [], address.neighborhood);
  const { data: codeRow } = await eco().rpc("next_customer_code");

  const { data: customer, error: insertError } = await eco()
    .from("customers")
    .insert({
      company_id: admin.company_id,
      auth_user_id: created.user.id,
      name,
      email,
      document_type: documentType,
      document,
      business_name: businessName ?? null,
      trade_name: typeof tradeName === "string" && tradeName.trim() ? tradeName.trim().slice(0, 120) : null,
      state_registration: typeof stateRegistration === "string" && stateRegistration.trim() ? stateRegistration.trim().slice(0, 30) : null,
      phone,
      region_id: region?.id ?? null,
      code: codeRow,
      reference_code: referenceCode ?? null,
      preferred_payment_method: preferredPaymentMethod ?? null,
      // Vendedor da Área de vendas: o login dele (se tiver) fica como responsável, pra carteira e Atividades.
      sales_rep_id: rep?.id ?? null,
      assigned_staff_id: rep ? rep.admin_id ?? null : assignedStaffId ?? null,
      // Quem cadastrou: a pessoa que está usando a tela de Clientes agora (não o administrador do sistema em geral).
      created_via: "painel",
      created_by_name: admin.name ?? null,
      status: "active",
    })
    .select("*")
    .single();
  if (insertError) {
    await db().auth.admin.deleteUser(created.user.id);
    throw new ApiError(500, "DB_ERROR", insertError.message);
  }

  const addressRows = [
    { company_id: admin.company_id, customer_id: customer.id, ...toAddressRow(address), is_default: true, label: address.label ?? "Entrega" },
  ];
  if (businessAddress?.street) {
    addressRows.push({
      company_id: admin.company_id,
      customer_id: customer.id,
      ...toAddressRow(businessAddress),
      is_default: false,
      label: businessAddress.label ?? "Comercial",
    });
  }
  const { data: insertedAddresses } = await eco().from("addresses").insert(addressRows).select("*");
  return c.json(mapCustomer(customer, insertedAddresses ?? []), 201);
});

app.patch("/admin/customers/:id", async (c) => {
  const admin = await requirePerm(c, "clientes.editar");
  const patch = await c.req.json();
  const visible = await adminCustomerIds(admin);
  if (visible && !visible.has(c.req.param("id"))) throw new ApiError(404, "NOT_FOUND");
  const row: Record<string, unknown> = {};
  if ("name" in patch) row.name = patch.name;
  if ("phone" in patch) row.phone = patch.phone;
  if ("businessName" in patch) row.business_name = patch.businessName || null;
  if ("tradeName" in patch) row.trade_name = typeof patch.tradeName === "string" && patch.tradeName.trim() ? patch.tradeName.trim().slice(0, 120) : null;
  if ("stateRegistration" in patch) {
    row.state_registration = typeof patch.stateRegistration === "string" && patch.stateRegistration.trim() ? patch.stateRegistration.trim().slice(0, 30) : null;
  }
  // CPF/CNPJ e e-mail: conferidos (válido, sem repetir na empresa). O e-mail é o login do cliente na loja: muda nos dois.
  const { data: currentCustomer } = await eco().from("customers").select("*").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!currentCustomer) throw new ApiError(404, "NOT_FOUND");
  const onlyDigits = (v: unknown) => String(v ?? "").replace(/[^0-9]/g, "");
  if ("document" in patch && onlyDigits(patch.document) !== onlyDigits(currentCustomer.document)) {
    const type = (patch.documentType ?? currentCustomer.document_type) as string;
    const valid = type === "cpf" ? isValidCPF(patch.document) : isValidCNPJ(patch.document);
    if (!valid) throw new ApiError(422, "INVALID_DOCUMENT");
    if (await documentInUse(admin.company_id as string, patch.document)) throw new ApiError(422, "DOCUMENT_IN_USE");
    row.document = patch.document;
    row.document_type = type;
  }
  if ("email" in patch && typeof patch.email === "string" && patch.email.trim().toLowerCase() !== String(currentCustomer.email ?? "").toLowerCase()) {
    const email = patch.email.trim().toLowerCase();
    if (!/^[^@ ]+@[^@ ]+[.][^@ ]+$/.test(email)) throw new ApiError(422, "INVALID_EMAIL");
    if (currentCustomer.auth_user_id) {
      const { error: authError } = await db().auth.admin.updateUserById(currentCustomer.auth_user_id as string, { email, email_confirm: true });
      if (authError) throw new ApiError(422, "EMAIL_IN_USE", authError.message);
    }
    row.email = email;
  }
  if ("regionId" in patch) row.region_id = patch.regionId;
  if ("referenceCode" in patch) row.reference_code = patch.referenceCode;
  if ("preferredPaymentMethod" in patch) row.preferred_payment_method = patch.preferredPaymentMethod || null;
  if ("status" in patch) row.status = patch.status;
  if ("assignedStaffId" in patch) row.assigned_staff_id = patch.assignedStaffId || null;
  if ("salesRepId" in patch) {
    const rep = patch.salesRepId ? await salesRepForCustomer(admin.company_id as string, patch.salesRepId) : null;
    row.sales_rep_id = rep?.id ?? null;
    row.assigned_staff_id = rep?.admin_id ?? null;
  }
  // Salvar o cadastro (dados de identificação) exige o cadastro mínimo completo.
  if (["name", "document", "documentType", "businessName", "phone", "preferredPaymentMethod", "email"].some((k) => k in patch)) {
    const { data: addrs } = await eco().from("addresses").select("*").eq("customer_id", currentCustomer.id);
    const pending = customerPendingFields({ ...currentCustomer, ...row }, addrs ?? []);
    if (pending.length) throw new ApiError(422, "CUSTOMER_INCOMPLETE", `Faltam: ${pending.join("; ")}.`, { fields: pending });
  }
  const { data: customer, error } = await eco()
    .from("customers")
    .update(row)
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const { data: addresses } = await eco().from("addresses").select("*").eq("customer_id", customer.id);
  return c.json(mapCustomer(customer, addresses ?? []));
});

// ---------- Admin: pedidos e orçamentos ----------

app.get("/admin/orders", async (c) => {
  const admin = await requireAnyPerm(c, ["pedidos.ver", "financeiro.ver"]);
  const status = c.req.query("status");
  let query = eco()
    .from("orders")
    .select("*, order_items!inner(vendor_id)")
    .eq("company_id", admin.company_id)
    .order("created_at", { ascending: false });
  if (status) query = query.eq("status", status);
  if (admin.role === "vendorAdmin") query = query.eq("order_items.vendor_id", admin.vendor_id);
  const { data: orders } = await query;
  // Carteira: sem "Ver todos os clientes", só pedidos dos clientes da carteira (e os que a pessoa digitou).
  const visible = await adminCustomerIds(admin);
  const uniqueOrders = [...new Map((orders ?? []).map((o) => [o.id, o])).values()].filter(
    (o) => !visible || visible.has(o.customer_id as string) || o.seller_admin_id === admin.id,
  );
  const results = await Promise.all(
    uniqueOrders.map(async (o) => {
      const { data: items } = await eco().from("order_items").select("*").eq("order_id", o.id);
      const { data: history } = await eco().from("order_status_history").select("*").eq("order_id", o.id);
      return mapOrder({ ...o, order_status_history: history }, items ?? [], await fetchOrderAdjustments(o.id));
    }),
  );
  return c.json(results);
});

app.get("/admin/orders/:id", async (c) => {
  const admin = await requirePerm(c, "pedidos.ver");
  const { data: order } = await eco().from("orders").select("*").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!order) throw new ApiError(404, "NOT_FOUND");
  const visible = await adminCustomerIds(admin);
  if (visible && !visible.has(order.customer_id as string) && order.seller_admin_id !== admin.id) throw new ApiError(404, "NOT_FOUND");
  const { data: items } = await eco().from("order_items").select("*").eq("order_id", order.id);
  if (admin.role === "vendorAdmin" && !(items ?? []).some((i) => i.vendor_id === admin.vendor_id)) throw new ApiError(403, "FORBIDDEN");
  const { data: history } = await eco().from("order_status_history").select("*").eq("order_id", order.id);
  return c.json(mapOrder({ ...order, order_status_history: history }, items ?? [], await fetchOrderAdjustments(order.id)));
});

// Ajuste feito na separação (peso variável, falta de estoque): grava a
// quantidade realmente enviada por item. estimated_subtotal original nunca
// é sobrescrito — cliente e loja precisam poder comparar antes x depois.
const DISPATCHED_STATUSES = new Set(["INVOICED", "OUT_FOR_DELIVERY", "DELIVERED"]);

app.patch("/admin/orders/:id/items", async (c) => {
  const admin = await requirePerm(c, "pedidos.ajustar");
  const { items } = await c.req.json();
  const { data: order } = await eco().from("orders").select("*").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!order) throw new ApiError(404, "NOT_FOUND");

  if (DISPATCHED_STATUSES.has(order.status as string)) {
    const { data: settings } = await eco().from("store_settings").select("allow_adjustments_after_dispatch").eq("company_id", admin.company_id).maybeSingle();
    if (!settings?.allow_adjustments_after_dispatch) {
      throw new ApiError(422, "ORDER_ALREADY_DISPATCHED", "Pedido já saiu para entrega ou foi entregue — mercadoria já baixada do estoque e nota fiscal emitida.");
    }
  }

  const { data: orderItems } = await eco().from("order_items").select("*").eq("order_id", order.id);
  const auditRows: Record<string, unknown>[] = [];
  for (const adj of items as { productId: string; finalQuantity: number }[]) {
    const item = (orderItems ?? []).find((i) => i.product_id === adj.productId);
    if (!item) continue;
    if (admin.role === "vendorAdmin" && item.vendor_id !== admin.vendor_id) continue;
    const previousSubtotal = item.final_subtotal != null ? Number(item.final_subtotal) : Number(item.estimated_subtotal);
    // finalQuantity vem na unidade do produto (kg/un), inclusive em venda por embalagem (a tela mostra 40 kg, não 2 CX).
    const newSubtotal = Math.round(Number(item.unit_price) * adj.finalQuantity * 100) / 100;
    if (newSubtotal === previousSubtotal) continue;
    await eco().from("order_items").update({ final_subtotal: newSubtotal }).eq("id", item.id);
    auditRows.push({
      company_id: admin.company_id,
      order_id: order.id,
      order_item_id: item.id,
      product_id: item.product_id,
      product_name: item.name,
      previous_subtotal: previousSubtotal,
      new_subtotal: newSubtotal,
      admin_id: admin.id,
      admin_name: admin.name,
    });
  }
  if (auditRows.length) await eco().from("order_item_adjustments").insert(auditRows);

  const { data: updatedItems } = await eco().from("order_items").select("*").eq("order_id", order.id);
  const newSubtotal =
    Math.round(
      (updatedItems ?? []).reduce((sum, i) => sum + (i.final_subtotal != null ? Number(i.final_subtotal) : Number(i.estimated_subtotal)), 0) * 100,
    ) / 100;
  const newTotal = Math.round((Math.max(0, newSubtotal - Number(order.discount)) + Number(order.shipping)) * 100) / 100;
  const { data: updatedOrder, error } = await eco()
    .from("orders")
    .update({ subtotal: newSubtotal, total: newTotal })
    .eq("id", order.id)
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);

  const { data: history } = await eco().from("order_status_history").select("*").eq("order_id", order.id);
  return c.json(mapOrder({ ...updatedOrder, order_status_history: history }, updatedItems ?? [], await fetchOrderAdjustments(order.id)));
});

app.patch("/orders/:id/status", async (c) => {
  const admin = await requirePerm(c, "pedidos.status");
  const { status } = await c.req.json();
  // Cancelar é uma permissão própria (perfil ou liberação individual); o administrador da empresa sempre pode.
  if (status === "CANCELLED" && admin.role === "staff" && !staffPermissions(admin).has("pedidos.cancelar")) throw new ApiError(403, "FORBIDDEN", "Sem permissão para cancelar pedidos.");
  // Só um passo por vez no fluxo (Liberado -> Montado -> Faturado -> Em entrega -> Entregue). Bloqueado não avança por
  // aqui: sai quando cada motivo é resolvido (financeiro, pagamento, estoque). Cancelar pode até antes de entregue.
  const { data: current } = await eco().from("orders").select("status").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!current) throw new ApiError(404, "NOT_FOUND");
  if (status === "CANCELLED") {
    if (current.status === "DELIVERED" || current.status === "CANCELLED") throw new ApiError(422, "INVALID_TRANSITION", "Pedido já entregue ou cancelado.");
  } else {
    const next = current.status === "BLOCKED" ? undefined : ORDER_FLOW[ORDER_FLOW.indexOf(current.status as string) + 1];
    if (status !== next) {
      throw new ApiError(422, current.status === "BLOCKED" ? "ORDER_BLOCKED" : "INVALID_TRANSITION", current.status === "BLOCKED" ? "Pedido bloqueado: resolva o motivo antes." : "Passo inválido no fluxo do pedido.");
    }
  }
  const { data: order, error } = await eco()
    .from("orders")
    .update({ status })
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  await eco()
    .from("order_status_history")
    .insert({ company_id: admin.company_id, order_id: order.id, status, changed_at: new Date().toISOString() });
  const { data: items } = await eco().from("order_items").select("*").eq("order_id", order.id);
  const { data: history } = await eco().from("order_status_history").select("*").eq("order_id", order.id);
  return c.json(mapOrder({ ...order, order_status_history: history }, items ?? [], await fetchOrderAdjustments(order.id)));
});

// ---------- Força de vendas: Novo pedido digitado pelo vendedor ----------
// Fluxo (inspirado no maxPedido/ION Vendas): o vendedor escolhe um cliente da SUA carteira, confere a ficha (cadastro,
// plano de pagamento, endereço, histórico), monta o pedido e envia. Tudo que a tela mostra como regra é conferido de novo
// aqui: carteira, plano de pagamento, desconto máximo e pedido mínimo. Nada disso muda a loja nem a conversão de orçamento.

function clampPercent(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
}

// Faixa de preço do Novo pedido (proteção de markup): cada produto pode ter limite próprio de desconto e de acréscimo
// sobre o preço de tabela; sem limite próprio, vale o padrão da empresa (store_settings). Padrão 0/0 = preço travado.
function productPriceLimits(product: Row, settings: Row): { maxDiscountPercent: number; maxSurchargePercent: number } {
  const pick = (own: unknown, fallback: unknown) => (own != null ? clampPercent(own) : clampPercent(fallback ?? 0));
  return {
    maxDiscountPercent: pick(product.max_discount_percent, settings.sales_max_discount_percent),
    maxSurchargePercent: pick(product.max_surcharge_percent, settings.sales_max_surcharge_percent),
  };
}

// Produto para as telas do admin: inclui os limites próprios de preço. Fora do mapProduct de propósito, porque o
// catálogo público usa o mapProduct e o cliente não deve ver até onde o vendedor pode negociar.
function mapAdminProduct(p: Row, variants: Row[] = []) {
  return {
    ...mapProduct(p, variants),
    maxDiscountPercent: p.max_discount_percent != null ? Number(p.max_discount_percent) : undefined,
    maxSurchargePercent: p.max_surcharge_percent != null ? Number(p.max_surcharge_percent) : undefined,
  };
}

// Preço opcional (preço da força de vendas, preço próprio da unidade): vazio/zero = nulo.
function priceOrNull(v: unknown): number | null {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// Limites próprios do produto vindos do cadastro: vazio/nulo = usa o padrão da empresa.
function productLimitValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  return clampPercent(value);
}

// Carteira (quem vê quais clientes), pela Área de vendas: vendedor vê os clientes dele; supervisor, os dos vendedores
// dele; gerente, os dos supervisores dele. null = vê todos (administrador). Login sem cadastro na Área de vendas segue a
// regra antiga da Equipe (setor/supervisor/gerente), até ser vinculado.
// admins = logins da carteira (clientes antigos, vinculados direto ao login); reps = vendedores da Área de vendas.
type Portfolio = { admins: string[]; reps: string[] } | null;

async function salesHierarchyBelow(companyId: string, me: Row): Promise<Row[]> {
  // Devolve o próprio cadastro + todos abaixo dele.
  const { data: all } = await eco().from("sales_people").select("*").eq("company_id", companyId);
  const rows = all ?? [];
  const out: Row[] = [me];
  let level = [me.id as string];
  for (let depth = 0; depth < 2 && level.length; depth++) {
    const next = rows.filter((r) => level.includes(r.parent_id as string));
    out.push(...next);
    level = next.map((r) => r.id as string);
  }
  return out;
}

async function salesPortfolio(admin: Row): Promise<Portfolio> {
  if (admin.role === "vendorAdmin") return { admins: [], reps: [] };
  if (admin.role === "platformAdmin") return null;
  const { data: me } = await eco().from("sales_people").select("*").eq("company_id", admin.company_id).eq("admin_id", admin.id).maybeSingle();
  if (!me) {
    const legacy = await visibleAssigneeIds(admin);
    return legacy === null ? null : { admins: legacy, reps: [] };
  }
  const people = await salesHierarchyBelow(admin.company_id as string, me);
  return {
    admins: [...new Set([admin.id as string, ...people.map((p) => p.admin_id as string).filter(Boolean)])],
    reps: people.filter((p) => p.role === "vendedor").map((p) => p.id as string),
  };
}

function inPortfolio(customer: Row, portfolio: Portfolio): boolean {
  if (portfolio === null) return true;
  if (typeof customer.sales_rep_id === "string" && portfolio.reps.includes(customer.sales_rep_id)) return true;
  return [customer.assigned_staff_id, customer.assigned_admin_id].some((id) => typeof id === "string" && portfolio.admins.includes(id));
}

// Clientes que a pessoa vê no PAINEL: todos (administrador, ou permissão "Ver todos os clientes" — Financeiro,
// Atendimento) ou só a carteira da Área de vendas. null = todos; senão, o filtro .or() da carteira ("" = nenhum).
async function adminCustomerFilter(admin: Row): Promise<string | null> {
  if (admin.role !== "staff") return null;
  if (staffPermissions(admin).has("clientes.todos")) return null;
  const portfolio = await salesPortfolio(admin);
  if (portfolio === null) return null;
  return portfolioOrFilter(portfolio) ?? "";
}

// Ids dos clientes visíveis no painel (null = todos).
async function adminCustomerIds(admin: Row): Promise<Set<string> | null> {
  const filter = await adminCustomerFilter(admin);
  if (filter === null) return null;
  if (!filter) return new Set();
  const { data } = await eco().from("customers").select("id").eq("company_id", admin.company_id).or(filter);
  return new Set((data ?? []).map((r) => r.id as string));
}

// Filtro .or() do PostgREST para os clientes da carteira; null = carteira vazia.
function portfolioOrFilter(portfolio: { admins: string[]; reps: string[] }): string | null {
  const parts: string[] = [];
  if (portfolio.admins.length) {
    const list = portfolio.admins.join(",");
    parts.push(`assigned_staff_id.in.(${list})`, `assigned_admin_id.in.(${list})`);
  }
  if (portfolio.reps.length) parts.push(`sales_rep_id.in.(${portfolio.reps.join(",")})`);
  return parts.length ? parts.join(",") : null;
}

async function salesCustomersData(admin: Row) {
  const portfolio = await salesPortfolio(admin);
  const filter = portfolio === null ? null : portfolioOrFilter(portfolio);
  if (portfolio !== null && !filter) return [];
  let query = eco().from("customers").select("*").eq("company_id", admin.company_id).order("name");
  if (filter) query = query.or(filter);
  const { data: customers, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const ids = (customers ?? []).map((cust) => cust.id as string);
  const { data: addresses } = ids.length ? await eco().from("addresses").select("*").in("customer_id", ids) : { data: [] };
  const byCustomer = new Map<string, Row[]>();
  for (const a of addresses ?? []) {
    const list = byCustomer.get(a.customer_id as string) ?? [];
    list.push(a);
    byCustomer.set(a.customer_id as string, list);
  }
  // Marca quem está bloqueado (título vencido sem baixa) pra carteira mostrar antes de abrir a ficha.
  const { data: overdue } = ids.length
    ? await eco().from("receivables").select("customer_id").eq("company_id", admin.company_id).eq("paid", false).lt("due_date", todaySaoPaulo()).in("customer_id", ids)
    : { data: [] };
  const blocked = new Set((overdue ?? []).map((r) => r.customer_id as string));
  return (customers ?? []).map((cust) => ({
    ...mapCustomer(cust, byCustomer.get(cust.id as string) ?? []),
    financeBlocked: blocked.has(cust.id as string) || undefined,
  }));
}

app.get("/admin/sales/customers", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  return c.json(await salesCustomersData(admin));
});

// Histórico do cliente na ficha: últimos pedidos, só de cliente da carteira de quem pergunta.
app.get("/admin/sales/customers/:id/orders", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  const { data: customer } = await eco().from("customers").select("*").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!customer || !inPortfolio(customer, await salesPortfolio(admin))) throw new ApiError(404, "NOT_FOUND");
  const { data: orders } = await eco()
    .from("orders")
    .select("*")
    .eq("customer_id", customer.id)
    .order("created_at", { ascending: false })
    .limit(10);
  const results = await Promise.all(
    (orders ?? []).map(async (o) => {
      const { data: items } = await eco().from("order_items").select("*").eq("order_id", o.id);
      return mapOrder({ ...o, order_status_history: [] }, items ?? []);
    }),
  );
  return c.json(results);
});

// App do vendedor -> aba Pedidos: pedidos dos clientes da carteira (os digitados pelo vendedor e os que o cliente fez
// na loja) mais os que ele mesmo digitou, dos últimos 90 dias. Administrador/gerente veem os da empresa toda.
async function salesOrdersData(admin: Row, opts: { days: number; limit: number } = { days: 90, limit: 150 }) {
  const portfolio = await salesPortfolio(admin);
  const since = new Date(Date.now() - opts.days * 86_400_000).toISOString();
  let customerIds: string[] | null = null;
  if (portfolio !== null) {
    const filter = portfolioOrFilter(portfolio);
    if (!filter) {
      customerIds = [];
    } else {
      const { data: mine } = await eco().from("customers").select("id").eq("company_id", admin.company_id).or(filter);
      customerIds = (mine ?? []).map((r) => r.id as string);
    }
  }
  let query = eco()
    .from("orders")
    .select("*, customers(name, business_name, trade_name)")
    .eq("company_id", admin.company_id)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(opts.limit);
  if (customerIds !== null) {
    const parts = [`seller_admin_id.eq.${admin.id}`];
    if (customerIds.length) parts.push(`customer_id.in.(${customerIds.join(",")})`);
    query = query.or(parts.join(","));
  }
  const { data: orders, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const ids = (orders ?? []).map((o) => o.id as string);
  const { data: items } = ids.length ? await eco().from("order_items").select("*").in("order_id", ids) : { data: [] };
  const byOrder = new Map<string, Row[]>();
  for (const i of items ?? []) {
    const list = byOrder.get(i.order_id as string) ?? [];
    list.push(i);
    byOrder.set(i.order_id as string, list);
  }
  return (orders ?? []).map((o) => {
    const cust = (o.customers ?? {}) as Row;
    return {
      ...mapOrder({ ...o, order_status_history: [] }, byOrder.get(o.id as string) ?? []),
      customerName: customerDisplayName(cust) || undefined,
    };
  });
}

app.get("/admin/sales/orders", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  return c.json(await salesOrdersData(admin));
});

// Tabela de produtos do vendedor: só ativos, já com o preço de promoção automática (o mesmo que o pedido vai cobrar) e o
// preço de tabela separado, pra tela mostrar "de/por" e o estoque.
async function salesProductsData(admin: Row) {
  const [{ data, error }, autoPromotions, { data: settings }] = await Promise.all([
    eco().from("products").select("*").eq("company_id", admin.company_id).eq("status", "active").order("name"),
    getActiveAutoPromotions(admin.company_id),
    eco().from("store_settings").select("sales_max_discount_percent, sales_max_surcharge_percent").eq("company_id", admin.company_id).single(),
  ]);
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return (data ?? []).map((p) => {
    const promoPrice = bestPromoPrice(p, autoPromotions);
    return { ...mapProduct(p), listPrice: unitPriceOf(p), promoPrice: promoPrice ?? undefined, priceLimits: productPriceLimits(p, settings ?? {}) };
  });
}

app.get("/admin/sales/products", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  return c.json(await salesProductsData(admin));
});

// Padrão da empresa para a faixa de preço do Novo pedido (Configurações -> Força de vendas). Só o administrador: é
// margem da empresa, e fica fora do GET /settings público pra loja não mostrar até onde dá pra negociar.
app.get("/admin/sales/pricing", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const { data } = await eco()
    .from("store_settings")
    .select("sales_max_discount_percent, sales_max_surcharge_percent, allow_blocked_customer_orders")
    .eq("company_id", admin.company_id)
    .single();
  return c.json({
    maxDiscountPercent: Number(data?.sales_max_discount_percent ?? 0),
    maxSurchargePercent: Number(data?.sales_max_surcharge_percent ?? 0),
    allowBlockedCustomerOrders: !!data?.allow_blocked_customer_orders,
  });
});

app.patch("/admin/sales/pricing", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const patch = await c.req.json();
  const row: Row = { updated_at: new Date().toISOString() };
  if ("maxDiscountPercent" in patch) row.sales_max_discount_percent = clampPercent(patch.maxDiscountPercent);
  if ("maxSurchargePercent" in patch) row.sales_max_surcharge_percent = clampPercent(patch.maxSurchargePercent);
  if ("allowBlockedCustomerOrders" in patch) row.allow_blocked_customer_orders = !!patch.allowBlockedCustomerOrders;
  const { data, error } = await eco()
    .from("store_settings")
    .update(row)
    .eq("company_id", admin.company_id)
    .select("sales_max_discount_percent, sales_max_surcharge_percent, allow_blocked_customer_orders")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json({
    maxDiscountPercent: Number(data.sales_max_discount_percent ?? 0),
    maxSurchargePercent: Number(data.sales_max_surcharge_percent ?? 0),
    allowBlockedCustomerOrders: !!data.allow_blocked_customer_orders,
  });
});

// Pedido já gravado com este clientRequestId (o app do vendedor manda um por pedido): reenviar a fila depois de uma
// queda de sinal devolve o mesmo pedido em vez de criar outro.
async function orderByClientRequestId(companyId: string, clientRequestId: unknown) {
  if (typeof clientRequestId !== "string" || !/^[0-9a-f-]{36}$/i.test(clientRequestId)) return null;
  const { data } = await eco().from("orders").select("*").eq("company_id", companyId).eq("client_request_id", clientRequestId).maybeSingle();
  if (!data) return null;
  const [{ data: items }, { data: history }] = await Promise.all([
    eco().from("order_items").select("*").eq("order_id", data.id),
    eco().from("order_status_history").select("*").eq("order_id", data.id),
  ]);
  return mapOrder({ ...data, order_status_history: history }, items ?? [], []);
}

// Bloqueio comercial: estes problemas de preço não recusam o pedido; ele vai pra autorização do supervisor/gerente.
const COMMERCIAL_ISSUES = new Set(["PRICE_CHANGED", "PRICE_BELOW_MIN", "PRICE_ABOVE_MAX"]);

function mapAuthorization(a: Row, names: Map<string, Row> = new Map()) {
  const input = (a.input ?? {}) as Record<string, unknown>;
  const lines = (Array.isArray(input.items) ? input.items : []) as Record<string, unknown>[];
  return {
    kind: "authorization" as const,
    id: a.id,
    status: a.status,
    customerId: a.customer_id,
    customerName: a.customer_name ?? undefined,
    sellerAdminId: a.seller_admin_id,
    sellerName: a.seller_name ?? undefined,
    total: Number(a.total ?? 0),
    issues: a.issues ?? [],
    note: a.note ?? undefined,
    decidedBy: a.decided_by ?? undefined,
    decidedAt: a.decided_at ?? undefined,
    orderId: a.order_id ?? undefined,
    createdAt: a.created_at,
    paymentMethod: input.paymentMethod,
    installments: input.installments ?? undefined,
    orderNote: input.note ?? undefined,
    items: lines.map((l) => {
      const p = names.get(l.productId as string);
      return {
        productId: l.productId,
        sku: p?.sku ?? undefined,
        name: p?.name ?? "Produto",
        quantity: Number(l.quantity),
        unitPrice: l.unitPrice != null ? Number(l.unitPrice) : undefined,
        discountPercent: l.discountPercent != null ? Number(l.discountPercent) : undefined,
      };
    }),
  };
}

async function authorizationByClientRequestId(companyId: string, clientRequestId: unknown) {
  if (typeof clientRequestId !== "string" || !/^[0-9a-f-]{36}$/i.test(clientRequestId)) return null;
  const { data } = await eco().from("order_authorizations").select("*").eq("company_id", companyId).eq("client_request_id", clientRequestId).maybeSingle();
  return data ? mapAuthorization(data) : null;
}

async function adminRowById(id: string) {
  const { data } = await eco().from("admin_users").select("*").eq("id", id).maybeSingle();
  if (!data) return null;
  if (data.role === "staff" && data.profile_id) {
    const { data: profile, error } = await eco().from("access_profiles").select("*").eq("id", data.profile_id).maybeSingle();
    data.profile_permissions = error ? [] : profilePermissionList(profile);
  }
  return data;
}

app.post("/admin/orders", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  const input = await c.req.json();
  const result = await createSalesOrder(admin, input, {});
  return "authorization" in result ? c.json({ authorization: result.authorization }, 202) : c.json(result.order);
});

// Grava o pedido do vendedor. Com preço fora da faixa ou divergente (bloqueio comercial) e sem autorização, NÃO grava o
// pedido: cria a autorização pendente. `authorizedBy` = quem autorizou o preço (aprovação na tela Autorizações).
async function createSalesOrder(
  admin: Row,
  input: Record<string, any>,
  opts: { authorizedBy?: string },
): Promise<{ order: unknown } | { authorization: ReturnType<typeof mapAuthorization> }> {
  const companyId = admin.company_id as string;
  const already = await orderByClientRequestId(companyId, input.clientRequestId);
  if (already) return { order: already };
  if (!opts.authorizedBy) {
    const pending = await authorizationByClientRequestId(companyId, input.clientRequestId);
    if (pending) return { authorization: pending };
  }

  const { data: customer } = await eco().from("customers").select("*").eq("id", input.customerId).eq("company_id", companyId).maybeSingle();
  if (!customer || !inPortfolio(customer, await salesPortfolio(admin))) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "Cliente fora da sua carteira.");
  if (customer.status !== "active") throw new ApiError(422, "CUSTOMER_INACTIVE", "Cliente inativo.");
  {
    // Cadastro mínimo: sem ele, o pedido não entra (o app já avisa ao abrir a ficha).
    const { data: addrs } = await eco().from("addresses").select("*").eq("customer_id", customer.id);
    const pending = customerPendingFields(customer, addrs ?? []);
    if (pending.length) throw new ApiError(422, "CUSTOMER_INCOMPLETE", `Cadastro incompleto: ${pending.join("; ")}.`, { fields: pending });
  }

  // Cliente bloqueado (título vencido sem baixa): conforme Configurações -> Força de vendas, recusa o pedido ou aceita
  // e deixa retido aguardando liberação do financeiro.
  const finance = await customerFinanceSummary(companyId, customer.id as string);
  if (finance.blocked && !finance.allowBlockedCustomerOrders) {
    throw new ApiError(422, "CUSTOMER_BLOCKED", "Cliente bloqueado por título vencido. Contate o financeiro.");
  }

  const { data: address } = await eco().from("addresses").select("*").eq("id", input.addressId).eq("customer_id", customer.id).maybeSingle();
  if (!address) throw new ApiError(422, "ADDRESS_NOT_FOUND", "Escolha um endereço de entrega do cliente.");

  // Plano de pagamento: vem do cadastro do cliente. Trocar exige a permissão pedidos.alterar_plano. Sem plano no
  // cadastro, o vendedor escolhe entre as formas ligadas na loja.
  const { data: settings } = await eco().from("store_settings").select("*").eq("company_id", companyId).single();
  const enabled = (settings.enabled_payment_methods as string[] | null) ?? ["pix", "debit", "credit", "cash"];
  const paymentMethod = String(input.paymentMethod ?? "");
  if (!enabled.includes(paymentMethod)) throw new ApiError(422, "PAYMENT_METHOD_DISABLED", "Forma de pagamento não está ligada na loja.");
  const customerPlan = customer.preferred_payment_method as string | null;
  if (customerPlan && customerPlan !== paymentMethod && admin.role === "staff" && !staffPermissions(admin).has("pedidos.alterar_plano")) {
    throw new ApiError(403, "PLAN_CHANGE_FORBIDDEN", "Você não pode trocar o plano de pagamento do cliente.");
  }
  let installments: number | null = null;
  if (paymentMethod === "credit") {
    installments = Math.max(1, Math.floor(Number(input.installments ?? 1)));
    if (installments > Number(settings.max_installments ?? 1)) throw new ApiError(422, "TOO_MANY_INSTALLMENTS", "Parcelas acima do máximo da loja.");
  }

  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (rawItems.length === 0) throw new ApiError(422, "EMPTY_ORDER", "Inclua pelo menos um item.");
  const productIds = rawItems.map((i: { productId: string }) => i.productId);
  const [{ data: products }, autoPromotions] = await Promise.all([
    eco().from("products").select("*").eq("company_id", companyId).eq("status", "active").in("id", productIds),
    getActiveAutoPromotions(companyId),
  ]);
  const productById = new Map((products ?? []).map((p) => [p.id, p]));

  // Status de retorno: confere TODOS os itens e devolve as divergências juntas (produto, código, descrição, preço da
  // empresa x preço do pedido), pra o vendedor corrigir tudo de uma vez — em vez de parar no primeiro erro.
  type Issue = {
    productId: string;
    sku?: string;
    name: string;
    code: string;
    sentPrice?: number;
    companyPrice?: number;
    minPrice?: number;
    maxPrice?: number;
    message: string;
  };
  const issues: Issue[] = [];
  const missingIds = productIds.filter((id: string) => !productById.has(id));
  const { data: missingRows } = missingIds.length ? await eco().from("products").select("id, sku, name").in("id", missingIds) : { data: [] };
  const missingById = new Map((missingRows ?? []).map((p) => [p.id, p]));
  const r2 = (n: number) => Math.round(n * 100) / 100;

  const items = rawItems.flatMap((i: { productId: string; quantity: number; discountPercent?: number; unitPrice?: number; listPriceSeen?: number }) => {
    const product = productById.get(i.productId);
    if (!product) {
      const old = missingById.get(i.productId);
      issues.push({
        productId: i.productId,
        sku: old?.sku as string | undefined,
        name: (old?.name as string) ?? "Produto",
        code: "PRODUCT_NOT_FOUND",
        message: "Produto inativo ou fora de linha. Tire do pedido.",
      });
      return [];
    }
    const quantity = Number(i.quantity);
    if (!(quantity > 0)) {
      issues.push({ productId: product.id, sku: product.sku, name: product.name, code: "INVALID_QUANTITY", message: "Quantidade inválida." });
      return [];
    }
    // Espelho do pedido: preço de tabela (já com promoção automática) congelado em list_price; unit_price é o preço
    // líquido que o cliente paga, então todo o resto do sistema (totais, separação, ajuste de peso) segue igual.
    const base = buildOrderItem(product, quantity, autoPromotions);
    const listPrice = Number(base.unit_price);
    // Faixa permitida (proteção de markup): do desconto máximo ao acréscimo máximo do produto (ou padrão da empresa).
    const limits = productPriceLimits(product, settings);
    const minPrice = r2(listPrice * (1 - limits.maxDiscountPercent / 100));
    const maxPrice = r2(listPrice * (1 + limits.maxSurchargePercent / 100));
    let unitPrice: number;
    if (i.unitPrice != null) {
      unitPrice = r2(Number(i.unitPrice));
    } else {
      // Só o %: positivo = desconto, negativo = acréscimo.
      const pct = Math.max(-100, Math.min(100, Number(i.discountPercent ?? 0) || 0));
      unitPrice = r2(listPrice * (1 - pct / 100));
    }
    const issueBase = { productId: product.id as string, sku: product.sku as string, name: product.name as string, sentPrice: unitPrice, companyPrice: listPrice, minPrice, maxPrice };
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      issues.push({ ...issueBase, code: "INVALID_PRICE", message: "Preço inválido." });
      return [];
    }
    // Preço de tabela mudou na empresa desde que o vendedor sincronizou (pedido feito sem sinal): volta pra ele rever.
    // Bloqueio comercial (só quando ainda não foi autorizado): o item segue no cálculo, e o pedido vai pra autorização.
    if (!opts.authorizedBy) {
      if (i.listPriceSeen != null && Math.abs(r2(Number(i.listPriceSeen)) - listPrice) >= 0.01) {
        issues.push({ ...issueBase, code: "PRICE_CHANGED", message: `Preço divergente: na empresa está ${listPrice.toFixed(2).replace(".", ",")}, no pedido ${unitPrice.toFixed(2).replace(".", ",")}.` });
      } else if (unitPrice < minPrice) {
        issues.push({ ...issueBase, code: "PRICE_BELOW_MIN", message: `Desconto acima do máximo (${limits.maxDiscountPercent}%). Preço mínimo ${minPrice.toFixed(2).replace(".", ",")}.` });
      } else if (unitPrice > maxPrice) {
        issues.push({ ...issueBase, code: "PRICE_ABOVE_MAX", message: `Acréscimo acima do máximo (${limits.maxSurchargePercent}%). Preço máximo ${maxPrice.toFixed(2).replace(".", ",")}.` });
      }
    }
    const discountPercent = listPrice > 0 ? Math.round((1 - unitPrice / listPrice) * 10000) / 100 : 0;
    const estimatedSubtotal = product.is_variable_weight
      ? unitPrice * Number(product.avg_weight ?? 1) * quantity
      : unitPrice * quantity * packSizeOf(product);
    return [
      {
        ...base,
        unit_price: unitPrice,
        estimated_subtotal: r2(estimatedSubtotal),
        list_price: listPrice,
        discount_percent: discountPercent,
      },
    ];
  });
  // Problema que só o vendedor resolve (produto inativo, quantidade/preço inválido): recusa e volta no status de retorno.
  if (issues.some((i) => !COMMERCIAL_ISSUES.has(i.code))) {
    // Código do 1º problema (compatível com quem só lê o código) + a lista completa em details.
    throw new ApiError(422, issues.length === 1 ? issues[0].code : "ORDER_ITEMS_REJECTED", "Pedido não sincronizado: revise os itens.", { issues });
  }
  const subtotal = Math.round(items.reduce((sum: number, i: { estimated_subtotal: number }) => sum + i.estimated_subtotal, 0) * 100) / 100;
  const { discount, shipping, total } = await calculateOrderTotals(companyId, customer.document_type as string, subtotal, null, []);

  // Bloqueio comercial: o pedido não entra; fica aguardando a autorização do supervisor/gerente/diretor.
  if (issues.length) {
    const clientRequestId = typeof input.clientRequestId === "string" && /^[0-9a-f-]{36}$/i.test(input.clientRequestId) ? input.clientRequestId : null;
    const { draftId: _draft, ...stored } = input;
    const { data: row, error } = await eco()
      .from("order_authorizations")
      .insert({
        company_id: companyId,
        seller_admin_id: admin.id,
        seller_name: admin.name,
        customer_id: customer.id,
        customer_name: customerDisplayName(customer),
        input: stored,
        issues,
        total,
        client_request_id: clientRequestId,
      })
      .select("*")
      .single();
    if (error) {
      const existing = await authorizationByClientRequestId(companyId, clientRequestId);
      if (existing) return { authorization: existing };
      throw new ApiError(500, "DB_ERROR", error.message);
    }
    if (typeof input.draftId === "string" && input.draftId) {
      await eco().from("order_drafts").delete().eq("id", input.draftId).eq("admin_id", admin.id as string);
    }
    return { authorization: mapAuthorization(row) };
  }

  const order = await insertOrder({
    companyId,
    customerId: customer.id as string,
    items,
    shippingAddress: mapAddress(address),
    regionId: customer.region_id as string | null,
    paymentMethod,
    installments,
    subtotal,
    discount,
    shipping,
    total,
    couponCode: null,
    extra: {
      origin: "painel",
      seller_admin_id: admin.id,
      seller_name: admin.name,
      financial_hold: finance.blocked,
      financial_status: finance.blocked ? "pending" : null,
      pre_number: typeof input.preNumber === "string" && input.preNumber.trim() ? input.preNumber.trim().slice(0, 20) : null,
      ...(await salesChainColumns(companyId, customer.sales_rep_id as string | null)),
      ...(opts.authorizedBy ? { commercial_authorized_by: opts.authorizedBy, commercial_authorized_at: new Date().toISOString() } : {}),
      note: typeof input.note === "string" && input.note.trim() ? input.note.trim().slice(0, 500) : null,
      ...(typeof input.clientRequestId === "string" && /^[0-9a-f-]{36}$/i.test(input.clientRequestId)
        ? { client_request_id: input.clientRequestId }
        : {}),
    },
  }).catch(async (err) => {
    // Duas tentativas ao mesmo tempo com o mesmo clientRequestId: a segunda bate no índice único; devolve a primeira.
    const existing = await orderByClientRequestId(companyId, input.clientRequestId);
    if (existing) return { __existing: existing } as unknown as Record<string, unknown>;
    throw err;
  });
  if ((order as { __existing?: unknown }).__existing) return { order: (order as { __existing: unknown }).__existing };

  // Rascunho que virou pedido sai da lista.
  if (typeof input.draftId === "string" && input.draftId) {
    await eco().from("order_drafts").delete().eq("id", input.draftId).eq("admin_id", admin.id as string);
  }

  const { data: fullItems } = await eco().from("order_items").select("*").eq("order_id", order.id);
  const { data: history } = await eco().from("order_status_history").select("*").eq("order_id", order.id);
  return { order: mapOrder({ ...order, order_status_history: history }, fullItems ?? [], []) };
}

// ---------- Autorização comercial (preço) ----------
// Tela Pedidos -> Autorizações: pedidos do app com preço fora da faixa ou divergente. Autorizar = vira pedido (com os
// preços do vendedor). Não autorizar = volta ao vendedor como rascunho, com a observação, pra ele editar e reenviar.

async function productNames(companyId: string, rows: Row[]) {
  const ids = [...new Set(rows.flatMap((a) => (((a.input as Row | null)?.items ?? []) as Row[]).map((l) => l.productId as string)))];
  if (!ids.length) return new Map<string, Row>();
  const { data } = await eco().from("products").select("id, sku, name").eq("company_id", companyId).in("id", ids);
  return new Map((data ?? []).map((p) => [p.id as string, p]));
}

// Quem autoriza o quê: supervisor, os pedidos dos vendedores dele; gerente, os dos supervisores dele; administrador, todos.
async function authorizationScope(admin: Row): Promise<string[] | null> {
  const portfolio = await salesPortfolio(admin);
  return portfolio === null ? null : portfolio.admins;
}

app.get("/admin/order-authorizations", async (c) => {
  const admin = await requirePerm(c, "pedidos.autorizar");
  const status = c.req.query("status") ?? "pending";
  let query = eco().from("order_authorizations").select("*").eq("company_id", admin.company_id).order("created_at", { ascending: false }).limit(300);
  if (status !== "all") query = query.eq("status", status);
  const scope = await authorizationScope(admin);
  if (scope !== null) query = query.in("seller_admin_id", scope.length ? scope : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const names = await productNames(admin.company_id as string, data ?? []);
  return c.json((data ?? []).map((a) => mapAuthorization(a, names)));
});

async function pendingAuthorization(admin: Row, id: string) {
  const { data } = await eco().from("order_authorizations").select("*").eq("id", id).eq("company_id", admin.company_id).maybeSingle();
  if (!data) throw new ApiError(404, "NOT_FOUND");
  const scope = await authorizationScope(admin);
  if (scope !== null && !scope.includes(data.seller_admin_id as string)) throw new ApiError(404, "NOT_FOUND");
  if (data.status !== "pending") throw new ApiError(409, "ALREADY_DECIDED", "Esta autorização já foi decidida.");
  return data;
}

app.post("/admin/order-authorizations/:id/approve", async (c) => {
  const admin = await requirePerm(c, "pedidos.autorizar");
  const body = await c.req.json().catch(() => ({}));
  const auth = await pendingAuthorization(admin, c.req.param("id"));
  const seller = await adminRowById(auth.seller_admin_id as string);
  if (!seller) throw new ApiError(422, "SELLER_NOT_FOUND", "Vendedor do pedido não existe mais.");
  const result = await createSalesOrder(seller, { ...(auth.input as Row), clientRequestId: auth.client_request_id ?? undefined }, { authorizedBy: admin.name as string });
  if (!("order" in result)) throw new ApiError(500, "APPROVE_FAILED");
  const order = result.order as { id: string };
  const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;
  const { data: row } = await eco()
    .from("order_authorizations")
    .update({ status: "approved", decided_by: admin.name, decided_at: new Date().toISOString(), order_id: order.id, note })
    .eq("id", auth.id)
    .select("*")
    .single();
  return c.json({ authorization: mapAuthorization(row ?? auth), order: result.order });
});

app.post("/admin/order-authorizations/:id/reject", async (c) => {
  const admin = await requirePerm(c, "pedidos.autorizar");
  const body = await c.req.json().catch(() => ({}));
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
  if (!note) throw new ApiError(422, "NOTE_REQUIRED", "Escreva a observação para o vendedor.");
  const auth = await pendingAuthorization(admin, c.req.param("id"));
  const { data: row, error } = await eco()
    .from("order_authorizations")
    .update({ status: "rejected", decided_by: admin.name, decided_at: new Date().toISOString(), note })
    .eq("id", auth.id)
    .eq("status", "pending")
    .select("*")
    .maybeSingle();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  if (!row) throw new ApiError(409, "ALREADY_DECIDED");
  // Volta pro vendedor como rascunho (mesmo id da autorização), com os itens marcados e a observação.
  const input = auth.input as Row;
  await eco().from("order_drafts").upsert({
    id: auth.id,
    company_id: auth.company_id,
    admin_id: auth.seller_admin_id,
    customer_id: auth.customer_id,
    data: {
      addressId: input.addressId,
      paymentMethod: input.paymentMethod,
      installments: input.installments,
      note: input.note,
      items: ((input.items ?? []) as Row[]).map(({ listPriceSeen: _seen, ...l }) => l),
      returnIssues: auth.issues ?? [],
      returnMessage: `Não autorizado por ${admin.name}: ${note}`,
    },
    updated_at: new Date().toISOString(),
  });
  return c.json({ authorization: mapAuthorization(row) });
});

// App do vendedor: as autorizações dele (aguardando, autorizadas e não autorizadas dos últimos 60 dias).
async function sellerAuthorizations(admin: Row) {
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const { data } = await eco()
    .from("order_authorizations")
    .select("*")
    .eq("company_id", admin.company_id)
    .eq("seller_admin_id", admin.id)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(200);
  const names = await productNames(admin.company_id as string, data ?? []);
  return (data ?? []).map((a) => mapAuthorization(a, names));
}

app.get("/admin/sales/authorizations", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  return c.json(await sellerAuthorizations(admin));
});

// ---------- Contas a receber (títulos do cliente) ----------
// Títulos lançados no Full Commerce pelo financeiro (nº, emissão, vencimento, valor) com baixa (pago, valor pago, data).
// Cliente BLOQUEADO = título sem baixa vencido antes de hoje (fuso de São Paulo). Mesma regra em
// packages/api-client/src/receivables.ts.

function todaySaoPaulo(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function mapReceivable(r: Row) {
  const cust = (r.customers ?? null) as Row | null;
  return {
    id: r.id,
    customerId: r.customer_id,
    customerName: cust ? customerDisplayName(cust) : undefined,
    orderId: r.order_id ?? undefined,
    documentNumber: r.document_number,
    issueDate: r.issue_date,
    dueDate: r.due_date,
    amount: Number(r.amount),
    paid: !!r.paid,
    paidAmount: r.paid_amount != null ? Number(r.paid_amount) : undefined,
    paidAt: r.paid_at ?? undefined,
    paymentMethod: r.payment_method ?? undefined,
    note: r.note ?? undefined,
    createdByName: r.created_by_name ?? undefined,
    paidByName: r.paid_by_name ?? undefined,
    createdAt: r.created_at,
  };
}

function summarizeReceivables(list: { paid: boolean; dueDate: string; amount: number }[]) {
  const today = todaySaoPaulo();
  let openTotal = 0, openCount = 0, overdueTotal = 0, overdueCount = 0, maxDaysOverdue = 0;
  for (const r of list) {
    if (r.paid) continue;
    openTotal += r.amount;
    openCount++;
    if (r.dueDate < today) {
      overdueTotal += r.amount;
      overdueCount++;
      const days = Math.round((Date.parse(today) - Date.parse(r.dueDate)) / 86_400_000);
      maxDaysOverdue = Math.max(maxDaysOverdue, days);
    }
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { openTotal: r2(openTotal), openCount, overdueTotal: r2(overdueTotal), overdueCount, maxDaysOverdue, blocked: overdueCount > 0 };
}

async function customerFinanceSummary(companyId: string, customerId: string) {
  const [{ data: rows }, { data: settings }] = await Promise.all([
    eco().from("receivables").select("paid, due_date, amount").eq("company_id", companyId).eq("customer_id", customerId).eq("paid", false),
    eco().from("store_settings").select("allow_blocked_customer_orders").eq("company_id", companyId).single(),
  ]);
  const summary = summarizeReceivables((rows ?? []).map((r) => ({ paid: false, dueDate: r.due_date as string, amount: Number(r.amount) })));
  return { ...summary, allowBlockedCustomerOrders: !!settings?.allow_blocked_customer_orders };
}

function validDate(v: unknown): string | null {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;
}

app.get("/admin/receivables", async (c) => {
  const admin = await requirePerm(c, "financeiro.ver");
  const customerId = c.req.query("customerId");
  const status = c.req.query("status") ?? "open";
  let query = eco()
    .from("receivables")
    .select("*, customers(name, business_name, trade_name)")
    .eq("company_id", admin.company_id)
    .order("due_date", { ascending: true })
    .limit(1000);
  if (customerId) query = query.eq("customer_id", customerId);
  if (status === "open") query = query.eq("paid", false);
  if (status === "overdue") query = query.eq("paid", false).lt("due_date", todaySaoPaulo());
  if (status === "paid") query = query.eq("paid", true);
  const { data, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const visible = await adminCustomerIds(admin);
  return c.json((data ?? []).filter((r) => !visible || visible.has(r.customer_id as string)).map(mapReceivable));
});

app.post("/admin/receivables", async (c) => {
  const admin = await requirePerm(c, "financeiro.titulos");
  const input = await c.req.json();
  const { data: customer } = await eco().from("customers").select("id").eq("id", input.customerId).eq("company_id", admin.company_id).maybeSingle();
  if (!customer) throw new ApiError(422, "CUSTOMER_NOT_FOUND", "Cliente não encontrado.");
  const dueDate = validDate(input.dueDate);
  const amount = Math.round(Number(input.amount) * 100) / 100;
  const documentNumber = typeof input.documentNumber === "string" ? input.documentNumber.trim().slice(0, 40) : "";
  if (!documentNumber) throw new ApiError(422, "DOCUMENT_REQUIRED", "Informe o nº do título.");
  if (!dueDate) throw new ApiError(422, "INVALID_DUE_DATE", "Vencimento inválido.");
  if (!(amount > 0)) throw new ApiError(422, "INVALID_AMOUNT", "Valor inválido.");
  const { data, error } = await eco()
    .from("receivables")
    .insert({
      company_id: admin.company_id,
      customer_id: customer.id,
      order_id: typeof input.orderId === "string" && input.orderId ? input.orderId : null,
      document_number: documentNumber,
      issue_date: validDate(input.issueDate) ?? todaySaoPaulo(),
      due_date: dueDate,
      amount,
      note: typeof input.note === "string" && input.note.trim() ? input.note.trim().slice(0, 300) : null,
      created_by_name: admin.name,
    })
    .select("*, customers(name, business_name, trade_name)")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapReceivable(data));
});

async function receivableOf(admin: Row, id: string) {
  const { data } = await eco().from("receivables").select("*").eq("id", id).eq("company_id", admin.company_id).maybeSingle();
  if (!data) throw new ApiError(404, "NOT_FOUND");
  return data;
}

app.patch("/admin/receivables/:id", async (c) => {
  const admin = await requirePerm(c, "financeiro.titulos");
  const current = await receivableOf(admin, c.req.param("id"));
  if (current.paid) throw new ApiError(422, "ALREADY_PAID", "Título já tem baixa. Estorne antes de editar.");
  const patch = await c.req.json();
  const row: Row = { updated_at: new Date().toISOString() };
  if ("documentNumber" in patch) {
    const doc = String(patch.documentNumber ?? "").trim().slice(0, 40);
    if (!doc) throw new ApiError(422, "DOCUMENT_REQUIRED", "Informe o nº do título.");
    row.document_number = doc;
  }
  if ("dueDate" in patch) {
    const d = validDate(patch.dueDate);
    if (!d) throw new ApiError(422, "INVALID_DUE_DATE", "Vencimento inválido.");
    row.due_date = d;
  }
  if ("issueDate" in patch) row.issue_date = validDate(patch.issueDate) ?? current.issue_date;
  if ("amount" in patch) {
    const amount = Math.round(Number(patch.amount) * 100) / 100;
    if (!(amount > 0)) throw new ApiError(422, "INVALID_AMOUNT", "Valor inválido.");
    row.amount = amount;
  }
  if ("note" in patch) row.note = typeof patch.note === "string" && patch.note.trim() ? patch.note.trim().slice(0, 300) : null;
  const { data, error } = await eco().from("receivables").update(row).eq("id", current.id).select("*, customers(name, business_name, trade_name)").single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapReceivable(data));
});

// Baixa: pago, valor pago e data do pagamento.
app.post("/admin/receivables/:id/pay", async (c) => {
  const admin = await requirePerm(c, "financeiro.titulos");
  const current = await receivableOf(admin, c.req.param("id"));
  if (current.paid) throw new ApiError(422, "ALREADY_PAID", "Título já tem baixa.");
  const input = await c.req.json();
  const paidAmount = Math.round(Number(input.paidAmount ?? current.amount) * 100) / 100;
  const paidAt = validDate(input.paidAt) ?? todaySaoPaulo();
  if (!(paidAmount > 0)) throw new ApiError(422, "INVALID_AMOUNT", "Valor pago inválido.");
  const { data, error } = await eco()
    .from("receivables")
    .update({
      paid: true,
      paid_amount: paidAmount,
      paid_at: paidAt,
      payment_method: typeof input.paymentMethod === "string" && input.paymentMethod.trim() ? input.paymentMethod.trim().slice(0, 30) : null,
      paid_by_name: admin.name,
      updated_at: new Date().toISOString(),
    })
    .eq("id", current.id)
    .select("*, customers(name, business_name, trade_name)")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapReceivable(data));
});

// Estorno da baixa (pagamento lançado errado): o título volta a ficar em aberto.
app.post("/admin/receivables/:id/unpay", async (c) => {
  const admin = await requirePerm(c, "financeiro.titulos");
  const current = await receivableOf(admin, c.req.param("id"));
  const { data, error } = await eco()
    .from("receivables")
    .update({ paid: false, paid_amount: null, paid_at: null, payment_method: null, paid_by_name: null, updated_at: new Date().toISOString() })
    .eq("id", current.id)
    .select("*, customers(name, business_name, trade_name)")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapReceivable(data));
});

app.delete("/admin/receivables/:id", async (c) => {
  const admin = await requirePerm(c, "financeiro.titulos");
  const current = await receivableOf(admin, c.req.param("id"));
  if (current.paid) throw new ApiError(422, "ALREADY_PAID", "Título com baixa não pode ser excluído. Estorne antes.");
  await eco().from("receivables").delete().eq("id", current.id);
  return c.json({ ok: true });
});

// Aba Financeiro da ficha do cliente (Novo pedido / app do vendedor): só cliente da carteira de quem pergunta.
app.get("/admin/sales/customers/:id/finance", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  const { data: customer } = await eco().from("customers").select("*").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!customer || !inPortfolio(customer, await salesPortfolio(admin))) throw new ApiError(404, "NOT_FOUND");
  const [{ data: rows }, { data: settings }] = await Promise.all([
    eco()
      .from("receivables")
      .select("*")
      .eq("company_id", admin.company_id)
      .eq("customer_id", customer.id)
      .order("due_date", { ascending: false })
      .limit(60),
    eco().from("store_settings").select("allow_blocked_customer_orders").eq("company_id", admin.company_id).single(),
  ]);
  const receivables = (rows ?? []).map(mapReceivable);
  // Resumo sobre TODOS os títulos sem baixa (a lista acima mostra os 60 mais recentes).
  const summary = (await customerFinanceSummary(admin.company_id as string, customer.id as string));
  const { allowBlockedCustomerOrders: _allow, ...rest } = summary;
  return c.json({ receivables, summary: rest, allowBlockedCustomerOrders: !!settings?.allow_blocked_customer_orders });
});

// Libera o pedido retido (cliente bloqueado) pra seguir pra separação.
app.post("/admin/orders/:id/release", async (c) => {
  const admin = await requirePerm(c, "financeiro.liberar");
  const body = await c.req.json().catch(() => ({}));
  const { data: held } = await eco().from("orders").select("id").eq("id", c.req.param("id")).eq("company_id", admin.company_id).eq("financial_hold", true).maybeSingle();
  if (!held) throw new ApiError(404, "NOT_FOUND", "Pedido não está aguardando o financeiro.");
  const order = await releaseOrderReason(admin.company_id as string, held.id as string, "financeiro", {
    financial_hold: false,
    financial_status: "released",
    financial_note: typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null,
    financial_released_at: new Date().toISOString(),
    financial_released_by: admin.name,
  });
  return c.json(await fullOrder(order));
});

// Financeiro atesta o pagamento (PIX, cartão, à vista): pagamento confirmado e sai o bloqueio "aguardando pagamento".
app.post("/admin/orders/:id/payment-confirm", async (c) => {
  const admin = await requirePerm(c, "financeiro.titulos");
  const { data: current } = await eco().from("orders").select("payment_status, status").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!current) throw new ApiError(404, "NOT_FOUND");
  if (current.payment_status === "confirmed") throw new ApiError(409, "ALREADY_CONFIRMED", "Pagamento já confirmado.");
  if (current.status === "CANCELLED") throw new ApiError(422, "ORDER_CANCELLED");
  const order = await releaseOrderReason(admin.company_id as string, c.req.param("id"), "pagamento", {
    payment_status: "confirmed",
    payment_confirmed_at: new Date().toISOString(),
    payment_confirmed_by: admin.name,
  });
  return c.json(await fullOrder(order));
});

// Bloqueio resolvido na empresa (estoque conferido, cadastro corrigido).
app.post("/admin/orders/:id/release-block", async (c) => {
  const admin = await requirePerm(c, "pedidos.status");
  const { reason } = await c.req.json().catch(() => ({}));
  if (reason !== "estoque" && reason !== "cadastro") throw new ApiError(422, "INVALID_REASON");
  const { data: current } = await eco().from("orders").select("block_reasons").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!current || !((current.block_reasons as string[] | null) ?? []).includes(reason)) throw new ApiError(404, "NOT_FOUND");
  return c.json(await fullOrder(await releaseOrderReason(admin.company_id as string, c.req.param("id"), reason)));
});

// Financeiro não libera: o pedido continua no sistema, parado (não vai pra separação), e a observação vai pro vendedor.
// Pode ser liberado depois (ex.: o cliente pagou).
app.post("/admin/orders/:id/financial-reject", async (c) => {
  const admin = await requirePerm(c, "financeiro.liberar");
  const body = await c.req.json().catch(() => ({}));
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
  if (!note) throw new ApiError(422, "NOTE_REQUIRED", "Escreva a observação para o vendedor.");
  const { data: order, error } = await eco()
    .from("orders")
    .update({ financial_status: "rejected", financial_note: note, financial_released_by: admin.name, financial_released_at: new Date().toISOString() })
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .eq("financial_hold", true)
    .select("*")
    .maybeSingle();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  if (!order) throw new ApiError(404, "NOT_FOUND", "Pedido não está aguardando o financeiro.");
  const { data: items } = await eco().from("order_items").select("*").eq("order_id", order.id);
  const { data: history } = await eco().from("order_status_history").select("*").eq("order_id", order.id);
  return c.json(mapOrder({ ...order, order_status_history: history }, items ?? [], await fetchOrderAdjustments(order.id)));
});

// Tela Financeiro -> Liberação de pedidos: pedidos retidos (cliente bloqueado), com a situação financeira do cliente.
app.get("/admin/financial-holds", async (c) => {
  const admin = await requirePerm(c, "financeiro.liberar");
  const status = c.req.query("status") ?? "pending";
  let query = eco()
    .from("orders")
    .select("*, customers(name, business_name, trade_name)")
    .eq("company_id", admin.company_id)
    .order("created_at", { ascending: false })
    .limit(300);
  // "payment": pedidos da loja bloqueados aguardando a confirmação do pagamento; os demais, retidos no financeiro.
  if (status === "payment") query = query.eq("status", "BLOCKED").contains("block_reasons", ["pagamento"]);
  else {
    query = query.eq("financial_hold", true);
    if (status !== "all") query = query.eq("financial_status", status);
  }
  const { data, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const visible = await adminCustomerIds(admin);
  const rows = (data ?? []).filter((o) => !visible || visible.has(o.customer_id as string));
  const customerIds = [...new Set(rows.map((o) => o.customer_id as string))];
  const summaries = new Map(await Promise.all(customerIds.map(async (id) => [id, await customerFinanceSummary(admin.company_id as string, id)] as const)));
  return c.json(
    rows.map((o) => {
      const { allowBlockedCustomerOrders: _a, ...summary } = summaries.get(o.customer_id as string) ?? ({} as Record<string, unknown>);
      const cust = o.customers as Row | null;
      return { ...mapOrder({ ...o, order_status_history: [] }, [], []), customerName: cust ? customerDisplayName(cust) : undefined, finance: summary };
    }),
  );
});

// App do vendedor -> botão Sincronizar: tudo que o vendedor precisa pra trabalhar sem internet, numa chamada só —
// carteira (com endereços e bloqueio), produtos (preço, promoção, faixa, embalagem, estoque), pedidos dos últimos 90
// dias, histórico e financeiro (títulos + situação) de CADA cliente da carteira, e os rascunhos. O app guarda isso no
// banco do aparelho (IndexedDB) e usa quando estiver sem sinal.
app.get("/admin/sales/sync", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  const [customers, products, orders, { data: drafts }, { data: settingsRow }, authorizations, goal] = await Promise.all([
    salesCustomersData(admin),
    salesProductsData(admin),
    salesOrdersData(admin, { days: 180, limit: 1000 }),
    eco().from("order_drafts").select("*").eq("company_id", admin.company_id).eq("admin_id", admin.id).order("updated_at", { ascending: false }),
    eco().from("store_settings").select("allow_blocked_customer_orders").eq("company_id", admin.company_id).single(),
    sellerAuthorizations(admin),
    sellerGoal(admin),
  ]);
  const me = await sellerMe(admin);
  const ids = customers.map((cust) => cust.id as string);

  // Títulos: todos sem baixa + os pagos nos últimos 120 dias (o histórico de pagamento que a aba mostra).
  const paidSince = new Date(Date.now() - 120 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const receivables: Row[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const { data } = await eco()
      .from("receivables")
      .select("*")
      .eq("company_id", admin.company_id)
      .in("customer_id", chunk)
      .or(`paid.eq.false,paid_at.gte.${paidSince}`)
      .order("due_date", { ascending: false });
    receivables.push(...(data ?? []));
  }
  const allow = !!settingsRow?.allow_blocked_customer_orders;
  const finance: Record<string, unknown> = {};
  const customerOrders: Record<string, unknown[]> = {};
  for (const id of ids) {
    const list = receivables.filter((r) => r.customer_id === id).map(mapReceivable);
    finance[id] = { receivables: list.slice(0, 60), summary: summarizeReceivables(list), allowBlockedCustomerOrders: allow };
    customerOrders[id] = [];
  }
  for (const o of orders) {
    const list = customerOrders[o.customerId as string];
    if (list && list.length < 10) list.push(o);
  }
  return c.json({
    syncedAt: new Date().toISOString(),
    customers,
    // Leve pro celular: sem fotos embutidas (data:, centenas de KB cada) — fica só a 1ª foto se for um link.
    products: products.map((p) => ({ ...p, photos: (p.photos as string[] | undefined)?.filter((u) => !u.startsWith("data:")).slice(0, 1) ?? [] })),
    orders: orders.slice(0, 150),
    drafts: (drafts ?? []).map(mapOrderDraft),
    authorizations,
    finance,
    customerOrders,
    goal,
    me,
  });
});

// Rascunhos ("Salvar e continuar depois"): ficam no servidor, por vendedor, pra abrir de qualquer aparelho.
function mapOrderDraft(d: Row) {
  return { id: d.id, customerId: d.customer_id, data: d.data ?? {}, updatedAt: d.updated_at };
}

app.get("/admin/order-drafts", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  const { data, error } = await eco()
    .from("order_drafts")
    .select("*")
    .eq("company_id", admin.company_id)
    .eq("admin_id", admin.id)
    .order("updated_at", { ascending: false });
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapOrderDraft));
});

app.put("/admin/order-drafts/:id", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  const input = await c.req.json();
  const id = c.req.param("id");
  const { data: customer } = await eco().from("customers").select("*").eq("id", input.customerId).eq("company_id", admin.company_id).maybeSingle();
  if (!customer || !inPortfolio(customer, await salesPortfolio(admin))) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "Cliente fora da sua carteira.");
  const { data: existing } = await eco().from("order_drafts").select("admin_id").eq("id", id).maybeSingle();
  if (existing && existing.admin_id !== admin.id) throw new ApiError(404, "NOT_FOUND");
  const { data, error } = await eco()
    .from("order_drafts")
    .upsert({
      id,
      company_id: admin.company_id,
      admin_id: admin.id,
      customer_id: customer.id,
      data: input.data ?? {},
      updated_at: new Date().toISOString(),
    })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapOrderDraft(data));
});

app.delete("/admin/order-drafts/:id", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  await eco().from("order_drafts").delete().eq("id", c.req.param("id")).eq("admin_id", admin.id as string);
  return c.json({ ok: true });
});

app.get("/admin/quotes", async (c) => {
  const admin = await requirePerm(c, "orcamentos.ver");
  const { data: quotes } = await eco().from("quotes").select("*").eq("company_id", admin.company_id).order("created_at", { ascending: false });
  const results = await Promise.all(
    (quotes ?? []).map(async (q) => {
      const { data: items } = await eco().from("quote_items").select("*").eq("quote_id", q.id);
      return mapQuote(q, items ?? []);
    }),
  );
  return c.json(results);
});

app.patch("/admin/quotes/:id", async (c) => {
  const admin = await requirePerm(c, "orcamentos.responder");
  const patch = await c.req.json();
  const row: Record<string, unknown> = {};
  if ("status" in patch) row.status = patch.status;
  if ("quotedTotal" in patch) row.quoted_total = patch.quotedTotal;
  if ("responseNote" in patch) row.response_note = patch.responseNote;
  if (patch.status === "quoted") row.quoted_at = new Date().toISOString();
  const { data: quote, error } = await eco()
    .from("quotes")
    .update(row)
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const { data: items } = await eco().from("quote_items").select("*").eq("quote_id", quote.id);
  return c.json(mapQuote(quote, items ?? []));
});

// Mesma conversão de POST /quotes/:id/convert, só que disparada pelo vendedor
// em nome do cliente (ex: fechou a venda por telefone) — não exige que o
// admin seja o dono do orçamento, só que o orçamento pertença à empresa dele.
// Reaproveita a mesma função interna, então as duas rotas nunca divergem na
// lógica de conversão em si, só na autenticação/autorização.
app.post("/admin/quotes/:id/convert", async (c) => {
  const admin = await requirePerm(c, "orcamentos.converter");
  const input = await c.req.json();
  const { data: quote } = await eco().from("quotes").select("customer_id").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!quote) throw new ApiError(404, "NOT_FOUND");
  const order = await convertQuoteToOrderInternal(
    c.req.param("id"),
    admin.company_id,
    quote.customer_id as string,
    input.paymentMethod,
    input.installments,
    input.addressId,
  );
  return c.json(order);
});

app.get("/admin/carts", async (c) => {
  const admin = await requirePerm(c, "perdidos.ver");
  const { data: carts } = await eco()
    .from("carts")
    .select("*, cart_items!inner(id)")
    .eq("company_id", admin.company_id)
    .eq("status", "open")
    .order("updated_at", { ascending: false });
  const uniqueCarts = [...new Map((carts ?? []).map((cart) => [cart.id, cart])).values()];
  const results = await Promise.all(
    uniqueCarts.map(async (cart) => {
      const { data: items } = await eco().from("cart_items").select("*").eq("cart_id", cart.id);
      return mapCart(cart, items ?? []);
    }),
  );
  return c.json(results);
});

// ---------- Admin: configurações ----------

app.patch("/settings", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const patch = await c.req.json();
  const row: Record<string, unknown> = {};
  if ("brandColor" in patch) row.brand_color = patch.brandColor;
  if ("logoUrl" in patch) row.logo_url = patch.logoUrl;
  if ("banners" in patch) row.banners = patch.banners;
  if ("promotionsEnabled" in patch) row.promotions_enabled = patch.promotionsEnabled;
  if ("siteCopy" in patch) row.site_copy = patch.siteCopy;
  if ("footer" in patch) row.footer = patch.footer;
  if ("minOrderValue" in patch) row.min_order_value = patch.minOrderValue;
  if ("freeShippingForCnpj" in patch) row.free_shipping_for_cnpj = patch.freeShippingForCnpj;
  if ("shippingCost" in patch) row.shipping_cost = patch.shippingCost;
  if ("pixKey" in patch) row.pix_key = patch.pixKey;
  if ("pixReceiverName" in patch) row.pix_receiver_name = patch.pixReceiverName;
  if ("pixReceiverCity" in patch) row.pix_receiver_city = patch.pixReceiverCity;
  if ("maxInstallments" in patch) row.max_installments = patch.maxInstallments;
  if ("minInstallmentValue" in patch) row.min_installment_value = patch.minInstallmentValue;
  if ("interestFreeInstallments" in patch) row.interest_free_installments = patch.interestFreeInstallments;
  if ("monthlyInterestRate" in patch) row.monthly_interest_rate = patch.monthlyInterestRate;
  if ("enabledPaymentMethods" in patch) row.enabled_payment_methods = patch.enabledPaymentMethods;
  if ("allowAdjustmentsAfterDispatch" in patch) row.allow_adjustments_after_dispatch = patch.allowAdjustmentsAfterDispatch;
  if ("whatsappTemplates" in patch) row.whatsapp_templates = patch.whatsappTemplates;
  // Atividades Automaticas -- atividadeAutoRoundRobinCursor de proposito NAO
  // entra aqui (ver mapSettings): e estado interno do cron, nao configuracao.
  if ("atividadeAutoAtivo" in patch) row.atividade_auto_ativo = patch.atividadeAutoAtivo;
  if ("atividadeAutoClienteInativoDias" in patch) row.atividade_auto_cliente_inativo_dias = patch.atividadeAutoClienteInativoDias;
  if ("atividadeAutoCadastroSemCompraDias" in patch) row.atividade_auto_cadastro_sem_compra_dias = patch.atividadeAutoCadastroSemCompraDias;
  if ("atividadeAutoHorario" in patch) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(patch.atividadeAutoHorario))) {
      throw new ApiError(422, "INVALID_INPUT", "Horário inválido (use HH:MM).");
    }
    row.atividade_auto_horario = patch.atividadeAutoHorario;
  }
  if ("atividadeAutoDiasSemana" in patch) {
    const dias = patch.atividadeAutoDiasSemana;
    if (!Array.isArray(dias) || !dias.every((d: unknown) => Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 7)) {
      throw new ApiError(422, "INVALID_INPUT", "Dias da semana inválidos (1 a 7).");
    }
    row.atividade_auto_dias_semana = [...new Set(dias as number[])].sort();
  }
  if ("atividadeAutoModoAtribuicao" in patch) row.atividade_auto_modo_atribuicao = patch.atividadeAutoModoAtribuicao;
  if ("atividadeAutoSubconjuntoIds" in patch) row.atividade_auto_subconjunto_ids = patch.atividadeAutoSubconjuntoIds;
  if ("sellerApp" in patch) {
    const next = patch.sellerApp;
    if (!next || typeof next !== "object" || Object.entries(next).some(([k, v]) => !(SELLER_APP_KEYS as readonly string[]).includes(k) || typeof v !== "boolean")) {
      throw new ApiError(422, "INVALID_INPUT", "Chaves do app de vendas inválidas.");
    }
    const { data: current } = await eco().from("store_settings").select("seller_app").eq("company_id", admin.company_id).single();
    row.seller_app = { ...sellerAppOf(current?.seller_app), ...next };
  }
  if ("sellerAppMinVersion" in patch) {
    const v = String(patch.sellerAppMinVersion ?? "").trim();
    if (v && !/^\d+\.\d+\.\d+$/.test(v)) throw new ApiError(422, "INVALID_INPUT", "Versão no formato 1.6.0.");
    row.seller_app_min_version = v || null;
  }
  if ("stockSource" in patch) {
    const next = patch.stockSource;
    if (!next || typeof next !== "object" || !STOCK_SOURCES.includes(String(next.source))) {
      throw new ApiError(422, "INVALID_INPUT", "Origem do estoque inválida.");
    }
    if (next.source === "erp" && !STOCK_ERP_SYSTEMS.includes(String(next.erpSystem))) {
      throw new ApiError(422, "INVALID_INPUT", "Escolha o sistema de onde vem o estoque.");
    }
    row.stock_source = stockSourceOf(next);
  }
  row.updated_at = new Date().toISOString();
  const { data, error } = await eco().from("store_settings").update(row).eq("company_id", admin.company_id).select("*").single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapSettings(data));
});

app.post("/settings/logo", async (c) => {
  await requirePlatformAdmin(c);
  const form = await c.req.formData();
  const file = form.get("file") as File;
  if (!file) throw new ApiError(422, "FILE_REQUIRED");
  const path = `logo-${Date.now()}-${file.name}`;
  const { error } = await db().storage.from("ecommerce-site-assets").upload(path, file, { contentType: file.type, upsert: true });
  if (error) throw new ApiError(500, "STORAGE_ERROR", error.message);
  const { data } = db().storage.from("ecommerce-site-assets").getPublicUrl(path);
  return c.json({ url: data.publicUrl });
});

// ---------- Admin: promoções ----------

app.get("/admin/promotions", async (c) => {
  const admin = await requireAnyPerm(c, ["promocoes.ver", "produtos.ver", "produtos.editar"]);
  let query = eco().from("promotions").select("*").eq("company_id", admin.company_id);
  if (admin.role === "vendorAdmin") query = query.eq("vendor_id", admin.vendor_id);
  const { data, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapPromotion));
});

app.post("/admin/promotions", async (c) => {
  const admin = await requirePerm(c, "promocoes.editar");
  const input = await c.req.json();
  const vendorId = admin.role === "vendorAdmin" ? admin.vendor_id : input.rules?.vendorId ?? null;
  const { data, error } = await eco()
    .from("promotions")
    .insert({
      company_id: admin.company_id,
      type: input.type,
      product_ids: input.rules?.productIds ?? [],
      category_ids: input.rules?.categoryIds ?? [],
      vendor_id: vendorId,
      min_order_value: input.rules?.minOrderValue ?? null,
      value: input.value,
      is_featured: input.isFeatured ?? false,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      coupon_code: input.couponCode ?? null,
      max_uses: input.maxUses ?? null,
    })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapPromotion(data));
});

app.patch("/admin/promotions/:id", async (c) => {
  const admin = await requirePerm(c, "promocoes.editar");
  const patch = await c.req.json();
  const row: Record<string, unknown> = {};
  if ("type" in patch) row.type = patch.type;
  if (patch.rules) {
    if ("productIds" in patch.rules) row.product_ids = patch.rules.productIds ?? [];
    if ("categoryIds" in patch.rules) row.category_ids = patch.rules.categoryIds ?? [];
    if ("vendorId" in patch.rules) row.vendor_id = patch.rules.vendorId;
    if ("minOrderValue" in patch.rules) row.min_order_value = patch.rules.minOrderValue;
  }
  if ("value" in patch) row.value = patch.value;
  if ("isFeatured" in patch) row.is_featured = patch.isFeatured;
  if ("startsAt" in patch) row.starts_at = patch.startsAt;
  if ("endsAt" in patch) row.ends_at = patch.endsAt;
  if ("couponCode" in patch) row.coupon_code = patch.couponCode;
  if ("maxUses" in patch) row.max_uses = patch.maxUses;
  if ("currentUses" in patch) row.current_uses = patch.currentUses;
  const { data, error } = await eco().from("promotions").update(row).eq("id", c.req.param("id")).eq("company_id", admin.company_id).select("*").single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapPromotion(data));
});

// ---------- Admin: departamentos ----------

app.post("/categories", async (c) => {
  const admin = await requirePerm(c, "departamentos.gerenciar");
  const input = await c.req.json();
  // Slug vazio (a tela de Departamentos manda vazio): gera do nome e garante que seja único na empresa. Antes o slug vazio
  // era gravado como "", e o segundo departamento da empresa batia na regra de slug único e dava erro.
  let slug = String(input.slug ?? "").trim();
  if (!slug) {
    const { data: existing } = await eco().from("categories").select("slug").eq("company_id", admin.company_id);
    slug = uniqueSlug(slugify(String(input.name ?? "")), (existing ?? []).map((r) => String(r.slug ?? "")));
  }
  const { data, error } = await eco()
    .from("categories")
    .insert({
      company_id: admin.company_id,
      name: input.name,
      slug,
      icon: input.icon ?? null,
      parent_category_id: input.parentCategoryId ?? null,
    })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapCategory(data));
});

app.patch("/categories/:id", async (c) => {
  const admin = await requirePerm(c, "departamentos.gerenciar");
  const patch = await c.req.json();
  const row: Record<string, unknown> = {};
  if ("name" in patch) row.name = patch.name;
  if ("slug" in patch) row.slug = patch.slug;
  if ("icon" in patch) row.icon = patch.icon;
  if ("parentCategoryId" in patch) row.parent_category_id = patch.parentCategoryId;
  const { data, error } = await eco().from("categories").update(row).eq("id", c.req.param("id")).eq("company_id", admin.company_id).select("*").single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapCategory(data));
});

app.delete("/categories/:id", async (c) => {
  const admin = await requirePerm(c, "departamentos.gerenciar");
  const { error } = await eco().from("categories").delete().eq("id", c.req.param("id")).eq("company_id", admin.company_id);
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.body(null, 204);
});

// ---------- Admin: empresas (só o operador da plataforma) ----------

// ---------- Publicacao automatica dos sites de uma empresa ----------
// A loja e o admin sao o MESMO codigo pra toda empresa (a empresa e reconhecida pelo endereco), entao "publicar" e rodar o
// workflow deploy-company.yml do GitHub com o nome base (almir -> almir-storefront e almir-admin). Precisa do segredo
// GITHUB_DEPLOY_TOKEN (token do GitHub com permissao de Actions) nas Edge Function secrets.
const GITHUB_REPO = "ejnascimentogit/full_commerce";
const WORKERS_SUBDOMAIN = "ejnascimento1";

function deployBaseName(text: string): string {
  const first = text.trim().split(/\s+/)[0] ?? "";
  return first
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

async function dispatchCompanyDeploy(base: string): Promise<{ dispatched: boolean; reason?: string }> {
  const token = Deno.env.get("GITHUB_DEPLOY_TOKEN");
  if (!token) return { dispatched: false, reason: "GITHUB_TOKEN_MISSING" };
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/deploy-company.yml/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "fullcommerce-admin",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ref: "main", inputs: { name: base } }),
  });
  return res.status === 204 ? { dispatched: true } : { dispatched: false, reason: `GITHUB_DISPATCH_${res.status}` };
}

// Define os enderecos padrao (<base>-storefront / <base>-admin .workers.dev) quando a empresa ainda nao tem, e dispara a
// publicacao. Se a empresa ja tem endereco nesse padrao, reaproveita o nome base dele.
async function prepareCompanyDeploy(company: Record<string, unknown>) {
  const existing = String(company.domain ?? "").match(/^([a-z0-9]+)-storefront\.[a-z0-9.-]+\.workers\.dev$/);
  let base = existing ? existing[1] : deployBaseName(String(company.name)) || `empresa${company.company_number}`;
  let current = company;
  if (!existing) {
    const { data: taken } = await eco()
      .from("companies")
      .select("id")
      .eq("domain", `${base}-storefront.${WORKERS_SUBDOMAIN}.workers.dev`)
      .neq("id", company.id as string)
      .maybeSingle();
    if (taken) base = `${base}${company.company_number}`;
    const { data: updated } = await eco()
      .from("companies")
      .update({ domain: `${base}-storefront.${WORKERS_SUBDOMAIN}.workers.dev`, admin_domain: `${base}-admin.${WORKERS_SUBDOMAIN}.workers.dev` })
      .eq("id", company.id as string)
      .select("*")
      .single();
    current = updated ?? company;
  }
  const result = await dispatchCompanyDeploy(base);
  return { company: current, base, ...result };
}

app.get("/admin/companies", async (c) => {
  await requirePlatformOwner(c);
  const { data, error } = await eco().from("companies").select("*").order("created_at", { ascending: false });
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  // A logo mora em store_settings (e a que a loja de cada empresa usa) -- junta aqui pra tela de Empresas mostrar.
  const { data: logos } = await eco().from("store_settings").select("company_id, logo_url");
  const logoByCompany = new Map((logos ?? []).map((row) => [row.company_id as string, row.logo_url as string | null]));
  return c.json((data ?? []).map((co) => ({ ...mapCompany(co), logoUrl: logoByCompany.get(co.id as string) ?? undefined })));
});

// Cria a empresa + a linha de configurações padrão dela (site_copy/footer
// já preenchidos com o nome, senão a loja nova quebra visualmente até
// alguém passar em Configurações). Domínio fica em branco de propósito —
// só existe depois que o cliente compra/aponta o domínio de verdade.
app.post("/admin/companies", async (c) => {
  await requirePlatformOwner(c);
  const { name, slug, ecommerceType, profile } = await c.req.json();
  const cleanProfile = sanitizeCompanyProfile(profile);
  if (!name || !slug) throw new ApiError(422, "INVALID_INPUT", "Nome e slug são obrigatórios.");
  if (ecommerceType && ecommerceType !== "wholesale" && ecommerceType !== "televendas") {
    throw new ApiError(422, "INVALID_INPUT", "Tipo de e-commerce inválido.");
  }

  // Número da empresa (1, 2, 3...) vira o prefixo do SKU dos produtos dela — ver
  // next_product_code(). Calculado aqui em vez de sequence pra não precisar de mais
  // um objeto no banco só pra isso; concorrência não é problema real nessa tela
  // (só o dono da plataforma cria empresa, e raramente).
  const { data: maxRow } = await eco().from("companies").select("company_number").order("company_number", { ascending: false }).limit(1).maybeSingle();
  const companyNumber = (maxRow?.company_number ?? 0) + 1;

  const { data: company, error } = await eco()
    .from("companies")
    .insert({ name, slug, active: true, company_number: companyNumber, ecommerce_type: ecommerceType || "wholesale", profile: cleanProfile })
    .select("*")
    .single();
  if (error) throw new ApiError(422, "DB_ERROR", error.message);

  const { error: settingsError } = await eco().from("store_settings").insert({
    company_id: company.id,
    site_copy: {
      storeName: name,
      heroTitle: `Bem-vindo à ${name}.`,
      featureBullets: [],
    },
    footer: {
      helpLinks: [],
      socialLinks: [],
      paymentMethods: ["Cartão de crédito", "PIX", "Boleto"],
      legalText: `© ${new Date().getFullYear()} · ${name} · Preencha em Configurações a razão social, CNPJ e endereço da sua empresa.`,
    },
  });
  if (settingsError) {
    await eco().from("companies").delete().eq("id", company.id);
    throw new ApiError(500, "DB_ERROR", settingsError.message);
  }

  // Perfis de acesso prontos (Administrador, Vendedor, Financeiro, Atendimento) pra empresa nova. Melhor esforco: a tela de perfis
  // tambem cria na primeira abertura se faltar.
  await eco().rpc("seed_default_access_profiles", { p_company_id: company.id });

  // Enderecos padrao + publicacao automatica da loja e do admin (ver prepareCompanyDeploy).
  const deploy = await prepareCompanyDeploy(company);
  return c.json({ ...mapCompany(deploy.company), deployStatus: deploy.dispatched ? "dispatched" : deploy.reason });
});

// ---------- Admin: endereços de cliente ----------

// O admin precisa poder corrigir/preencher o endereço de entrega do cliente
// (ex: cliente ligou pra corrigir o número, ou cadastro veio incompleto do
// ERP) — antes só dava pra ver, não editar.
app.post("/admin/customers/:id/addresses", async (c) => {
  const admin = await requirePerm(c, "clientes.editar");
  const input = await c.req.json();
  const { data: customer } = await eco().from("customers").select("id").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!customer) throw new ApiError(404, "NOT_FOUND");

  if (input.isDefault) {
    await eco().from("addresses").update({ is_default: false }).eq("customer_id", customer.id);
  }
  const { data, error } = await eco()
    .from("addresses")
    .insert({
      company_id: admin.company_id,
      customer_id: customer.id,
      street: input.street,
      number: input.number,
      complement: input.complement ?? null,
      neighborhood: input.neighborhood,
      city: input.city,
      state: input.state,
      zip_code: input.zipCode,
      is_default: input.isDefault ?? true,
      label: input.label ?? null,
    })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapAddress(data));
});

app.patch("/admin/addresses/:id", async (c) => {
  const admin = await requirePerm(c, "clientes.editar");
  const patch = await c.req.json();
  const { data: existing } = await eco()
    .from("addresses")
    .select("id, customer_id, is_default")
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .maybeSingle();
  if (!existing) throw new ApiError(404, "NOT_FOUND");

  const row: Record<string, unknown> = {};
  if ("street" in patch) row.street = patch.street;
  if ("number" in patch) row.number = patch.number;
  if ("complement" in patch) row.complement = patch.complement || null;
  if ("neighborhood" in patch) row.neighborhood = patch.neighborhood;
  if ("city" in patch) row.city = patch.city;
  if ("state" in patch) row.state = patch.state;
  if ("zipCode" in patch) row.zip_code = patch.zipCode;
  if ("label" in patch) row.label = patch.label || null;
  const { data, error } = await eco().from("addresses").update(row).eq("id", c.req.param("id")).select("*").single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);

  // Bairro mudou no endereço padrão — a região antiga pode não valer mais.
  // Limpa pra resolveCustomerRegion() recalcular no próximo login/carregamento.
  if (existing.is_default && "neighborhood" in patch) {
    await eco().from("customers").update({ region_id: null }).eq("id", existing.customer_id);
  }

  return c.json(mapAddress(data));
});

app.patch("/admin/companies/:id", async (c) => {
  await requirePlatformOwner(c);
  const patch = await c.req.json();
  const row: Record<string, unknown> = {};
  if ("name" in patch) row.name = patch.name;
  if ("domain" in patch) row.domain = patch.domain || null;
  if ("adminDomain" in patch) row.admin_domain = patch.adminDomain || null;
  if ("profile" in patch) row.profile = sanitizeCompanyProfile(patch.profile);
  if ("active" in patch) row.active = patch.active;
  const { data, error } = await eco().from("companies").update(row).eq("id", c.req.param("id")).select("*").single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapCompany(data));
});

// Dados cadastrais da empresa: so campos conhecidos, texto aparado e limitado, CNPJ validado. Vazio vira "nao informado".
const PROFILE_TEXT_FIELDS = ["legalName", "tradeName", "cnpj", "stateRegistration", "email", "phone", "responsibleName", "responsiblePhone", "adminEmail", "supportAdminEmail"];
const PROFILE_ADDRESS_FIELDS = ["zipCode", "street", "number", "complement", "neighborhood", "city", "state"];

function cleanProfileText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim().slice(0, 200);
  return text ? text : undefined;
}

function sanitizeCompanyProfile(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object") return {};
  const src = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const field of PROFILE_TEXT_FIELDS) {
    const text = cleanProfileText(src[field]);
    if (text) out[field] = text;
  }
  if (src.address && typeof src.address === "object") {
    const address: Record<string, string> = {};
    for (const field of PROFILE_ADDRESS_FIELDS) {
      const text = cleanProfileText((src.address as Record<string, unknown>)[field]);
      if (text) address[field] = text;
    }
    if (Object.keys(address).length > 0) out.address = address;
  }
  if (typeof out.cnpj === "string" && !isValidCNPJ(out.cnpj)) throw new ApiError(422, "INVALID_DOCUMENT", "CNPJ inválido.");
  return out;
}

// So apaga empresa sem nenhum dado de negocio (ver ecommerce.excluir_empresa_vazia). A empresa 1 nunca pode ser excluida.
app.delete("/admin/companies/:id", async (c) => {
  const admin = await requirePlatformOwner(c);
  const id = c.req.param("id");
  if (id === DEMO_COMPANY_ID || id === admin.company_id) {
    throw new ApiError(422, "COMPANY_PROTECTED", "A empresa 1 (Full-Commerce) não pode ser excluída.");
  }
  const { error } = await eco().rpc("excluir_empresa_vazia", { p_company_id: id });
  if (error) {
    if (error.message.includes("COMPANY_HAS_DATA")) {
      throw new ApiError(422, "COMPANY_HAS_DATA", "A empresa já tem dados cadastrados e não pode ser excluída. Desative-a em vez disso.");
    }
    if (error.message.includes("COMPANY_NOT_FOUND")) throw new ApiError(404, "COMPANY_NOT_FOUND");
    throw new ApiError(500, "DB_ERROR", error.message);
  }
  return c.body(null, 204);
});

// Logo da loja de uma empresa, enviada pelo operador da plataforma (empresa 1) -- pra empresa que ainda nao tem admin
// nem dominio proprio. Mesmo bucket de /settings/logo; grava direto em store_settings.logo_url da empresa escolhida.
app.post("/admin/companies/:id/logo", async (c) => {
  await requirePlatformOwner(c);
  const id = c.req.param("id");
  const { data: company } = await eco().from("companies").select("id").eq("id", id).maybeSingle();
  if (!company) throw new ApiError(404, "COMPANY_NOT_FOUND");
  const form = await c.req.formData();
  const file = form.get("file") as File;
  if (!file) throw new ApiError(422, "FILE_REQUIRED");
  if (!file.type.startsWith("image/")) throw new ApiError(422, "INVALID_FILE", "Envie um arquivo de imagem.");
  const safeName = file.name.replace(/[^\w.-]+/g, "_");
  const path = `company-${id}/logo-${Date.now()}-${safeName}`;
  const { error } = await db().storage.from("ecommerce-site-assets").upload(path, file, { contentType: file.type, upsert: true });
  if (error) throw new ApiError(500, "STORAGE_ERROR", error.message);
  const { data: pub } = db().storage.from("ecommerce-site-assets").getPublicUrl(path);
  const { error: updateError } = await eco()
    .from("store_settings")
    .update({ logo_url: pub.publicUrl, updated_at: new Date().toISOString() })
    .eq("company_id", id);
  if (updateError) throw new ApiError(500, "DB_ERROR", updateError.message);
  return c.json({ url: pub.publicUrl });
});

// Logins de administrador de uma empresa, criados pelo operador da plataforma (empresa 1). Senha inicial fixa
// (decisao do dono do projeto): cada pessoa troca depois. "Redefinir senha" volta pra mesma senha inicial.
const DEFAULT_ADMIN_PASSWORD = "123456";

// Procura uma conta do Supabase Auth pelo e-mail (a API admin não tem busca direta; a base é pequena, então pagina a lista).
async function findAuthUserByEmail(email: string): Promise<{ id: string } | null> {
  const alvo = email.trim().toLowerCase();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db().auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new ApiError(500, "AUTH_ERROR", error.message);
    const achou = data.users.find((u) => (u.email ?? "").toLowerCase() === alvo);
    if (achou) return { id: achou.id };
    if (data.users.length < 1000) break;
  }
  return null;
}

app.get("/admin/companies/:id/admins", async (c) => {
  await requirePlatformOwner(c);
  const { data, error } = await eco()
    .from("admin_users")
    .select("id, name, email, active, shared_login")
    .eq("company_id", c.req.param("id"))
    .eq("role", "platformAdmin")
    .order("created_at", { ascending: true });
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map((a) => ({ id: a.id, name: a.name, email: a.email, active: a.active ?? true, sharedLogin: a.shared_login ?? false })));
});

app.post("/admin/companies/:id/admins", async (c) => {
  await requirePlatformOwner(c);
  const companyId = c.req.param("id");
  const input = await c.req.json();
  const kind = input.kind;
  const email = String(input.email ?? "").trim().toLowerCase();
  if (kind !== "company" && kind !== "support") throw new ApiError(422, "INVALID_INPUT", "Tipo de login inválido.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(422, "INVALID_INPUT", "E-mail inválido.");

  const { data: company } = await eco().from("companies").select("id, name, profile").eq("id", companyId).maybeSingle();
  if (!company) throw new ApiError(404, "COMPANY_NOT_FOUND");

  // A pessoa pode já ter login (ela usa outros sistemas da família Full no mesmo banco): nesse caso reaproveita a conta,
  // sem mexer na senha dela. Só cria conta nova (senha inicial 123456) quando o e-mail ainda não existe.
  const existingUser = await findAuthUserByEmail(email);
  const adminRows = existingUser
    ? ((await eco().from("admin_users").select("company_id").eq("auth_user_id", existingUser.id)).data ?? [])
    : [];
  const decision = decideAdminLogin(companyId, existingUser ? { id: existingUser.id } : null, adminRows as { company_id: string }[]);
  if (decision.action === "reject") throw new ApiError(422, decision.code);

  let authUserId: string;
  let createdNow = false;
  if (decision.action === "link") {
    authUserId = decision.authUserId;
  } else {
    const { data: created, error: createError } = await db().auth.admin.createUser({
      email,
      password: DEFAULT_ADMIN_PASSWORD,
      email_confirm: true,
    });
    if (createError || !created.user) {
      throw new ApiError(422, createError?.code === "weak_password" ? "WEAK_PASSWORD" : "EMAIL_IN_USE", createError?.message);
    }
    authUserId = created.user.id;
    createdNow = true;
  }

  const label = kind === "company" ? "Administrador" : "Suporte Full-Commerce";
  const { data: adminUser, error } = await eco()
    .from("admin_users")
    .insert({
      company_id: companyId,
      auth_user_id: authUserId,
      name: `${label} — ${company.name}`,
      email,
      role: "platformAdmin",
      shared_login: !createdNow,
    })
    .select("id, name, email, active, shared_login")
    .single();
  if (error) {
    // Só apaga a conta se ela foi criada agora; uma conta que já existia nunca é apagada.
    if (createdNow) await db().auth.admin.deleteUser(authUserId);
    throw new ApiError(500, "DB_ERROR", error.message);
  }

  // Guarda o e-mail no cadastro da empresa pra tela reabrir com ele preenchido.
  const profile = { ...((company.profile as Record<string, unknown>) ?? {}), [kind === "company" ? "adminEmail" : "supportAdminEmail"]: email };
  await eco().from("companies").update({ profile }).eq("id", companyId);

  return c.json({ id: adminUser.id, name: adminUser.name, email: adminUser.email, active: adminUser.active ?? true, sharedLogin: adminUser.shared_login ?? false });
});

app.post("/admin/companies/:id/admins/:adminId/reset-password", async (c) => {
  await requirePlatformOwner(c);
  const { data: adminUser } = await eco()
    .from("admin_users")
    .select("auth_user_id, shared_login")
    .eq("id", c.req.param("adminId"))
    .eq("company_id", c.req.param("id"))
    .eq("role", "platformAdmin")
    .maybeSingle();
  if (!adminUser) throw new ApiError(404, "NOT_FOUND");
  // Conta compartilhada com outros sistemas: trocar a senha aqui trocaria nos outros também. A pessoa usa "Esqueci minha senha".
  if (adminUser.shared_login) throw new ApiError(422, "SHARED_LOGIN");
  const { error } = await db().auth.admin.updateUserById(adminUser.auth_user_id as string, { password: DEFAULT_ADMIN_PASSWORD });
  if (error) throw new ApiError(500, "AUTH_ERROR", error.message);
  return c.body(null, 204);
});

// Publica (ou republica) a loja e o admin de uma empresa. Cuidado: se a empresa ja tem sites publicados a mao com esses
// mesmos nomes (ex: Odoya), eles sao substituidos pela versao atual do codigo.
app.post("/admin/companies/:id/deploy", async (c) => {
  await requirePlatformOwner(c);
  const { data: company } = await eco().from("companies").select("*").eq("id", c.req.param("id")).maybeSingle();
  if (!company) throw new ApiError(404, "COMPANY_NOT_FOUND");
  if (company.id === DEMO_COMPANY_ID) {
    throw new ApiError(422, "COMPANY_PROTECTED", "Os sites da empresa 1 (Full-Commerce) tem publicacao propria.");
  }
  const deploy = await prepareCompanyDeploy(company);
  return c.json({
    base: deploy.base,
    storeUrl: `https://${deploy.base}-storefront.${WORKERS_SUBDOMAIN}.workers.dev`,
    adminUrl: `https://${deploy.base}-admin.${WORKERS_SUBDOMAIN}.workers.dev`,
    dispatched: deploy.dispatched,
    reason: deploy.reason,
  });
});

// ---------- Área de vendas (gerente -> supervisor -> vendedor) ----------
// Código sequencial por cargo, gerado pelo banco (trigger), sem edição. Superior obrigatório: vendedor -> supervisor,
// supervisor -> gerente. Login da Equipe opcional (um login para um cadastro só).

const SALES_PARENT_ROLE: Record<string, string | null> = { vendedor: "supervisor", supervisor: "gerente", gerente: null };

function mapSalesPerson(p: Row) {
  return {
    id: p.id,
    role: p.role,
    code: p.code,
    name: p.name,
    parentId: p.parent_id ?? undefined,
    adminId: p.admin_id ?? undefined,
    erpCode: p.erp_code ?? undefined,
    active: p.active !== false,
    createdAt: p.created_at,
  };
}

async function salesRepForCustomer(companyId: string, id: unknown): Promise<Row> {
  const { data } = await eco().from("sales_people").select("*").eq("id", id as string).eq("company_id", companyId).maybeSingle();
  if (!data || data.role !== "vendedor") throw new ApiError(422, "SALES_REP_NOT_FOUND", "Escolha um vendedor da Área de vendas.");
  return data;
}

// Vendedor, supervisor e gerente do cliente no momento do pedido (o pedido guarda os três).
async function salesChainColumns(companyId: string, repId: string | null) {
  if (!repId) return {};
  const { data: people } = await eco().from("sales_people").select("id, parent_id, role").eq("company_id", companyId);
  const byId = new Map((people ?? []).map((p) => [p.id as string, p]));
  const rep = byId.get(repId);
  const sup = rep?.parent_id ? byId.get(rep.parent_id as string) : undefined;
  const mgr = sup?.parent_id ? byId.get(sup.parent_id as string) : undefined;
  return { sales_rep_id: rep?.id ?? null, sales_supervisor_id: sup?.id ?? null, sales_manager_id: mgr?.id ?? null };
}

async function validateSalesPerson(companyId: string, role: string, input: Row, selfId?: string) {
  const row: Row = {};
  if ("name" in input) {
    const name = String(input.name ?? "").trim();
    if (!name) throw new ApiError(422, "NAME_REQUIRED", "Informe o nome.");
    row.name = name.slice(0, 120);
  }
  if ("parentId" in input || !selfId) {
    const parentRole = SALES_PARENT_ROLE[role];
    if (parentRole) {
      const { data: parent } = await eco().from("sales_people").select("id, role").eq("id", (input.parentId as string) ?? "").eq("company_id", companyId).maybeSingle();
      if (!input.parentId || !parent || parent.role !== parentRole) {
        throw new ApiError(422, "PARENT_REQUIRED", role === "vendedor" ? "Escolha o supervisor do vendedor." : "Escolha o gerente do supervisor.");
      }
      row.parent_id = parent.id;
    } else {
      row.parent_id = null;
    }
  }
  if ("adminId" in input) {
    if (input.adminId) {
      const { data: login } = await eco().from("admin_users").select("id").eq("id", input.adminId as string).eq("company_id", companyId).maybeSingle();
      if (!login) throw new ApiError(422, "LOGIN_NOT_FOUND", "Login não encontrado na Equipe.");
      let q = eco().from("sales_people").select("id, name").eq("company_id", companyId).eq("admin_id", login.id);
      if (selfId) q = q.neq("id", selfId);
      const { data: taken } = await q.maybeSingle();
      if (taken) throw new ApiError(422, "LOGIN_IN_USE", `Esse login já está vinculado a ${taken.name}.`);
      row.admin_id = login.id;
    } else {
      row.admin_id = null;
    }
  }
  if ("erpCode" in input) {
    const erp = typeof input.erpCode === "string" ? input.erpCode.trim().slice(0, 30) : "";
    if (erp) {
      let q = eco().from("sales_people").select("id, name").eq("company_id", companyId).eq("erp_code", erp);
      if (selfId) q = q.neq("id", selfId);
      const { data: taken } = await q.maybeSingle();
      if (taken) throw new ApiError(422, "ERP_CODE_IN_USE", `Código do ERP já usado por ${taken.name}.`);
    }
    row.erp_code = erp || null;
  }
  if ("active" in input) row.active = input.active !== false;
  return row;
}

// ---------- Metas do mês (Área de vendas -> Metas) ----------
// Uma linha por pessoa e mês; 0 = sem meta. Nasce tudo zerado até o ADM cadastrar.

function mapSalesGoal(g: Row) {
  return {
    salesPersonId: g.sales_person_id,
    month: String(g.month).slice(0, 7),
    targetValue: Number(g.target_value),
    targetPositivation: Number(g.target_positivation),
  };
}

function goalMonth(raw: unknown): string {
  const month = String(raw ?? "");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ApiError(422, "INVALID_MONTH", "Mês inválido (use AAAA-MM).");
  return month;
}

/** Meta do mês atual (fuso de São Paulo) de quem está logado, pelo cadastro da Área de vendas vinculado ao login. */
async function sellerGoal(admin: Row) {
  const { data: me } = await eco()
    .from("sales_people")
    .select("id")
    .eq("company_id", admin.company_id)
    .eq("admin_id", admin.id)
    .eq("active", true)
    .maybeSingle();
  if (!me) return null;
  const month = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 7);
  const { data: goal } = await eco().from("sales_goals").select("*").eq("sales_person_id", me.id).eq("month", `${month}-01`).maybeSingle();
  if (!goal || (Number(goal.target_value) <= 0 && Number(goal.target_positivation) <= 0)) return null;
  return mapSalesGoal(goal);
}

app.get("/admin/sales-goals", async (c) => {
  const admin = await requireAdmin(c);
  const month = goalMonth(c.req.query("month"));
  const { data, error } = await eco().from("sales_goals").select("*").eq("company_id", admin.company_id).eq("month", `${month}-01`);
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapSalesGoal));
});

app.put("/admin/sales-goals", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const input = await c.req.json();
  const month = goalMonth(input.month);
  const goals = Array.isArray(input.goals) ? input.goals : [];
  if (goals.length > 1000) throw new ApiError(422, "INVALID_INPUT", "Metas demais de uma vez.");
  const ids = [...new Set(goals.map((g: Row) => String(g.salesPersonId ?? "")))];
  const { data: people } = ids.length
    ? await eco().from("sales_people").select("id").eq("company_id", admin.company_id).in("id", ids)
    : { data: [] as Row[] };
  const valid = new Set((people ?? []).map((p) => p.id as string));
  const rows = goals
    .filter((g: Row) => valid.has(String(g.salesPersonId)))
    .map((g: Row) => {
      const value = Number(g.targetValue);
      const positivation = Number(g.targetPositivation);
      if (!Number.isFinite(value) || value < 0 || value > 1e10 || !Number.isFinite(positivation) || positivation < 0 || positivation > 1e6) {
        throw new ApiError(422, "INVALID_INPUT", "Meta inválida.");
      }
      return {
        company_id: admin.company_id,
        sales_person_id: g.salesPersonId,
        month: `${month}-01`,
        target_value: Math.round(value * 100) / 100,
        target_positivation: Math.trunc(positivation),
        updated_at: new Date().toISOString(),
      };
    });
  if (rows.length) {
    const { error } = await eco().from("sales_goals").upsert(rows, { onConflict: "sales_person_id,month" });
    if (error) throw new ApiError(500, "DB_ERROR", error.message);
  }
  const { data, error } = await eco().from("sales_goals").select("*").eq("company_id", admin.company_id).eq("month", `${month}-01`);
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapSalesGoal));
});

/** Cadastro de quem está logado na Área de vendas (cargo), pra o app montar o modo supervisor/gerente. */
async function sellerMe(admin: Row) {
  const { data: me } = await eco()
    .from("sales_people")
    .select("id, role, name")
    .eq("company_id", admin.company_id)
    .eq("admin_id", admin.id)
    .eq("active", true)
    .maybeSingle();
  return me ? { salesPersonId: me.id, role: me.role, name: me.name } : null;
}

app.get("/admin/sales/me", async (c) => {
  const admin = await requireAnyPerm(c, ["pedidos.criar", "pedidos.autorizar"]);
  return c.json(await sellerMe(admin));
});

app.get("/admin/sales/goal", async (c) => {
  const admin = await requirePerm(c, "pedidos.criar");
  return c.json(await sellerGoal(admin));
});

app.get("/admin/sales-team", async (c) => {
  const admin = await requireAdmin(c);
  const { data, error } = await eco().from("sales_people").select("*").eq("company_id", admin.company_id).order("role").order("code");
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapSalesPerson));
});

app.post("/admin/sales-team", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const input = await c.req.json();
  const role = String(input.role ?? "");
  if (!(role in SALES_PARENT_ROLE)) throw new ApiError(422, "INVALID_ROLE");
  const row = await validateSalesPerson(admin.company_id as string, role, {
    name: input.name,
    parentId: input.parentId,
    adminId: input.adminId ?? null,
    erpCode: input.erpCode ?? null,
  });
  const { data, error } = await eco()
    .from("sales_people")
    .insert({ ...row, company_id: admin.company_id, role, code: 0 })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  await syncRepLogin(data);
  return c.json(mapSalesPerson(data), 201);
});

app.patch("/admin/sales-team/:id", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const input = await c.req.json();
  const { data: current } = await eco().from("sales_people").select("*").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!current) throw new ApiError(404, "NOT_FOUND");
  const row = await validateSalesPerson(admin.company_id as string, current.role as string, input, current.id as string);
  if (row.active === false) {
    const { count } = await eco().from("sales_people").select("id", { count: "exact", head: true }).eq("parent_id", current.id).eq("active", true);
    if (count) throw new ApiError(422, "HAS_ACTIVE_CHILDREN", "Mude antes a equipe que está abaixo dessa pessoa.");
  }
  const { data, error } = await eco().from("sales_people").update(row).eq("id", current.id).select("*").single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  if ("adminId" in row || "admin_id" in row) await syncRepLogin(data);
  return c.json(mapSalesPerson(data));
});

// ---------- Acesso ao app por aparelho (cadastro do vendedor -> Acesso ao app) ----------

const ACTIVATION_HOURS = 48;
const ACTIVATION_MAX_ATTEMPTS = 5;

function mapDevice(d: Row) {
  return {
    id: d.id,
    label: d.label ?? undefined,
    activatedAt: d.activated_at,
    lastSeenAt: d.last_seen_at ?? undefined,
    revokedAt: d.revoked_at ?? undefined,
    revokedReason: d.revoked_reason ?? undefined,
  };
}

async function salesPersonWithLogin(c: Context, admin: Row) {
  const { data: person } = await eco().from("sales_people").select("*").eq("id", c.req.param("id")).eq("company_id", admin.company_id).maybeSingle();
  if (!person) throw new ApiError(404, "NOT_FOUND");
  return person;
}

// Situação do acesso de um vendedor: aparelho ativo, link pendente e os últimos aparelhos.
app.get("/admin/sales-team/:id/access", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const person = await salesPersonWithLogin(c, admin);
  if (!person.admin_id) return c.json({ lockOn: await deviceLockOn(admin.company_id), device: null, link: null, history: [] });
  const [{ data: devices }, { data: links }] = await Promise.all([
    eco().from("seller_devices").select("*").eq("admin_id", person.admin_id).order("activated_at", { ascending: false }).limit(10),
    eco().from("seller_activation_links").select("*").eq("admin_id", person.admin_id).is("used_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1),
  ]);
  const active = (devices ?? []).find((d) => !d.revoked_at);
  const link = links?.[0];
  return c.json({
    lockOn: await deviceLockOn(admin.company_id),
    device: active ? mapDevice(active) : null,
    link: link ? { createdAt: link.created_at, expiresAt: link.expires_at } : null,
    history: (devices ?? []).filter((d) => d.revoked_at).map(mapDevice),
  });
});

// Gera o link de ativação (uso único, 48 h) e o código de 6 dígitos. Links anteriores ainda não usados deixam de valer.
app.post("/admin/sales-team/:id/activation-link", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const person = await salesPersonWithLogin(c, admin);
  if (!person.admin_id) throw new ApiError(422, "NO_LOGIN", "Escolha antes o login da equipe deste vendedor.");
  const now = new Date();
  await eco().from("seller_activation_links").update({ revoked_at: now.toISOString() }).eq("admin_id", person.admin_id).is("used_at", null).is("revoked_at", null);
  const token = randomKey(24);
  const code = randomCode();
  const expiresAt = new Date(now.getTime() + ACTIVATION_HOURS * 3600_000).toISOString();
  const { data: row, error } = await eco()
    .from("seller_activation_links")
    .insert({
      company_id: admin.company_id,
      sales_person_id: person.id,
      admin_id: person.admin_id,
      token_hash: await sha256Hex(token),
      code_hash: await sha256Hex(`code:${normalizeCode(code)}`),
      created_by: admin.id,
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  void row;
  const origin = c.req.header("Origin") ?? ALLOWED_ORIGINS[0];
  return c.json({ url: `${origin}/vendedor/ativar?t=${token}`, code, expiresAt }, 201);
});

// Desliga o aparelho ativo do vendedor (perdido, roubado, trocado) e cancela link pendente.
app.post("/admin/sales-team/:id/device/revoke", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const person = await salesPersonWithLogin(c, admin);
  if (!person.admin_id) return c.body(null, 204);
  const now = new Date().toISOString();
  await eco().from("seller_devices").update({ revoked_at: now, revoked_by: admin.id, revoked_reason: "desligado pelo administrador" }).eq("admin_id", person.admin_id).is("revoked_at", null);
  await eco().from("seller_activation_links").update({ revoked_at: now }).eq("admin_id", person.admin_id).is("used_at", null).is("revoked_at", null);
  return c.body(null, 204);
});

// App: a trava está ligada e este aparelho está liberado? (Lê a chave do cabeçalho X-Device-Key.)
app.get("/admin/sales/device", async (c) => {
  const admin = await requireAdmin(c, { skipDevice: true });
  return c.json(await deviceState(c, admin));
});

// Link/código de ativação válido (não usado, não vencido, não cancelado). Público: o próprio link/código é a credencial.
async function activationLinkFrom(body: Row): Promise<Row> {
  const token = typeof body.token === "string" ? body.token.trim() : "";
  const code = normalizeCode(body.code);
  if (!token && code.length !== 8) throw new ApiError(422, "CODE_REQUIRED", "Digite o código de ativação (8 letras e números).");
  const hash = token ? await sha256Hex(token) : await sha256Hex(`code:${code}`);
  const { data: link } = await eco().from("seller_activation_links").select("*").eq(token ? "token_hash" : "code_hash", hash).maybeSingle();
  if (!link) throw new ApiError(422, "INVALID_ACTIVATION", "Código não encontrado. Confira a mensagem do administrador.");
  if (link.used_at || link.revoked_at || String(link.expires_at) < new Date().toISOString()) {
    throw new ApiError(422, "ACTIVATION_EXPIRED", "Este link já foi usado ou venceu. Peça um novo ao administrador.");
  }
  return link;
}

async function sellerIdentity(link: Row) {
  const [{ data: person }, { data: company }] = await Promise.all([
    link.sales_person_id ? eco().from("sales_people").select("code, erp_code, name").eq("id", link.sales_person_id).maybeSingle() : Promise.resolve({ data: null }),
    eco().from("companies").select("name").eq("id", link.company_id).maybeSingle(),
  ]);
  return {
    sellerCode: person ? String(person.erp_code ?? "").trim() || String(person.code).padStart(3, "0") : "",
    sellerName: person?.name ?? "",
    companyName: company?.name ?? undefined,
  };
}

// Sessão do login da equipe sem senha (o aparelho ativado é a identificação): link mágico gerado e confirmado no servidor.
async function sessionForAdmin(c: Context, adminUser: Row) {
  if (adminUser.active === false) throw new ApiError(401, "INVALID_CREDENTIALS");
  const profile = adminUser.profile_id ? await fetchProfile(adminUser.company_id, adminUser.profile_id) : null;
  if (adminUser.role === "staff" && adminUser.profile_id) adminUser.profile_permissions = profile ? profilePermissionList(profile) : [];
  // Ativação e entrada pelo aparelho são sempre do app de vendas.
  assertChannel(c, adminUser, "app");
  const { data: authUser } = await db().auth.admin.getUserById(adminUser.auth_user_id as string);
  const email = authUser?.user?.email;
  if (!email) throw new ApiError(500, "NO_EMAIL");
  const { data: link, error } = await db().auth.admin.generateLink({ type: "magiclink", email });
  if (error || !link?.properties?.hashed_token) throw new ApiError(500, "SESSION_ERROR", error?.message);
  const { data: verified, error: verifyError } = await db().auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
  if (verifyError || !verified.session) throw new ApiError(500, "SESSION_ERROR", verifyError?.message);
  return { token: verified.session.access_token, refreshToken: verified.session.refresh_token, adminUser: mapAdminUser(adminUser, profile) };
}

// Tela do link/da ativação: de quem é (ex.: "1025 · Edimilson Nascimento") antes de ativar.
app.post("/seller-app/activation/preview", async (c) => {
  const link = await activationLinkFrom(await c.req.json().catch(() => ({})));
  return c.json(await sellerIdentity(link));
});

// Ativa o celular com o link (Android) ou o código (iPhone) e já entra: devolve a chave do aparelho e a sessão.
// Sem e-mail e senha no app. O aparelho anterior do vendedor é desligado.
app.post("/seller-app/activate", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const link = await activationLinkFrom(body);
  const { data: adminUser } = await eco().from("admin_users").select("*").eq("id", link.admin_id).maybeSingle();
  if (!adminUser) throw new ApiError(422, "INVALID_ACTIVATION", "Login do vendedor não encontrado.");
  const session = await sessionForAdmin(c, adminUser);
  const nowIso = new Date().toISOString();
  const key = randomKey(32);
  const label = typeof body.label === "string" ? body.label.slice(0, 120) : null;
  await eco().from("seller_devices").update({ revoked_at: nowIso, revoked_reason: "novo aparelho ativado" }).eq("admin_id", adminUser.id).is("revoked_at", null);
  const { data: device, error } = await eco()
    .from("seller_devices")
    .insert({ company_id: adminUser.company_id, sales_person_id: link.sales_person_id, admin_id: adminUser.id, key_hash: await sha256Hex(key), label, last_seen_at: nowIso })
    .select("id")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  await eco().from("seller_activation_links").update({ used_at: nowIso, device_id: device.id }).eq("id", link.id);
  return c.json({ deviceKey: key, ...session, identity: await sellerIdentity(link) });
});

// Entrar de novo no celular já ativado (depois de Sair ou se a sessão venceu): a chave do aparelho basta.
app.post("/seller-app/device-login", async (c) => {
  const key = c.req.header("X-Device-Key");
  if (!key) throw new ApiError(401, "DEVICE_NOT_ACTIVATED");
  const { data: dev } = await eco().from("seller_devices").select("*").eq("key_hash", await sha256Hex(key)).maybeSingle();
  if (!dev) throw new ApiError(401, "DEVICE_NOT_ACTIVATED", "Este celular não está ativado.");
  if (dev.revoked_at) throw new ApiError(401, "DEVICE_REVOKED", "Este aparelho foi desligado. Peça um link novo ao administrador.");
  const { data: adminUser } = await eco().from("admin_users").select("*").eq("id", dev.admin_id).maybeSingle();
  if (!adminUser) throw new ApiError(401, "DEVICE_NOT_ACTIVATED");
  const session = await sessionForAdmin(c, adminUser);
  await eco().from("seller_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", dev.id);
  return c.json(session);
});

// ---------- Equipe em campo (Portal de vendas) ----------

// Sinal do app: ao abrir, sincronizar, enviar pedido e a cada 5 min aberto. Localização só com a chave da empresa ligada.
app.post("/admin/sales/heartbeat", async (c) => {
  const admin = await requireAnyPerm(c, ["pedidos.criar", "pedidos.autorizar"]);
  const body = await c.req.json().catch(() => ({}));
  const { data: settings } = await eco().from("store_settings").select("seller_app").eq("company_id", admin.company_id).maybeSingle();
  const track = sellerAppOf(settings?.seller_app).locationTracking === true;
  const num = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
  const lat = num(body.lat, -90, 90);
  const lng = num(body.lng, -180, 180);
  const now = new Date().toISOString();
  const row: Row = {
    admin_id: admin.id,
    company_id: admin.company_id,
    last_seen_at: now,
    app_version: typeof body.appVersion === "string" ? body.appVersion.slice(0, 20) : null,
    device_label: typeof body.deviceLabel === "string" ? body.deviceLabel.slice(0, 120) : null,
  };
  if (typeof body.lastSyncAt === "string" && !Number.isNaN(Date.parse(body.lastSyncAt))) row.last_sync_at = body.lastSyncAt;
  if (track && lat != null && lng != null) Object.assign(row, { lat, lng, accuracy_m: num(body.accuracy, 0, 1e6), located_at: now });
  const { error } = await eco().from("seller_presence").upsert(row, { onConflict: "admin_id" });
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.body(null, 204);
});

// Quem vê: administrador vê toda a equipe; supervisor/gerente, quem está abaixo dele na Área de vendas.
app.get("/admin/sales/field-team", async (c) => {
  const admin = await requireAnyPerm(c, ["pedidos.autorizar", "pedidos.ver"]);
  let people: Row[];
  if (admin.role === "platformAdmin") {
    const { data } = await eco().from("sales_people").select("*").eq("company_id", admin.company_id).eq("active", true);
    people = data ?? [];
  } else {
    const { data: me } = await eco().from("sales_people").select("*").eq("company_id", admin.company_id).eq("admin_id", admin.id).maybeSingle();
    people = me ? (await salesHierarchyBelow(admin.company_id as string, me)).filter((p) => p.active !== false) : [];
  }
  const adminIds = people.map((p) => p.admin_id as string).filter(Boolean);
  const startOfDay = new Date(`${new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })}T00:00:00-03:00`).toISOString();
  const [{ data: presence }, { data: orders }] = await Promise.all([
    adminIds.length ? eco().from("seller_presence").select("*").in("admin_id", adminIds) : Promise.resolve({ data: [] as Row[] }),
    adminIds.length
      ? eco().from("orders").select("seller_admin_id, total, status").eq("company_id", admin.company_id).in("seller_admin_id", adminIds).gte("created_at", startOfDay)
      : Promise.resolve({ data: [] as Row[] }),
  ]);
  const byAdmin = new Map((presence ?? []).map((p) => [p.admin_id as string, p]));
  return c.json(
    people
      .sort((a, b) => String(a.role).localeCompare(String(b.role)) || Number(a.code) - Number(b.code))
      .map((p) => {
        const pr = p.admin_id ? byAdmin.get(p.admin_id as string) : undefined;
        const mine = (orders ?? []).filter((o) => o.seller_admin_id === p.admin_id && o.status !== "CANCELLED");
        return {
          salesPersonId: p.id,
          role: p.role,
          code: p.code,
          erpCode: p.erp_code ?? undefined,
          name: p.name,
          hasLogin: Boolean(p.admin_id),
          lastSeenAt: pr?.last_seen_at ?? undefined,
          lastSyncAt: pr?.last_sync_at ?? undefined,
          appVersion: pr?.app_version ?? undefined,
          deviceLabel: pr?.device_label ?? undefined,
          lat: pr?.lat ?? undefined,
          lng: pr?.lng ?? undefined,
          accuracy: pr?.accuracy_m != null ? Number(pr.accuracy_m) : undefined,
          locatedAt: pr?.located_at ?? undefined,
          todayOrders: mine.length,
          todayTotal: mine.reduce((t, o) => t + Number(o.total ?? 0), 0),
        };
      }),
  );
});

// Vendedor trocou de login: os clientes dele passam a ter o novo login como responsável (carteira antiga e Atividades).
async function syncRepLogin(person: Row) {
  if (person.role !== "vendedor") return;
  await eco().from("customers").update({ assigned_staff_id: person.admin_id ?? null }).eq("sales_rep_id", person.id);
}

// ---------- Admin: equipe (login "staff", acesso restrito por aba) ----------

// Leitura liberada pra qualquer admin autenticado da empresa (staff precisa
// ver a lista pra atribuir card a um colega) — só criar/editar continua
// exclusivo do platformAdmin (requirePlatformAdmin nas rotas POST/PATCH abaixo).
app.get("/admin/team-members", async (c) => {
  const admin = await requireAdmin(c);
  const { data, error } = await eco()
    .from("admin_users")
    .select("*")
    .eq("company_id", admin.company_id)
    .eq("role", "staff")
    .order("created_at", { ascending: false });
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const profiles = await companyProfilesById(admin.company_id);
  return c.json((data ?? []).map((m) => mapAdminUser(m, profiles.get(m.profile_id as string) ?? null)));
});

app.post("/admin/team-members", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const { name, email, password, permissions, profileId, sectorId, isSupervisor, isManager } = await c.req.json();
  if (!name || !email || !password) throw new ApiError(422, "INVALID_INPUT", "Nome, e-mail e senha são obrigatórios.");

  // Perfil de acesso: a tela nova sempre envia. Sem profileId (tela antiga ainda publicada), cai na lista antiga por aba.
  let profile: Row | null = null;
  if (profileId) {
    profile = await fetchProfile(admin.company_id, profileId);
    if (!profile) throw new ApiError(422, "PROFILE_NOT_FOUND", "Perfil de acesso inexistente.");
  }

  const { data: created, error: createError } = await db().auth.admin.createUser({ email, password, email_confirm: true });
  if (createError || !created.user) throw new ApiError(422, "EMAIL_IN_USE", createError?.message);

  const { data: staffUser, error } = await eco()
    .from("admin_users")
    .insert({
      company_id: admin.company_id,
      auth_user_id: created.user.id,
      name,
      email,
      role: "staff",
      permissions: profile ? [] : permissions ?? [],
      profile_id: profile ? profile.id : null,
      active: true,
      sector_id: sectorId || null,
      is_supervisor: isSupervisor ?? false,
      is_manager: isManager ?? false,
    })
    .select("*")
    .single();
  if (error) {
    await db().auth.admin.deleteUser(created.user.id);
    throw new ApiError(500, "DB_ERROR", error.message);
  }
  await logAccess(admin, "member.create", "member", staffUser, { profile: profile?.name ?? null });
  return c.json(mapAdminUser(staffUser, profile));
});

app.patch("/admin/team-members/:id", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const patch = await c.req.json();
  const { data: current } = await eco()
    .from("admin_users")
    .select("*")
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .eq("role", "staff")
    .maybeSingle();
  if (!current) throw new ApiError(404, "NOT_FOUND");

  const row: Record<string, unknown> = {};
  if ("name" in patch) row.name = patch.name;
  // Lista antiga por aba: so vale enquanto a pessoa nao tem perfil.
  if ("permissions" in patch && !current.profile_id) row.permissions = patch.permissions;
  if ("active" in patch) row.active = patch.active;
  if ("sectorId" in patch) row.sector_id = patch.sectorId || null;
  if ("isSupervisor" in patch) row.is_supervisor = patch.isSupervisor;
  if ("isManager" in patch) row.is_manager = patch.isManager;

  // Perfil e ajustes so desta pessoa. Os ajustes ficam sempre relativos ao perfil: so entra em "liberadas" o que o perfil nao tem,
  // e so entra em "bloqueadas" o que o perfil tem. Trocar de perfil limpa o que deixou de fazer sentido.
  const previousProfile = current.profile_id ? await fetchProfile(admin.company_id, current.profile_id) : null;
  let profile = previousProfile;
  let accessChanged = false;
  if ("profileId" in patch) {
    if (!patch.profileId) throw new ApiError(422, "INVALID_INPUT", "Escolha um perfil de acesso.");
    const next = await fetchProfile(admin.company_id, patch.profileId);
    if (!next) throw new ApiError(422, "PROFILE_NOT_FOUND", "Perfil de acesso inexistente.");
    profile = next;
    row.profile_id = next.id;
    row.permissions = [];
    accessChanged = true;
  }
  if ("permissionGrants" in patch || "permissionRevokes" in patch) accessChanged = true;
  if (accessChanged) {
    const base = new Set<string>(profilePermissionList(profile));
    const revokes = sanitizePermissionList("permissionRevokes" in patch ? patch.permissionRevokes : current.permission_revokes).filter((p) => base.has(p));
    const grants = withRequirements(sanitizePermissionList("permissionGrants" in patch ? patch.permissionGrants : current.permission_grants)).filter(
      (p) => !base.has(p) && !revokes.includes(p),
    );
    row.permission_grants = grants;
    row.permission_revokes = revokes;
  }

  if (Object.keys(row).length === 0) return c.json(mapAdminUser(current, previousProfile));
  const { data, error } = await eco()
    .from("admin_users")
    .update(row)
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .eq("role", "staff")
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);

  const sameList = (a: unknown, b: unknown) =>
    JSON.stringify([...((a as string[] | null) ?? [])].sort()) === JSON.stringify([...((b as string[] | null) ?? [])].sort());
  if (row.profile_id && row.profile_id !== current.profile_id) {
    await logAccess(admin, "member.profile", "member", data, { from: previousProfile?.name ?? null, to: profile?.name ?? null });
  }
  if (accessChanged && (!sameList(current.permission_grants, data.permission_grants) || !sameList(current.permission_revokes, data.permission_revokes))) {
    await logAccess(admin, "member.adjust", "member", data, { grants: data.permission_grants, revokes: data.permission_revokes });
  }
  if ("active" in patch && (current.active ?? true) !== (data.active ?? true)) {
    await logAccess(admin, data.active ? "member.activate" : "member.deactivate", "member", data);
  }
  return c.json(mapAdminUser(data, profile));
});

// Setor/cargo — estrutural (não é só rótulo): governa quem vê o quê em
// Atividades (ver GET /admin/activities). Leitura liberada pra qualquer admin
// autenticado da empresa (staff precisa saber os setores existentes pra
// filtrar Atividades, se enxergar mais de um) — só criar/editar/apagar é
// exclusivo do platformAdmin.
app.get("/admin/staff-sectors", async (c) => {
  const admin = await requireAdmin(c);
  const { data, error } = await eco().from("staff_sectors").select("*").eq("company_id", admin.company_id).order("name");
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapStaffSector));
});

app.post("/admin/staff-sectors", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const { name } = await c.req.json();
  if (!name?.trim()) throw new ApiError(422, "INVALID_INPUT", "Nome é obrigatório.");
  const { data, error } = await eco()
    .from("staff_sectors")
    .insert({ company_id: admin.company_id, name: name.trim() })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") throw new ApiError(422, "DUPLICATE_SECTOR", "Já existe um setor com esse nome.");
    throw new ApiError(500, "DB_ERROR", error.message);
  }
  return c.json(mapStaffSector(data));
});

app.patch("/admin/staff-sectors/:id", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const patch = await c.req.json();
  const row: Record<string, unknown> = {};
  if ("name" in patch) row.name = patch.name;
  if ("seesAll" in patch) row.sees_all = patch.seesAll;
  // Perfil sugerido ao cadastrar gente nesse setor (so sugere; quem cadastra pode trocar).
  if ("defaultProfileId" in patch) {
    if (patch.defaultProfileId) {
      const profile = await fetchProfile(admin.company_id, patch.defaultProfileId);
      if (!profile) throw new ApiError(422, "PROFILE_NOT_FOUND", "Perfil de acesso inexistente.");
      row.default_profile_id = profile.id;
    } else {
      row.default_profile_id = null;
    }
  }
  const { data, error } = await eco()
    .from("staff_sectors")
    .update(row)
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") throw new ApiError(422, "DUPLICATE_SECTOR", "Já existe um setor com esse nome.");
    throw new ApiError(500, "DB_ERROR", error.message);
  }
  return c.json(mapStaffSector(data));
});

app.delete("/admin/staff-sectors/:id", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const { error } = await eco().from("staff_sectors").delete().eq("id", c.req.param("id")).eq("company_id", admin.company_id);
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.body(null, 204);
});

// ---------- Admin: perfis de acesso ----------
// Cada empresa tem os seus perfis (Administrador, Vendedor, Financeiro, Atendimento e os que criar). Tudo aqui e so do administrador
// da empresa (Configuracoes). O perfil Administrador e protegido: nao se edita nem se exclui, e sempre tem todas as permissoes.

app.get("/admin/access-profiles", async (c) => {
  const admin = await requirePlatformAdmin(c);
  // Empresa criada antes dos perfis (ou sem nenhum): cria os 4 perfis prontos. Se ja ha perfis, nao faz nada.
  await eco().rpc("seed_default_access_profiles", { p_company_id: admin.company_id });
  const { data, error } = await eco().from("access_profiles").select("*").eq("company_id", admin.company_id).order("sort_order").order("name");
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  const { data: members } = await eco()
    .from("admin_users")
    .select("profile_id")
    .eq("company_id", admin.company_id)
    .eq("role", "staff")
    .not("profile_id", "is", null);
  const counts = new Map<string, number>();
  for (const m of members ?? []) counts.set(m.profile_id as string, (counts.get(m.profile_id as string) ?? 0) + 1);
  return c.json((data ?? []).map((p: Row) => mapAccessProfile(p, counts.get(p.id as string) ?? 0)));
});

app.post("/admin/access-profiles", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const input = await c.req.json();
  const name = String(input.name ?? "").trim().slice(0, 60);
  if (!name) throw new ApiError(422, "INVALID_INPUT", "Dê um nome ao perfil.");
  let permissions: string[] = withRequirements(sanitizePermissionList(input.permissions));
  if (input.copyFromId) {
    const source = await fetchProfile(admin.company_id, input.copyFromId);
    if (!source) throw new ApiError(422, "PROFILE_NOT_FOUND", "Perfil de origem inexistente.");
    permissions = profilePermissionList(source);
  }
  const { data, error } = await eco()
    .from("access_profiles")
    .insert({
      company_id: admin.company_id,
      name,
      description: String(input.description ?? "").trim().slice(0, 200),
      permissions,
      sort_order: 500,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") throw new ApiError(422, "DUPLICATE_PROFILE", "Já existe um perfil com esse nome.");
    throw new ApiError(500, "DB_ERROR", error.message);
  }
  await logAccess(admin, "profile.create", "profile", data, { permissions });
  return c.json(mapAccessProfile(data, 0));
});

app.patch("/admin/access-profiles/:id", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const patch = await c.req.json();
  const existing = await fetchProfile(admin.company_id, c.req.param("id"));
  if (!existing) throw new ApiError(404, "NOT_FOUND");
  if (existing.is_admin) {
    throw new ApiError(422, "PROFILE_PROTECTED", "O perfil Administrador sempre tem todas as permissões e não pode ser alterado.");
  }
  const row: Row = {};
  if ("name" in patch) {
    const name = String(patch.name ?? "").trim().slice(0, 60);
    if (!name) throw new ApiError(422, "INVALID_INPUT", "Dê um nome ao perfil.");
    row.name = name;
  }
  if ("description" in patch) row.description = String(patch.description ?? "").trim().slice(0, 200);
  if ("permissions" in patch) row.permissions = withRequirements(sanitizePermissionList(patch.permissions));
  if (Object.keys(row).length === 0) return c.json(mapAccessProfile(existing, await countProfileMembers(admin.company_id, existing.id)));
  row.updated_at = new Date().toISOString();
  const { data, error } = await eco()
    .from("access_profiles")
    .update(row)
    .eq("id", existing.id as string)
    .eq("company_id", admin.company_id)
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") throw new ApiError(422, "DUPLICATE_PROFILE", "Já existe um perfil com esse nome.");
    throw new ApiError(500, "DB_ERROR", error.message);
  }
  const before = new Set(profilePermissionList(existing));
  const after = new Set(profilePermissionList(data));
  await logAccess(admin, "profile.update", "profile", data, {
    renamedFrom: existing.name !== data.name ? existing.name : undefined,
    added: [...after].filter((p) => !before.has(p)),
    removed: [...before].filter((p) => !after.has(p)),
  });
  return c.json(mapAccessProfile(data, await countProfileMembers(admin.company_id, data.id)));
});

app.delete("/admin/access-profiles/:id", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const existing = await fetchProfile(admin.company_id, c.req.param("id"));
  if (!existing) throw new ApiError(404, "NOT_FOUND");
  if (existing.is_admin) throw new ApiError(422, "PROFILE_PROTECTED", "O perfil Administrador não pode ser excluído.");
  const inUse = await countProfileMembers(admin.company_id, existing.id);
  if (inUse > 0) {
    throw new ApiError(
      422,
      "PROFILE_IN_USE",
      `Este perfil está em uso por ${inUse} ${inUse === 1 ? "pessoa" : "pessoas"}. Troque o perfil delas antes de excluir.`,
    );
  }
  const { error } = await eco().from("access_profiles").delete().eq("id", existing.id as string).eq("company_id", admin.company_id);
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  await logAccess(admin, "profile.delete", "profile", existing);
  return c.body(null, 204);
});

// Historico de mudancas de acesso da empresa (as 100 mais recentes).
app.get("/admin/access-audit", async (c) => {
  const admin = await requirePlatformAdmin(c);
  const { data, error } = await eco()
    .from("access_audit_log")
    .select("*")
    .eq("company_id", admin.company_id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(
    (data ?? []).map((e: Row) => ({
      id: e.id,
      actorName: e.actor_name,
      action: e.action,
      targetType: e.target_type,
      targetName: e.target_name,
      details: e.details ?? {},
      createdAt: e.created_at,
    })),
  );
});

// ---------- Admin: gestão de atividades ----------

function mapActivityClient(r: Record<string, unknown>) {
  return {
    id: r.id,
    customerId: r.customer_id ?? undefined,
    name: r.name,
    phone: r.phone ?? undefined,
    health: r.health,
    healthReason: r.health_reason ?? undefined,
    nextContactAt: r.next_contact_at ?? undefined,
    createdAt: r.created_at,
  };
}

function mapActivityOutcome(r: Record<string, unknown>) {
  return { id: r.id, name: r.name, sortOrder: r.sort_order, active: r.active };
}

function mapActivity(r: Record<string, unknown>) {
  return {
    id: r.id,
    cardNumber: r.card_number,
    clientId: r.client_id,
    title: r.title,
    description: r.description ?? undefined,
    column: r.column,
    priority: r.priority,
    createdByAdminId: r.created_by_admin_id ?? undefined,
    assignedToAdminId: r.assigned_to_admin_id ?? undefined,
    outcomeId: r.outcome_id ?? undefined,
    expectedResolutionAt: r.expected_resolution_at ?? undefined,
    imageUrls: r.image_urls ?? [],
    createdAt: r.created_at,
    completedAt: r.completed_at ?? undefined,
    sourceType: r.source_type ?? undefined,
    sourceRefId: r.source_ref_id ?? undefined,
  };
}

app.get("/admin/activity-clients", async (c) => {
  const admin = await requirePerm(c, "atividades.acessar");
  const { data, error } = await eco().from("activity_clients").select("*").eq("company_id", admin.company_id).order("name");
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapActivityClient));
});

app.post("/admin/activity-clients", async (c) => {
  const admin = await requirePerm(c, "atividades.acessar");
  const input = await c.req.json();
  if (!input.name?.trim()) throw new ApiError(422, "INVALID_INPUT", "Nome é obrigatório.");
  const { data, error } = await eco()
    .from("activity_clients")
    .insert({
      company_id: admin.company_id,
      customer_id: input.customerId ?? null,
      name: input.name.trim(),
      phone: input.phone || null,
    })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapActivityClient(data));
});

app.patch("/admin/activity-clients/:id", async (c) => {
  const admin = await requirePerm(c, "atividades.acessar");
  const patch = await c.req.json();
  const row: Record<string, unknown> = {};
  if ("name" in patch) row.name = patch.name;
  if ("phone" in patch) row.phone = patch.phone || null;
  if ("health" in patch) row.health = patch.health;
  if ("healthReason" in patch) row.health_reason = patch.healthReason || null;
  if ("nextContactAt" in patch) row.next_contact_at = patch.nextContactAt || null;
  const { data, error } = await eco()
    .from("activity_clients")
    .update(row)
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapActivityClient(data));
});

app.get("/admin/activity-outcomes", async (c) => {
  const admin = await requirePerm(c, "atividades.acessar");
  const { data, error } = await eco().from("activity_outcomes").select("*").eq("company_id", admin.company_id).order("sort_order");
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapActivityOutcome));
});

app.post("/admin/activity-outcomes", async (c) => {
  const admin = await requirePerm(c, "atividades.acessar");
  const { name } = await c.req.json();
  if (!name?.trim()) throw new ApiError(422, "INVALID_INPUT", "Nome é obrigatório.");
  const { data: maxRow } = await eco()
    .from("activity_outcomes")
    .select("sort_order")
    .eq("company_id", admin.company_id)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data, error } = await eco()
    .from("activity_outcomes")
    .insert({ company_id: admin.company_id, name: name.trim(), sort_order: (maxRow?.sort_order ?? -1) + 1 })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapActivityOutcome(data));
});

app.patch("/admin/activity-outcomes/:id", async (c) => {
  const admin = await requirePerm(c, "atividades.acessar");
  const patch = await c.req.json();
  const row: Record<string, unknown> = {};
  if ("name" in patch) row.name = patch.name;
  if ("sortOrder" in patch) row.sort_order = patch.sortOrder;
  if ("active" in patch) row.active = patch.active;
  const { data, error } = await eco()
    .from("activity_outcomes")
    .update(row)
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapActivityOutcome(data));
});

app.get("/admin/activities", async (c) => {
  const admin = await requirePerm(c, "atividades.acessar");
  const visibleIds = await visibleAssigneeIds(admin);
  let query = eco().from("activities").select("*").eq("company_id", admin.company_id).order("created_at", { ascending: false });
  if (visibleIds) query = query.in("assigned_to_admin_id", visibleIds);
  const column = c.req.query("column");
  const assignedToAdminId = c.req.query("assignedToAdminId");
  const clientId = c.req.query("clientId");
  const cardNumber = c.req.query("cardNumber");
  if (column) query = query.eq("column", column);
  if (assignedToAdminId) query = query.eq("assigned_to_admin_id", assignedToAdminId);
  if (clientId) query = query.eq("client_id", clientId);
  if (cardNumber) query = query.eq("card_number", Number(cardNumber));
  const { data, error } = await query;
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json((data ?? []).map(mapActivity));
});

app.post("/admin/activities", async (c) => {
  const admin = await requirePerm(c, "atividades.acessar");
  const input = await c.req.json();
    if (!input.title?.trim() || !input.clientId) {
      throw new ApiError(422, "INVALID_INPUT", "Cliente e título são obrigatórios.");
  }
  const { data: cardNumberRow, error: seqError } = await eco().rpc("next_activity_number", { p_company_id: admin.company_id });
  if (seqError) throw new ApiError(500, "DB_ERROR", seqError.message);
  const { data, error } = await eco()
    .from("activities")
    .insert({
      company_id: admin.company_id,
      card_number: cardNumberRow,
      client_id: input.clientId,
      title: input.title.trim(),
      description: input.description || null,
      priority: input.priority ?? "none",
      created_by_admin_id: admin.id,
      assigned_to_admin_id: input.assignedToAdminId || null,
      expected_resolution_at: input.expectedResolutionAt || null,
    })
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapActivity(data));
});

app.patch("/admin/activities/:id", async (c) => {
  const admin = await requirePerm(c, "atividades.acessar");
  const patch = await c.req.json();
  // Mover pra "Concluído" sem dizer o resultado (venda? cobrança resolvida?)
  // deixaria o painel de desempenho sem dado nenhum — por isso outcomeId é
  // obrigatório nesse momento específico, não só uma checagem no frontend.
  if (patch.column === "done" && !patch.outcomeId) {
    throw new ApiError(422, "OUTCOME_REQUIRED", "Escolha o resultado antes de mover pra Concluído.");
  }
  const row: Record<string, unknown> = {};
  if ("title" in patch) row.title = patch.title;
  if ("description" in patch) row.description = patch.description || null;
  if ("assignedToAdminId" in patch) row.assigned_to_admin_id = patch.assignedToAdminId;
  if ("priority" in patch) row.priority = patch.priority;
  if ("imageUrls" in patch) row.image_urls = patch.imageUrls;
  if ("outcomeId" in patch) row.outcome_id = patch.outcomeId || null;
  if ("expectedResolutionAt" in patch) row.expected_resolution_at = patch.expectedResolutionAt || null;
  if ("column" in patch) {
    row.column = patch.column;
    row.completed_at = patch.column === "done" ? new Date().toISOString() : null;
  }
  const { data, error } = await eco()
    .from("activities")
    .update(row)
    .eq("id", c.req.param("id"))
    .eq("company_id", admin.company_id)
    .select("*")
    .single();
  if (error) throw new ApiError(500, "DB_ERROR", error.message);
  return c.json(mapActivity(data));
});

app.post("/admin/activities/photos", async (c) => {
  await requirePerm(c, "atividades.acessar");
  const form = await c.req.formData();
  const file = form.get("file") as File;
  if (!file) throw new ApiError(422, "FILE_REQUIRED");
  const path = `${Date.now()}-${file.name}`;
  const { error } = await db().storage.from("ecommerce-activity-photos").upload(path, file, { contentType: file.type });
  if (error) throw new ApiError(500, "STORAGE_ERROR", error.message);
  const { data } = db().storage.from("ecommerce-activity-photos").getPublicUrl(path);
  return c.json({ url: data.publicUrl });
});

Deno.serve(app.fetch);
