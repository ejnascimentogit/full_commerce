"use client";

import { prepareLogoFile } from "@/lib/prepare-logo";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiClient, cleanCompanyName, formatCNPJ, formatPhone, isValidCNPJ, lookupCnpj, onlyDigits } from "@ecommerce/api-client";
import type { Company, CompanyAdminLogin, CompanyProfile, EcommerceType } from "@ecommerce/types";
import { AdminShell } from "@/components/AdminShell";
import { useAdminAuth } from "@/lib/admin-auth-context";

// O cliente REST só devolve o código do erro (ex: COMPANY_HAS_DATA) — aqui vira texto pra pessoa.
const ERRO_MENSAGEM: Record<string, string> = {
  COMPANY_HAS_DATA:
    'Essa empresa já tem dados cadastrados (clientes, produtos, pedidos etc.) e não pode ser excluída. Para tirá-la do ar sem perder nada, use "Editar domínio" e desmarque "Empresa ativa".',
  COMPANY_PROTECTED: "A empresa 1 (Full-Commerce) não pode ser excluída.",
  COMPANY_NOT_FOUND: "Empresa não encontrada — atualize a página.",
  INVALID_DOCUMENT: "CNPJ inválido. Confira os números.",
  EMAIL_IN_USE: "Esse e-mail já tem um login. Use outro e-mail ou, se for desta empresa, use Redefinir senha.",
  ALREADY_ADMIN_HERE: "Esse e-mail já é administrador desta empresa.",
  ALREADY_ADMIN_ELSEWHERE: "Esse e-mail já é administrador de outra empresa. Hoje um login administra uma empresa só: use outro e-mail.",
  SHARED_LOGIN: "Esse login é compartilhado com outros sistemas, então a senha não pode ser trocada por aqui (trocaria nos outros também). A pessoa deve usar \"Esqueci minha senha\" na tela de login.",
  WEAK_PASSWORD: "A senha 123456 foi recusada pelo Supabase (considerada fraca). Me avise para ajustar.",
  INVALID_FILE: "Envie um arquivo de imagem (PNG, JPG ou SVG).",
  INVALID_INPUT: "Confira os dados informados (nome e identificador são obrigatórios).",
  DB_ERROR: "Não foi possível salvar — o identificador (slug) pode já estar em uso por outra empresa.",
};

