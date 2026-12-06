"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { PermissionKey } from "@ecommerce/types";
import { userCanAny } from "@ecommerce/api-client";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { useStoreBrand } from "@/lib/use-store-brand";
import { AppearanceControl } from "@/components/AppearanceControl";

// Sem domínio próprio ainda (pendência conhecida) — quando tiver, só trocar aqui.
const STOREFRONT_URL = "https://fullcommerce-storefront.ejnascimento1.workers.dev";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  platformOnly?: boolean;
  ownerOnly?: boolean;
  // O item aparece se a pessoa da equipe tem pelo menos uma destas permissoes (perfil + ajustes). Sem lista: aparece pra todos.
  permissionAny?: PermissionKey[];
  // Rotas que também deixam o item "ativo" no menu (telas de detalhe que continuam fora da pasta do item).
  alsoActiveOn?: string[];
  // Grupo (menu com sub-menu): o item só abre/fecha os filhos; aparece se pelo menos um filho for permitido.
  children?: NavItem[];
}

const NAV: NavItem[] = [
  { href: "/", label: "Dashboard", icon: "📊" },
  { href: "/produtos", label: "Produtos", icon: "📦", permissionAny: ["produtos.ver"] },
  {
    href: "/comercial",
    label: "Comercial",
    icon: "💼",
    children: [
      // Vendas = Pedidos + Orcamentos + Perdidos (abas): aparece se a pessoa pode ver qualquer um dos tres; a tela mostra so as abas permitidas.
      { href: "/comercial/vendas", label: "Vendas", icon: "🧾", permissionAny: ["pedidos.ver", "orcamentos.ver", "perdidos.ver"], alsoActiveOn: ["/pedidos", "/orcamentos", "/perdidos"] },
      { href: "/comercial/promocoes", label: "Promoções", icon: "🏷️", permissionAny: ["promocoes.ver"] },
      { href: "/comercial/atividades", label: "Atividades", icon: "📋", platformOnly: true, permissionAny: ["atividades.acessar"] },
      { href: "/comercial/mensagens", label: "Mensagens", icon: "💬", platformOnly: true },
    ],
  },
  // Logística: do pedido liberado à entrega e o estoque. Abas reservadas (em construção) enquanto definimos o conteúdo;
  // por enquanto só a plataforma vê. As permissões próprias (estoquista, faturista...) entram com cada tela.
  {
    href: "/logistica/separacao",
    label: "Logística",
    icon: "🚚",
    children: [
      { href: "/logistica/separacao", label: "Separação", icon: "📦", platformOnly: true },
      { href: "/logistica/faturamento", label: "Faturamento", icon: "🧾", platformOnly: true },
      { href: "/logistica/transporte", label: "Transporte", icon: "🚛", platformOnly: true },
      { href: "/logistica/devolucao", label: "Devolução", icon: "↩️", platformOnly: true },
      { href: "/logistica/entrada", label: "Entrada de mercadoria", icon: "📥", platformOnly: true },
      { href: "/logistica/estoque", label: "Controle de estoque", icon: "📊", platformOnly: true },
    ],
  },
  // Marketing: Instagram e redes sociais. Aba reservada (em construção), por enquanto só a plataforma vê.
  { href: "/marketing", label: "Marketing", icon: "📣", platformOnly: true },
  // Força de vendas: o que é da equipe de rua (gerente -> supervisor -> vendedor), separado do Comercial pra poder ser
  // liberado sozinho por perfil. Os endereços continuam em /comercial/... (links antigos seguem funcionando).
  {
    href: "/comercial/portal-vendas",
    label: "Força de vendas",
    icon: "🧭",
    children: [
      {
        href: "/comercial/portal-vendas",
        label: "Portal de vendas",
        icon: "📈",
        permissionAny: ["pedidos.autorizar", "pedidos.ver", "pedidos.criar"],
        alsoActiveOn: ["/comercial/autorizacoes"],
      },
      { href: "/comercial/area-vendas", label: "Área de vendas", icon: "👥", platformOnly: true },
    ],
  },
  { href: "/clientes", label: "Clientes", icon: "👥", platformOnly: true, permissionAny: ["clientes.ver"] },
  { href: "/financeiro", label: "Financeiro", icon: "💰", platformOnly: true, permissionAny: ["financeiro.ver"] },
  { href: "/departamentos", label: "Departamentos", icon: "🗂️", platformOnly: true, permissionAny: ["departamentos.gerenciar"] },
  { href: "/fornecedores", label: "Fornecedores", icon: "🏭", platformOnly: true, permissionAny: ["fornecedores.gerenciar"] },
  { href: "/empresas", label: "Empresas", icon: "🏢", ownerOnly: true },
  { href: "/ajuda", label: "Ajuda", icon: "❓" },
];

