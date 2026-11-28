"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { apiClient, createOfflineSalesApi, userCan, type OfflineSales, type OfflineState } from "@ecommerce/api-client";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { useStoreBrand } from "@/lib/use-store-brand";
import { indexedDbStore } from "@/lib/idb-store";
import { SalesApiProvider } from "@/components/forca-vendas/sales-api-context";
import { InstallBanner } from "./InstallBanner";
import { OfflineBar } from "./OfflineBar";
import { SyncBar } from "./SyncBar";

// Moldura do app do vendedor: cabeçalho curto, conteúdo e barra de abas fixa embaixo (Pedidos · Clientes · Produtos).
// A altura da barra vai na variável --vnav-h, que as barras de ação "grudadas" do Novo pedido usam pra não ficar
// escondidas atrás dela. Durante a ficha e o pedido a barra de abas some (tela cheia, como no maxPedido).

const NAV_HEIGHT = "calc(4rem + env(safe-area-inset-bottom))";

const ChromeContext = createContext<{ setHideNav: (hide: boolean) => void; offline: OfflineSales | null; offlineState: OfflineState | null }>({
  setHideNav: () => {},
  offline: null,
  offlineState: null,
});
export const useVendedorChrome = () => useContext(ChromeContext);

const TABS = [
  {
    href: "/vendedor/pedidos",
    label: "Pedidos",
    icon: "M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2m-6 9 2 2 4-4",
  },
  {
    href: "/vendedor/clientes",
    label: "Clientes",
    icon: "M17 20h5v-2a3 3 0 0 0-5.36-1.86M17 20H7m10 0v-2c0-.66-.13-1.28-.36-1.86M7 20H2v-2a3 3 0 0 1 5.36-1.86M7 20v-2c0-.66.13-1.28.36-1.86m0 0a5 5 0 0 1 9.28 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  },
  {
    href: "/vendedor/produtos",
    label: "Produtos",
    icon: "M20 7l-8-4-8 4m16 0-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4",
  },
];

export function VendedorShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAdminAuth();
  const brand = useStoreBrand("admin");
  const pathname = usePathname();
  const router = useRouter();
  const [hideNav, setHideNav] = useState(false);
  // Sobe a cada Sincronizar feito pelo botão: as telas abertas recarregam com os dados novos.
  const [dataVersion, setDataVersion] = useState(0);
  const isLogin = pathname === "/vendedor/entrar";

  useEffect(() => {
    if (!loading && !user && !isLogin) router.replace("/vendedor/entrar");
  }, [loading, user, isLogin, router]);

  // Sem internet: uma fila e uma cópia dos dados por vendedor logado (ver packages/api-client/src/offline-sales.ts).
  const offline = useMemo(() => (user ? createOfflineSalesApi({ api: apiClient, store: indexedDbStore(), namespace: user.id }) : null), [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [offlineState, setOfflineState] = useState<OfflineState | null>(null);
  useEffect(() => offline?.subscribe(setOfflineState), [offline]);

  // Manda a fila ao abrir, quando o sinal volta e a cada minuto enquanto houver algo pendente. Se a última sincronização
  // completa tem mais de 30 minutos (ou nunca houve), sincroniza tudo em segundo plano (sem mexer na tela aberta).
  useEffect(() => {
    if (!offline) return;
    const trySync = () => {
      const st = offline.getState();
      const stale = !st.lastFullSyncAt || Date.now() - Date.parse(st.lastFullSyncAt) > 30 * 60_000;
      if (navigator.onLine && stale) {
        offline.syncAll().catch(() => undefined);
        return;
      }
      if (st.queue.some((q) => q.status === "pending") || st.pendingDrafts > 0) offline.sync().catch(() => undefined);
    };
    offline.ready.then(trySync);
    window.addEventListener("online", trySync);
    const timer = window.setInterval(trySync, 60_000);
    return () => {
      window.removeEventListener("online", trySync);
      window.clearInterval(timer);
    };
  }, [offline]);

  // Service worker só do app (escopo /vendedor/): guarda as telas pra abrir sem internet. O painel não muda.
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/vendedor-sw.js", { scope: "/vendedor/" }).catch(() => undefined);
  }, []);

  if (isLogin) return <>{children}</>;
  if (loading || !user || !offline) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Carregando…</div>;
  }

  const showNav = !hideNav;
  return (
    <ChromeContext.Provider value={{ setHideNav, offline, offlineState }}>
      <SalesApiProvider value={offline.api}>
      <div className="min-h-screen bg-slate-50" style={{ ["--vnav-h" as string]: showNav ? NAV_HEIGHT : "0px" }}>
        <header className="bg-slate-900 text-white px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-base font-bold truncate">{brand?.storeName ?? "Vendas"}</p>
            <p className="text-xs text-slate-300 truncate">{user.name}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              router.replace("/vendedor/entrar");
            }}
            className="text-xs text-slate-300 border border-slate-600 rounded-md px-2.5 py-1.5"
          >
            Sair
          </button>
        </header>

        <main className="px-4 md:px-8 pt-4" style={{ paddingBottom: showNav ? `calc(${NAV_HEIGHT} + 1rem)` : "1rem" }}>
          {!userCan(user, "pedidos.criar") ? (
            <p className="text-sm text-slate-600 bg-white border border-slate-200 rounded-lg p-4">
              Seu usuário não tem a permissão &ldquo;Digitar pedido (força de vendas)&rdquo;. Peça ao administrador em Configurações → Perfis de
              acesso.
            </p>
          ) : (
            <>
              {!hideNav && <SyncBar offline={offline} state={offlineState} onSynced={() => setDataVersion((v) => v + 1)} />}
              <OfflineBar offline={offline} state={offlineState} />
              <InstallBanner />
              <div key={dataVersion}>{children}</div>
            </>
          )}
        </main>

        {showNav && (
          <nav
            className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-3"
            style={{ height: NAV_HEIGHT, paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            {TABS.map((tab) => {
              const active = pathname === tab.href || pathname.startsWith(tab.href + "/");
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={`flex flex-col items-center justify-center gap-0.5 text-xs font-medium ${active ? "text-brand-700" : "text-slate-500"}`}
                >
                  <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d={tab.icon} />
                  </svg>
                  {tab.label}
                </Link>
              );
            })}
          </nav>
        )}
      </div>
      </SalesApiProvider>
    </ChromeContext.Provider>
  );
}