function mensagemDeErro(e: unknown): string {
  const codigo = e instanceof Error ? e.message : "";
  return ERRO_MENSAGEM[codigo] ?? "Não foi possível concluir a operação. Tente novamente.";
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export default function EmpresasPage() {
  const { user } = useAdminAuth();
  const router = useRouter();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editingData, setEditingData] = useState<Company | null>(null);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);

  useEffect(() => {
    if (user && !user.isPlatformOwner) router.replace("/");
  }, [user, router]);

  function refresh() {
    apiClient.getCompanies().then(setCompanies);
  }

  useEffect(refresh, []);

  async function handleDelete(company: Company) {
    const ok = window.confirm(
      `Excluir a empresa "${company.name}" (filial ${company.branchCode})?\n\nSó é possível excluir empresa que ainda não tem nenhum dado (clientes, produtos, pedidos...). Essa ação não pode ser desfeita.`,
    );
    if (!ok) return;
    try {
      await apiClient.deleteCompany(company.id);
      refresh();
    } catch (e) {
      alert(mensagemDeErro(e));
    }
  }

  async function handlePublish(company: Company) {
    const ok = window.confirm(
      `Publicar a loja e o admin de "${company.name}" na Cloudflare?\n\nLeva alguns minutos. Se a empresa já tem sites publicados à mão com esses nomes (ex: sites antigos criados à mão), eles serão substituídos pela versão atual do sistema.`,
    );
    if (!ok) return;
    try {
      const r = await apiClient.deployCompany(company.id);
      if (r.dispatched) {
        alert(`Publicação iniciada (leva uns 5 minutos).\n\nLoja: ${r.storeUrl}\nAdmin: ${r.adminUrl}`);
        refresh();
      } else {
        alert(`Os endereços foram definidos, mas a publicação não foi iniciada (${r.reason}).\n\nLoja: ${r.storeUrl}\nAdmin: ${r.adminUrl}`);
        refresh();
      }
    } catch (e) {
      alert(mensagemDeErro(e));
    }
  }

  if (!user?.isPlatformOwner) return null;

  return (
    <AdminShell>
      <div className="flex items-center justify-between mb-2">
        <h1 className="text-2xl font-bold text-slate-900">Empresas</h1>
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          className="bg-brand-600 text-white font-semibold rounded-md px-4 py-2 text-sm hover:bg-brand-700"
        >
          + Nova empresa
        </button>
      </div>
      <p className="text-sm text-slate-500 mb-6">
        Cada empresa tem seus próprios produtos, fornecedores, clientes e configurações — totalmente isolados das outras.
        Só quem entra pela empresa 1 vê e altera o cadastro das empresas.
      </p>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
            <tr>
              <th className="text-left px-4 py-2.5">Filial</th>
              <th className="text-left px-4 py-2.5">Tipo</th>
              <th className="text-left px-4 py-2.5">Domínio (loja)</th>
              <th className="text-left px-4 py-2.5">Domínio (admin)</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-left px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {companies.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-2.5 font-medium text-slate-900">
                  <span className="inline-block min-w-6 text-center font-mono text-xs bg-slate-100 text-slate-600 rounded px-1.5 py-0.5 mr-2">
                    {c.branchCode ?? "—"}
                  </span>
                  {c.name}
                  {c.profile?.cnpj && <span className="block text-xs font-normal text-slate-400 pl-9">CNPJ {c.profile.cnpj}</span>}
                </td>
                <td className="px-4 py-2.5">
                  <span className={`text-xs px-2 py-0.5 rounded-full ${c.ecommerceType === "televendas" ? "bg-purple-100 text-purple-700" : "bg-slate-100 text-slate-600"}`}>
                    {c.ecommerceType === "televendas" ? "Televendas" : "Multi-fornecedor"}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-slate-500">{c.domain ?? <span className="text-amber-600">não configurado</span>}</td>
                <td className="px-4 py-2.5 text-slate-500">{c.adminDomain ?? <span className="text-amber-600">não configurado</span>}</td>
                <td className="px-4 py-2.5">
                  <span className={`text-xs px-2 py-0.5 rounded-full ${c.active ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-500"}`}>
                    {c.active ? "Ativa" : "Inativa"}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-4">
                  <button type="button" onClick={() => setEditingData(c)} className="text-xs font-semibold text-brand-600 hover:text-brand-700">
                    Dados
                  </button>
                  <button type="button" onClick={() => setEditingCompany(c)} className="text-xs font-semibold text-brand-600 hover:text-brand-700">
                    Editar domínio
                  </button>
                  {c.branchCode !== 1 && (
                    <button type="button" onClick={() => handlePublish(c)} className="text-xs font-semibold text-brand-600 hover:text-brand-700">
                      Publicar sites
                    </button>
                  )}
                  {c.branchCode !== 1 && (
                    <button type="button" onClick={() => handleDelete(c)} className="text-xs font-semibold text-red-600 hover:text-red-700">
                      Excluir
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {formOpen && (
        <CompanyFormModal
          company={null}
          onClose={() => setFormOpen(false)}
          onSaved={() => {
            setFormOpen(false);
            refresh();
          }}
        />
      )}

      {editingData && (
        <CompanyFormModal
          company={editingData}
          onLogoChanged={refresh}
          onClose={() => setEditingData(null)}
          onSaved={() => {
            setEditingData(null);
            refresh();
          }}
        />
      )}

      {editingCompany && (
        <EditCompanyModal
          company={editingCompany}
          onClose={() => setEditingCompany(null)}
          onSaved={() => {
            setEditingCompany(null);
            refresh();
          }}
        />
      )}
    </AdminShell>
  );
}

const inputClass = "w-full border border-slate-300 rounded-md px-3 py-2 text-sm";

// Link de acesso (loja ou admin) com botões Abrir e Copiar. O domínio é guardado sem "https://"; aqui vira link completo.
function AccessLink({ label, host }: { label: string; host?: string }) {
  const [copied, setCopied] = useState(false);
  const url = host ? `https://${host.replace(/^https?:\/\//, "")}` : "";
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copie o endereço:", url);
    }
  }
  return (
    <div>
      <label className="block text-sm font-medium text-slate-700 mb-1">{label}</label>
      {url ? (
        <div className="flex items-center gap-3">
          <a href={url} target="_blank" rel="noopener noreferrer" className="text-sm font-mono text-brand-600 hover:text-brand-700 underline break-all flex-1">
            {url}
          </a>
          <button type="button" onClick={copy} className="text-xs font-semibold text-brand-600 hover:text-brand-700 whitespace-nowrap">
            {copied ? "Copiado ✓" : "Copiar"}
          </button>
        </div>
      ) : (
        <p className="text-sm text-amber-600">Endereço ainda não configurado.</p>
      )}
    </div>
  );
}

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-slate-700 mb-1">{label}</label>
      {children}
    </div>
  );
}

