"use client";

import { apiClient } from "@ecommerce/api-client";
import type { AdminUser } from "@ecommerce/types";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

interface AdminAuthContextValue {
  user: AdminUser | null;
  loading: boolean;
  register: (input: { name: string; email: string; password: string }) => Promise<void>;
  /** keepSignedIn: app do vendedor (renova o acesso sozinho e guarda o usuário pra abrir sem internet). */
  login: (email: string, password: string, options?: { keepSignedIn?: boolean }) => Promise<void>;
  /** App do vendedor: entrou pelo aparelho ativado (link/código ou chave do aparelho), sem e-mail e senha. */
  acceptSession: (user: AdminUser) => void;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

// App do vendedor sem internet: o último usuário logado fica guardado no aparelho pra o app abrir sem sinal (os dados
// vêm do cache e os pedidos vão pra fila). Só vale nas telas /vendedor; o painel continua exigindo conexão.
const VENDEDOR_USER_KEY = "ecommerce.vendedor.user";
function inVendedorApp(): boolean {
  return typeof window !== "undefined" && window.location.pathname.startsWith("/vendedor");
}
function rememberVendedorUser(user: AdminUser | null) {
  try {
    if (user) localStorage.setItem(VENDEDOR_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(VENDEDOR_USER_KEY);
  } catch {
    /* sem armazenamento: o app só não abre sem internet */
  }
}
function savedVendedorUser(): AdminUser | null {
  try {
    const raw = localStorage.getItem(VENDEDOR_USER_KEY);
    return raw ? (JSON.parse(raw) as AdminUser) : null;
  } catch {
    return null;
  }
}

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    apiClient
      .getCurrentAdminUser()
      .then((u) => {
        setUser(u);
        if (inVendedorApp()) rememberVendedorUser(u);
      })
      // Sem rede (fetch falhou, não é "deslogado"): no app do vendedor usa o usuário guardado.
      .catch((err) =>
        // Sem acesso a este canal (painel x app): sai, e a tela de entrada explica.
        setUser(err instanceof Error && err.message === "CHANNEL_FORBIDDEN" ? null : inVendedorApp() ? savedVendedorUser() : null),
      )
      .finally(() => setLoading(false));
  }, []);

  // O token de login do admin dura 1 hora. Passado isso, ao recarregar a pagina o servidor responde "ninguem logado",
  // e as paginas que devolvem null antes de montar o AdminShell (Empresas, Clientes, Configuracoes...) ficavam em
  // branco pra sempre, porque era o AdminShell que mandava pro login. Agora o redirecionamento vale pra qualquer rota
  // que nao seja uma das telas publicas de acesso.
  useEffect(() => {
    if (loading || user) return;
    const publicas = ["/login", "/criar-conta", "/esqueci-senha", "/redefinir-senha", "/vendedor/entrar", "/vendedor/ativar"];
    if (publicas.some((rota) => pathname === rota || pathname.startsWith(rota + "/"))) return;
    // App do vendedor tem login próprio, pra não sair do app instalado (escopo /vendedor/).
    router.replace(pathname === "/vendedor" || pathname.startsWith("/vendedor/") ? "/vendedor/entrar" : "/login");
  }, [loading, user, pathname, router]);

  const value = useMemo<AdminAuthContextValue>(
    () => ({
      user,
      loading,
      register: async (input) => setUser(await apiClient.registerAdmin(input)),
      login: async (email, password, options) => {
        const logged = await apiClient.adminLogin(email, password, options);
        setUser(logged);
        if (options?.keepSignedIn) rememberVendedorUser(logged);
      },
      acceptSession: (logged) => {
        setUser(logged);
        rememberVendedorUser(logged);
      },
      resetPassword: async (email) => apiClient.resetAdminPassword(email),
      logout: async () => {
        await apiClient.adminLogout().catch(() => undefined);
        rememberVendedorUser(null);
        setUser(null);
      },
    }),
    [user, loading],
  );

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error("useAdminAuth must be used within an AdminAuthProvider");
  return ctx;
}