// "v.2026.12.06.3" -> "Publicação nº 3 do dia 06/12/2026" (dica ao passar o mouse na versão do menu).
function versionTooltip(version?: string): string {
  const m = version?.match(/^v\.(\d{4})\.(\d{2})\.(\d{2})(?:\.(\d+))?$/);
  if (!m) return "Versão do painel";
  const date = `${m[3]}/${m[2]}/${m[1]}`;
  return m[4] ? `Publicação nº ${m[4]} do dia ${date}` : `Publicação do dia ${date}`;
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAdminAuth();
  const router = useRouter();
  const pathname = usePathname();
  const brand = useStoreBrand("admin");
  // Cada empresa tem a loja no mesmo padrao do admin (<nome>-admin -> <nome>-storefront); fora do padrao usa o endereco fixo.
  const [storefrontUrl, setStorefrontUrl] = useState(STOREFRONT_URL);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  // Celular: o menu lateral vira uma gaveta que abre pelo botão ☰ e fecha ao trocar de tela.
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    const host = window.location.hostname;
    if (host.includes("-admin.")) setStorefrontUrl(`https://${host.replace("-admin.", "-storefront.")}`);
  }, []);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const canSee = (item: NavItem): boolean => {
    if (!user) return false;
    if (item.ownerOnly) return !!user.isPlatformOwner;
    if (user.role === "staff") {
      // Configurações/Empresas nunca são concedíveis a staff, mesmo sem permissionKey.
      if (item.platformOnly && !item.permissionAny) return false;
      if (!item.permissionAny) return true; // Dashboard, Ajuda: sempre visiveis
      return userCanAny(user, item.permissionAny);
    }
    if (item.platformOnly) return user.role === "platformAdmin";
    return true;
  };

  // Grupo sem nenhum filho permitido some; com filhos, o href do grupo vira o do primeiro filho (usado no redirecionamento do staff).
  const visibleNav: NavItem[] = user
    ? NAV.flatMap((item): NavItem[] => {
        if (!item.children) return canSee(item) ? [item] : [];
        const children = item.children.filter(canSee);
        return children.length > 0 ? [{ ...item, href: children[0].href, children }] : [];
      })
    : [];

  const isActive = (item: NavItem) =>
    [item.href, ...(item.alsoActiveOn ?? [])].some((p) => (p === "/" ? pathname === "/" : pathname === p || pathname.startsWith(`${p}/`)));

  // Dashboard mostra faturamento/pedidos da empresa toda — staff sem permissão de
  // "pedidos" não consegue nem carregar essa tela (backend recusa), então manda
  // direto pra primeira seção que a pessoa realmente pode acessar.
  useEffect(() => {
    if (loading || !user || user.role !== "staff" || pathname !== "/") return;
    if (!userCanAny(user, ["pedidos.ver"])) {
      const fallback = visibleNav.find((item) => item.href !== "/")?.href ?? "/ajuda";
      router.replace(fallback);
    }
  }, [loading, user, pathname, router, visibleNav]);

  if (loading || !user) {
    return <div className="min-h-screen flex items-center justify-center text-slate-500">Carregando...</div>;
  }

  return (
    // h-screen (não min-h-screen) de propósito: <main> abaixo precisa de uma altura
    // travada pro overflow-auto dele virar um scroll de verdade, em vez de deixar a
    // página inteira crescer e quem rola ser o documento — isso não só fazia o menu
    // lateral rolar junto (sem ninguém notar em telas curtas), como quebrava o
    // "position: sticky" de qualquer coisa dentro do <main> (o navegador só sabe
    // recalcular a posição sticky quando o próprio ancestral com overflow rola).
    <div className="h-dvh flex flex-col md:flex-row">
      <header className="md:hidden flex items-center gap-3 bg-slate-900 text-white px-4 py-3 shrink-0 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" aria-label="Abrir menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} className="text-2xl leading-none px-1">
          ☰
        </button>
        {brand?.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brand.logoUrl} alt={brand.storeName} className="h-8 w-auto max-w-[180px] object-contain rounded" />
        ) : (
          <span className="font-bold truncate">{brand?.storeName ?? ""}</span>
        )}
        <span className="ml-auto text-xs text-slate-400">Painel Admin</span>
      </header>
      {menuOpen && <div className="md:hidden fixed inset-0 z-30 bg-black/50" onClick={() => setMenuOpen(false)} aria-hidden />}
      <aside
        className={`bg-slate-900 text-slate-200 flex flex-col shrink-0 fixed inset-y-0 left-0 z-40 w-72 max-w-[85vw] transition-transform md:static md:z-auto md:w-60 md:max-w-none md:translate-x-0 ${menuOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="px-5 py-5 text-lg font-bold text-white border-b border-slate-800">
          {brand ? (
            brand.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brand.logoUrl} alt={brand.storeName} className="h-12 w-auto max-w-[200px] object-contain rounded" />
            ) : (
              brand.storeName
            )
          ) : (
            <span className="invisible">.</span>
          )}
          <span className="block text-xs font-normal text-slate-400 mt-0.5">Painel Admin</span>
          <span className="block text-xs font-medium text-slate-300 tabular-nums mt-0.5" title={versionTooltip(process.env.NEXT_PUBLIC_ADMIN_VERSION)}>
            Versão {process.env.NEXT_PUBLIC_ADMIN_VERSION}
          </span>
        </div>
        <UserMenu
          name={user.name}
          // Embaixo do nome: Administrador (acesso total), o perfil da pessoa da equipe (Gerente, Financeiro...) ou Fornecedor.
          roleLabel={user.role === "platformAdmin" ? "Administrador" : user.role === "staff" ? user.profileName || "Equipe" : "Fornecedor"}
          canConfigure={user.role === "platformAdmin"}
          configActive={pathname === "/configuracoes" || pathname.startsWith("/configuracoes/")}
          onLogout={() => logout()}
        />
        <a
          href={storefrontUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mx-5 mt-4 flex items-center justify-center gap-1.5 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-md py-2"
        >
          🌐 Ver loja
          <span aria-hidden className="text-xs">
            ↗
          </span>
        </a>
        <nav className="flex-1 py-3 mt-2 overflow-y-auto">
          {visibleNav.map((item) => {
            if (item.children) {
              const groupActive = item.children.some(isActive);
              const expanded = openGroups[item.label] ?? groupActive;
              return (
                <div key={item.label}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setOpenGroups((prev) => ({ ...prev, [item.label]: !expanded }))}
                    className={`w-full flex items-center gap-2.5 px-5 py-2.5 text-sm text-left ${groupActive ? "text-white font-medium" : "hover:bg-slate-800/60"}`}
                  >
                    <span aria-hidden>{item.icon}</span>
                    <span className="flex-1">{item.label}</span>
                    <span aria-hidden className="text-xs text-slate-400">
                      {expanded ? "▾" : "▸"}
                    </span>
                  </button>
                  {expanded &&
                    item.children.map((child) => (
                      <Link
                        key={child.href}
                        href={child.href}
                        className={`flex items-center gap-2.5 pl-10 pr-5 py-2 text-sm ${isActive(child) ? "bg-slate-800 text-white font-medium border-r-2 border-brand-500" : "text-slate-300 hover:bg-slate-800/60"}`}
                      >
                        <span aria-hidden>{child.icon}</span>
                        {child.label}
                      </Link>
                    ))}
                </div>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2.5 px-5 py-2.5 text-sm ${isActive(item) ? "bg-slate-800 text-white font-medium border-r-2 border-brand-500" : "hover:bg-slate-800/60"}`}
              >
                <span aria-hidden>{item.icon}</span>
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>
      <main className="flex-1 min-w-0 p-4 md:p-8 overflow-auto pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</main>
    </div>
  );
}