interface FormState {
  name: string;
  slug: string;
  ecommerceType: EcommerceType;
  legalName: string;
  tradeName: string;
  cnpj: string;
  stateRegistration: string;
  email: string;
  phone: string;
  responsibleName: string;
  responsiblePhone: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  adminEmail: string;
  supportAdminEmail: string;
}

function toForm(company: Company | null): FormState {
  const p = company?.profile ?? {};
  const a = p.address ?? {};
  return {
    name: company?.name ?? "",
    slug: company?.slug ?? "",
    ecommerceType: company?.ecommerceType ?? "wholesale",
    legalName: p.legalName ?? "",
    tradeName: p.tradeName ?? "",
    cnpj: formatCNPJ(p.cnpj ?? ""),
    stateRegistration: p.stateRegistration ?? "",
    email: p.email ?? "",
    phone: p.phone ?? "",
    responsibleName: p.responsibleName ?? "",
    responsiblePhone: p.responsiblePhone ?? "",
    zipCode: a.zipCode ?? "",
    street: a.street ?? "",
    number: a.number ?? "",
    complement: a.complement ?? "",
    neighborhood: a.neighborhood ?? "",
    city: a.city ?? "",
    state: a.state ?? "",
    adminEmail: p.adminEmail ?? "",
    supportAdminEmail: p.supportAdminEmail ?? suggestEmail("adm", company?.name ?? ""),
  };
}

function toProfile(f: FormState): CompanyProfile {
  return {
    legalName: f.legalName,
    tradeName: f.tradeName,
    cnpj: f.cnpj,
    stateRegistration: f.stateRegistration,
    email: f.email,
    phone: f.phone,
    responsibleName: f.responsibleName,
    responsiblePhone: f.responsiblePhone,
    adminEmail: f.adminEmail,
    supportAdminEmail: f.supportAdminEmail,
    address: {
      zipCode: f.zipCode,
      street: f.street,
      number: f.number,
      complement: f.complement,
      neighborhood: f.neighborhood,
      city: f.city,
      state: f.state,
    },
  };
}

// Sugestão de e-mail de acesso: prefixo + primeira palavra do nome da empresa, sem acento/espaço (ex: adm_almir@...).
function suggestEmail(prefix: string, companyName: string): string {
  const first = companyName.trim().split(/\s+/)[0] ?? "";
  const clean = slugify(first).replace(/-/g, "");
  return clean ? `${prefix}_${clean}@fullcommerce.com.br` : "";
}

// Cadastro completo da empresa: serve pra criar (company = null) e pra editar os dados de uma já existente.
function CompanyFormModal({
  company,
  onClose,
  onSaved,
  onLogoChanged,
}: {
  company: Company | null;
  onClose: () => void;
  onSaved: () => void;
  onLogoChanged?: () => void;
}) {
  const isEdit = company !== null;
  const [form, setForm] = useState<FormState>(() => toForm(company));
  const [saving, setSaving] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | undefined>(company?.logoUrl);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [admins, setAdmins] = useState<CompanyAdminLogin[]>([]);
  const [emailsEdited, setEmailsEdited] = useState(false);
  const [busyLogin, setBusyLogin] = useState(false);
  const [cnpjMsg, setCnpjMsg] = useState<{ kind: "info" | "ok" | "warn" | "erro"; text: string } | null>(null);

  useEffect(() => {
    if (!company) return;
    apiClient
      .getCompanyAdmins(company.id)
      .then(setAdmins)
      .catch(() => setAdmins([]));
  }, [company]);

  function loginFor(email: string) {
    const alvo = email.trim().toLowerCase();
    return alvo ? admins.find((a) => a.email.toLowerCase() === alvo) : undefined;
  }

  async function handleCreateLogin(kind: "company" | "support") {
    if (!company) return;
    const email = (kind === "company" ? form.adminEmail : form.supportAdminEmail).trim();
    setBusyLogin(true);
    try {
      const login = await apiClient.createCompanyAdmin(company.id, { kind, email });
      setAdmins(await apiClient.getCompanyAdmins(company.id));
      alert(
        login.sharedLogin
          ? `Login ligado: ${email}\nEsse e-mail já tinha conta em outro sistema nosso, então ela entra com a senha que já usa lá (a senha não foi alterada). Se esquecer, use "Esqueci minha senha" na tela de login.`
          : `Login criado: ${email}\nSenha inicial: 123456 (a pessoa pode trocar depois).`,
      );
    } catch (err) {
      alert(mensagemDeErro(err));
    } finally {
      setBusyLogin(false);
    }
  }

  async function handleResetLogin(admin: CompanyAdminLogin) {
    if (!company) return;
    if (admin.sharedLogin) {
      alert(mensagemDeErro(new Error("SHARED_LOGIN")));
      return;
    }
    if (!window.confirm(`Voltar a senha de ${admin.email} para 123456?`)) return;
    setBusyLogin(true);
    try {
      await apiClient.resetCompanyAdminPassword(company.id, admin.id);
      alert("Pronto: a senha voltou para 123456.");
    } catch (err) {
      alert(mensagemDeErro(err));
    } finally {
      setBusyLogin(false);
    }
  }

  // A logo é aplicada na hora (não espera o "Salvar dados") — vai direto pra loja daquela empresa.
  async function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const input = e.target;
    if (!file || !company) return;
    setUploadingLogo(true);
    try {
      setLogoUrl(await apiClient.uploadCompanyLogo(company.id, await prepareLogoFile(file)));
      onLogoChanged?.();
    } catch (err) {
      alert(mensagemDeErro(err));
    } finally {
      setUploadingLogo(false);
      input.value = "";
    }
  }

  function set<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  // Ao completar um CNPJ válido, busca os dados abertos da Receita (BrasilAPI) e preenche o cadastro.
  // Só preenche campo vazio, para nunca apagar o que a pessoa já digitou; o que veio da Receita pode ser corrigido na tela.
  async function handleCnpjChange(raw: string) {
    const formatted = formatCNPJ(raw);
    set("cnpj", formatted);
    const digits = onlyDigits(formatted);
    if (digits.length < 14) return setCnpjMsg(null);
    if (!isValidCNPJ(digits)) return setCnpjMsg({ kind: "erro", text: "CNPJ inválido. Confira os números." });
    setCnpjMsg({ kind: "info", text: "Buscando dados na Receita Federal..." });
    const d = await lookupCnpj(digits);
    if (!d) return setCnpjMsg({ kind: "warn", text: "Não achei esse CNPJ na consulta pública. Preencha os dados à mão." });
    setForm((prev) => {
      const keep = (cur: string, novo: string) => (cur.trim() ? cur : novo);
      const display = d.tradeName || cleanCompanyName(d.legalName);
      const name = keep(prev.name, display);
      return {
        ...prev,
        name,
        slug: isEdit || prev.name.trim() ? prev.slug : slugify(name),
        legalName: keep(prev.legalName, d.legalName),
        tradeName: keep(prev.tradeName, d.tradeName),
        email: keep(prev.email, d.email),
        adminEmail: keep(prev.adminEmail, d.email),
        phone: keep(prev.phone, d.phone ? formatPhone(d.phone) : ""),
        zipCode: keep(prev.zipCode, d.zipCode ? d.zipCode.replace(/(\d{5})(\d)/, "$1-$2") : ""),
        street: keep(prev.street, d.street),
        number: keep(prev.number, d.number),
        complement: keep(prev.complement, d.complement),
        neighborhood: keep(prev.neighborhood, d.neighborhood),
        city: keep(prev.city, d.city),
        state: keep(prev.state, d.state),
      };
    });
    const inativa = d.status && d.status.toUpperCase() !== "ATIVA";
    const aviso = d.zipFromAddress ? " O CEP foi achado pelo endereço: confira." : d.addressFromZip ? " A rua foi completada pelo CEP: confira." : "";
    setCnpjMsg(
      inativa
        ? { kind: "warn", text: `Dados preenchidos, mas a situação na Receita é "${d.status}". Confira antes de salvar.${aviso}` }
        : { kind: aviso ? "warn" : "ok", text: `Dados preenchidos pela Receita Federal.${aviso} Confira e complete (a inscrição estadual não vem da consulta).` },
    );
  }

  function handleNameChange(value: string) {
    setForm((prev) => ({
      ...prev,
      name: value,
      slug: isEdit ? prev.slug : slugify(value),
      supportAdminEmail: isEdit || emailsEdited ? prev.supportAdminEmail : suggestEmail("adm", value),
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const profile = toProfile(form);
      if (company) {
        await apiClient.updateCompany(company.id, { name: form.name.trim(), profile });
      } else {
        const created = await apiClient.createCompany({ name: form.name.trim(), slug: form.slug.trim(), ecommerceType: form.ecommerceType, profile });
        const falhas: string[] = [];
        for (const [kind, email] of [
          ["company", form.adminEmail],
          ["support", form.supportAdminEmail],
        ] as const) {
          if (!email.trim()) continue;
          try {
            await apiClient.createCompanyAdmin(created.id, { kind, email: email.trim() });
          } catch (err) {
            falhas.push(`${email.trim()}: ${mensagemDeErro(err)}`);
          }
        }
        const avisos: string[] = [];
        if (created.deployStatus === "dispatched") {
          avisos.push("A loja e o admin da empresa estão sendo publicados (leva uns 5 minutos).");
        } else if (created.deployStatus) {
          avisos.push(`Os sites ainda não foram publicados automaticamente (${created.deployStatus}). Depois de configurar o GitHub, use o botão Publicar sites.`);
        }
        if (falhas.length > 0) {
          avisos.push(`Nem todos os logins foram criados:\n${falhas.join("\n")}\nAbra Dados para tentar de novo.`);
        }
        if (avisos.length > 0) alert(avisos.join("\n\n"));
      }
      onSaved();
    } catch (err) {
      alert(mensagemDeErro(err));
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-lg p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-5"
      >
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            {isEdit ? `Dados da empresa — filial ${company.branchCode}` : "Nova empresa"}
          </h2>
          {!isEdit && (
            <p className="text-xs text-slate-500 mt-1">
              O código da filial é gerado sozinho (o próximo número livre). O domínio da loja/admin é configurado depois, em "Editar
              domínio", quando o cliente tiver o domínio próprio pronto.
            </p>
          )}
        </div>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Identificação</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Nome da empresa *">
              <input required value={form.name} onChange={(e) => handleNameChange(e.target.value)} placeholder="Ex: EGR Atacadista" className={inputClass} />
            </Field>
            <Field label="Identificador interno (slug) *">
              <input
                required
                disabled={isEdit}
                value={form.slug}
                onChange={(e) => set("slug", e.target.value)}
                className={`${inputClass} font-mono disabled:bg-slate-50 disabled:text-slate-500`}
              />
            </Field>
            <Field label="Razão social">
              <input value={form.legalName} onChange={(e) => set("legalName", e.target.value)} className={inputClass} />
            </Field>
            <Field label="Nome fantasia">
              <input value={form.tradeName} onChange={(e) => set("tradeName", e.target.value)} className={inputClass} />
            </Field>
            <Field label="CNPJ">
              <input value={form.cnpj} onChange={(e) => void handleCnpjChange(e.target.value)} placeholder="00.000.000/0000-00" inputMode="numeric" className={inputClass} />
              {cnpjMsg && (
                <p
                  className={`text-xs mt-1 ${cnpjMsg.kind === "ok" ? "text-emerald-600" : cnpjMsg.kind === "erro" ? "text-red-600" : cnpjMsg.kind === "warn" ? "text-amber-600" : "text-slate-500"}`}
                >
                  {cnpjMsg.text}
                </p>
              )}
            </Field>
            <Field label="Inscrição estadual">
              <input value={form.stateRegistration} onChange={(e) => set("stateRegistration", e.target.value)} className={inputClass} />
            </Field>
          </div>
          <Field label="Tipo de e-commerce">
            <select
              disabled={isEdit}
              value={form.ecommerceType}
              onChange={(e) => set("ecommerceType", e.target.value as EcommerceType)}
              className={`${inputClass} bg-white disabled:bg-slate-50 disabled:text-slate-500`}
            >
              <option value="wholesale">Multi-fornecedor (padrão) — atacado B2B, como a EGR Atacadista</option>
              <option value="televendas">Televendas — varejo B2C com crediário próprio</option>
            </select>
            <p className="text-xs text-slate-500 mt-1">
              Não pode ser trocado depois de criar a empresa — define quais telas do admin e qual loja essa empresa usa.
            </p>
          </Field>
        </section>

        {isEdit && company && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Endereços de acesso</h3>
            <AccessLink label="Loja (clientes compram aqui)" host={company.domain} />
            <AccessLink label="Admin (quem administra a loja entra aqui)" host={company.adminDomain} />
            <p className="text-xs text-slate-500">
              Para mudar o endereço (por exemplo, para um domínio próprio), use "Editar domínio" na lista de empresas.
            </p>
          </section>
        )}

        {isEdit && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Logo da loja</h3>
            <div className="flex items-center gap-4">
              <div className="h-16 w-32 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="Logo da empresa" className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className="text-xs text-slate-400">Sem logo</span>
                )}
              </div>
              <label className="cursor-pointer text-sm font-semibold text-brand-600 hover:text-brand-700">
                {uploadingLogo ? "Enviando..." : logoUrl ? "Trocar logo" : "Enviar logo"}
                <input type="file" accept="image/*" className="hidden" disabled={uploadingLogo} onChange={handleLogoChange} />
              </label>
            </div>
            <p className="text-xs text-slate-500">
              PNG, JPG ou SVG. A logo vale na hora para a loja dessa empresa — não precisa clicar em "Salvar dados".
            </p>
          </section>
        )}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Contato e responsável</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="E-mail da empresa">
              <input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} className={inputClass} />
            </Field>
            <Field label="Telefone da empresa">
              <input value={form.phone} onChange={(e) => set("phone", formatPhone(e.target.value))} placeholder="(00) 0000-0000" className={inputClass} />
            </Field>
            <Field label="Nome do responsável">
              <input value={form.responsibleName} onChange={(e) => set("responsibleName", e.target.value)} className={inputClass} />
            </Field>
            <Field label="Telefone / WhatsApp do responsável">
              <input value={form.responsiblePhone} onChange={(e) => set("responsiblePhone", formatPhone(e.target.value))} placeholder="(00) 00000-0000" className={inputClass} />
            </Field>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Endereço</h3>
          <div className="grid sm:grid-cols-6 gap-4">
            <Field label="CEP" className="sm:col-span-2">
              <input value={form.zipCode} onChange={(e) => set("zipCode", e.target.value)} placeholder="00000-000" className={inputClass} />
            </Field>
            <Field label="Rua" className="sm:col-span-3">
              <input value={form.street} onChange={(e) => set("street", e.target.value)} className={inputClass} />
            </Field>
            <Field label="Número" className="sm:col-span-1">
              <input value={form.number} onChange={(e) => set("number", e.target.value)} className={inputClass} />
            </Field>
            <Field label="Complemento" className="sm:col-span-2">
              <input value={form.complement} onChange={(e) => set("complement", e.target.value)} className={inputClass} />
            </Field>
            <Field label="Bairro" className="sm:col-span-2">
              <input value={form.neighborhood} onChange={(e) => set("neighborhood", e.target.value)} className={inputClass} />
            </Field>
            <Field label="Cidade" className="sm:col-span-1">
              <input value={form.city} onChange={(e) => set("city", e.target.value)} className={inputClass} />
            </Field>
            <Field label="UF" className="sm:col-span-1">
              <input maxLength={2} value={form.state} onChange={(e) => set("state", e.target.value.toUpperCase())} className={inputClass} />
            </Field>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Acessos de administrador</h3>
          <AdminLoginField
            label="Administrador da empresa (e-mail do cliente, que administra a loja)"
            placeholder="e-mail real do cliente"
            email={form.adminEmail}
            onEmailChange={(value) => {
              set("adminEmail", value);
            }}
            existing={loginFor(form.adminEmail)}
            canManage={isEdit}
            busy={busyLogin}
            onCreate={() => handleCreateLogin("company")}
            onReset={() => {
              const login = loginFor(form.adminEmail);
              if (login) handleResetLogin(login);
            }}
          />
          <AdminLoginField
            label="Administrador Full-Commerce (suporte desta empresa)"
            placeholder="adm_empresa@fullcommerce.com.br"
            email={form.supportAdminEmail}
            onEmailChange={(value) => {
              setEmailsEdited(true);
              set("supportAdminEmail", value);
            }}
            existing={loginFor(form.supportAdminEmail)}
            canManage={isEdit}
            busy={busyLogin}
            onCreate={() => handleCreateLogin("support")}
            onReset={() => {
              const login = loginFor(form.supportAdminEmail);
              if (login) handleResetLogin(login);
            }}
          />
          <p className="text-xs text-slate-500">
            O administrador da empresa usa o e-mail real do cliente; o domínio @fullcommerce.com.br é só do suporte Full-Commerce. Senha inicial dos dois logins: <strong>123456</strong> — cada pessoa troca depois, se precisar.{" "}
            {isEdit
              ? "Ajuste o e-mail se quiser e clique em Criar login (o e-mail também é guardado ao salvar os dados)."
              : "Os logins são criados junto com a empresa, usando os e-mails acima."}
          </p>
        </section>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-900">
            Cancelar
          </button>
          <button type="submit" disabled={saving} className="bg-brand-600 text-white font-semibold rounded-md px-4 py-2 text-sm hover:bg-brand-700 disabled:opacity-50">
            {saving ? "Salvando..." : isEdit ? "Salvar dados" : "Criar empresa"}
          </button>
        </div>
      </form>
    </div>
  );
}