// Cartão da pessoa logada no topo do menu, com seta para abrir/fechar: Configurações, Aparência (modo escuro e linhas)
// e Sair. Fechado por padrão; a escolha fica guardada neste navegador.
const USER_MENU_KEY = "ecommerce.userMenuOpen";
function UserMenu({
  name,
  roleLabel,
  canConfigure,
  configActive,
  onLogout,
}: {
  name: string;
  roleLabel: string;
  canConfigure: boolean;
  configActive: boolean;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(USER_MENU_KEY) === "1" || configActive);
    } catch {
      setOpen(configActive);
    }
  }, [configActive]);
  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(USER_MENU_KEY, next ? "1" : "0");
    } catch {}
  }
  return (
    <div className="mx-3 mt-3 rounded-lg border border-slate-700 bg-slate-800/50">
      <button type="button" onClick={toggle} aria-expanded={open} className="w-full flex items-center gap-3 px-3 py-2.5 text-left">
        <span className="w-9 h-9 rounded-full bg-brand-600 text-white font-bold flex items-center justify-center shrink-0" aria-hidden>
          {name.trim().charAt(0).toUpperCase() || "?"}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold text-white truncate">{name}</span>
          <span className="block text-xs text-slate-400 truncate">{roleLabel}</span>
        </span>
        <svg viewBox="0 0 24 24" className={`w-4 h-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
          <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="border-t border-slate-700 pb-1">
          {canConfigure && (
            <Link
              href="/configuracoes"
              className={`flex items-center gap-2.5 px-4 py-2.5 text-sm ${configActive ? "text-white font-medium" : "text-slate-300 hover:bg-slate-800/60"}`}
            >
              <span aria-hidden>⚙️</span> Configurações
            </Link>
          )}
          <AppearanceControl />
          <button type="button" onClick={onLogout} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-red-400 hover:bg-slate-800/60 border-t border-slate-700">
            <span aria-hidden>🚪</span> Sair
          </button>
        </div>
      )}
    </div>
  );
}