function EditCompanyModal({ company, onClose, onSaved }: { company: Company; onClose: () => void; onSaved: () => void }) {
  const [domain, setDomain] = useState(company.domain ?? "");
  const [adminDomain, setAdminDomain] = useState(company.adminDomain ?? "");
  const [active, setActive] = useState(company.active);
  const [saving, setSaving] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    await apiClient.updateCompany(company.id, { domain: domain.trim(), adminDomain: adminDomain.trim(), active });
    setSaving(false);
    onSaved();
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4" onClick={onClose}>
      <form onSubmit={handleSave} onClick={(e) => e.stopPropagation()} className="bg-white rounded-lg p-6 w-full max-w-md space-y-4">
        <h2 className="text-lg font-bold text-slate-900">Domínio — {company.name}</h2>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Domínio da loja</label>
          <input
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="ex: egratacadista.com.br"
            className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm font-mono"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Domínio do admin</label>
          <input
            value={adminDomain}
            onChange={(e) => setAdminDomain(e.target.value)}
            placeholder="ex: admin.egratacadista.com.br"
            className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm font-mono"
          />
        </div>
        <p className="text-xs text-slate-500">
          Sem o "https://", só o host. Precisa apontar de verdade pro Worker no Cloudflare pra funcionar — isso aqui só ensina
          o backend a reconhecer o domínio.
        </p>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Empresa ativa
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-900">
            Cancelar
          </button>
          <button type="submit" disabled={saving} className="bg-brand-600 text-white font-semibold rounded-md px-4 py-2 text-sm hover:bg-brand-700 disabled:opacity-50">
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </form>
    </div>
  );
}

function AdminLoginField({
  label,
  placeholder,
  email,
  onEmailChange,
  existing,
  canManage,
  busy,
  onCreate,
  onReset,
}: {
  label: string;
  placeholder: string;
  email: string;
  onEmailChange: (value: string) => void;
  existing: CompanyAdminLogin | undefined;
  canManage: boolean;
  busy: boolean;
  onCreate: () => void;
  onReset: () => void;
}) {
  return (
    <div className="space-y-1">
      <label className="block text-sm font-medium text-slate-700">{label}</label>
      <div className="flex items-center gap-2">
        <input
          type="email"
          value={email}
          onChange={(e) => onEmailChange(e.target.value)}
          placeholder={placeholder}
          className={`${inputClass} flex-1`}
        />
        {canManage &&
          (existing ? (
            <>
              <span className="text-xs px-2 py-1 rounded-full bg-green-100 text-green-700 whitespace-nowrap">Login criado</span>
              <button
                type="button"
                onClick={onReset}
                disabled={busy}
                className="text-xs font-semibold text-brand-600 hover:text-brand-700 whitespace-nowrap disabled:opacity-50"
              >
                Redefinir senha
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onCreate}
              disabled={busy || !email.trim()}
              className="text-xs font-semibold text-brand-600 hover:text-brand-700 whitespace-nowrap disabled:opacity-50"
            >
              Criar login
            </button>
          ))}
      </div>
    </div>
  );
}
