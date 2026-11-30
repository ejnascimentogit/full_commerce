"use client";

import { DeviceGate } from "./DeviceGate";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { apiClient, compareVersions, createOfflineSalesApi, deviceLabel, leaderModeOn, sellerAppFeatures, userCan, type OfflineSales, type OfflineState } from "@ecommerce/api-client";
import { APP_VENDEDOR_VERSIONS } from "@/lib/app-vendedor-versao";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { useStoreBrand } from "@/lib/use-store-brand";
import { indexedDbStore } from "@/lib/idb-store";
import { SalesApiProvider } from "@/components/forca-vendas/sales-api-context";
import { InstallBanner } from "./InstallBanner";
import { OfflineBar } from "./OfflineBar";
import { SyncButton, useSync } from "./SyncBar";

// Moldura do app do vendedor no layout da família Full: topo navy (saudação/loja, última sincronização e ⟳), conteúdo e
// barra de abas fixa embaixo (Início · Clientes · Pedidos · Mais). A Início coloca a faixa de resumo dentro do topo
// (setBand). A altura da barra vai na variável --vnav-h, que as barras de ação "grudadas" do Novo pedido usam pra não
// ficar escondidas atrás dela. Durante a ficha e o pedido a barra de abas some (tela cheia, como no maxPedido).

const NAV_HEIGHT = "calc(4rem + env(safe-area-inset-bottom))";

const ChromeContext = createContext<{
  setHideNav: (hide: boolean) => void;
  setBand: (band: React.ReactNode) => void;
  offline: OfflineSales | null;
  offlineState: OfflineState | null;
}>({
  setHideNav: () => {},
  setBand: () => {},
  offline: null,
  offlineState: null,
});
export const useVendedorChrome = () => useContext(ChromeContext);

const TABS = [
  {
    href: "/vendedor/inicio",
    label: "Início",
    icon: "M3 11.5 12 4l9 7.5M5 10v10h5v-6h4v6h5V10",
    match: (p: string) => p === "/vendedor/inicio",
  },
  {
    href: "/vendedor/clientes",
    label: "Clientes",
    icon: "M17 20h5v-2a3 3 0 0 0-5.36-1.86M17 20H7m10 0v-2c0-.66-.13-1.28-.36-1.86M7 20H2v-2a3 3 0 0 1 5.36-1.86M7 20v-2c0-.66.13-1.28.36-1.86m0 0a5 5 0 0 1 9.28 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    match: (p: string) => p.startsWith("/vendedor/clientes"),
  },
  {
    href: "/vendedor/pedidos",
    label: "Pedidos",
    icon: "M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2m-6 9 2 2 4-4",
    match: (p: string) => p.startsWith("/vendedor/pedidos"),
  },
  {
    href: "/vendedor/mais",
    label: "Mais",
    icon: "M4 6h16M4 12h16M4 18h16",
    match: (p: string) => p.startsWith("/vendedor/mais") || p.startsWith("/vendedor/produtos"),
  },
];

// Aba extra do modo supervisor/gerente, entre Clientes e Pedidos.
const AUTHORIZE_TAB = {
  href: "/vendedor/autorizar",
  label: "Autorizar",
  icon: "M9 12l2 2 4-4M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3Z",
  match: (p: string) => p.startsWith("/vendedor/autorizar"),
};

const TITLES: Record<string, string> = {
  "/vendedor/autorizar": "Autorizar preço",
  "/vendedor/clientes": "Clientes",
  "/vendedor/pedidos": "Pedidos",
  "/vendedor/produtos": "Produtos",
  "/vendedor/mais": "Mais",
};

export function VendedorShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAdminAuth();
  const brand = useStoreBrand("admin");
  const pathname = usePathname();
  const router = useRouter();
  const [hideNav, setHideNav] = useState(false);
  const [band, setBand] = useState<React.ReactNode>(null);
  // Sobe a cada Sincronizar feito pelo botão: as telas abertas recarregam com os dados novos.
  const [dataVersion, setDataVersion] = useState(0);
  // Telas abertas sem login: entrar e o link de ativação do aparelho.
  const isLogin = pathname === "/vendedor/entrar" || pathname === "/vendedor/ativar";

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

  // Modo supervisor/gerente: cargo na Área de vendas + chave da empresa (Configurações -> App de vendas) + permissão de
  // autorizar preço. Ligado, a barra de baixo ganha a aba Autorizar. Lê do que o aparelho guardou (funciona sem internet).
  const [leader, setLeader] = useState(false);
  // Versão mínima (Configurações -> App de vendas): abaixo dela o app pede para atualizar.
  const [minVersion, setMinVersion] = useState<string | null>(null);
  const [trackLocation, setTrackLocation] = useState(false);
  useHeartbeat(user ? offline : null, trackLocation, offlineState?.lastFullSyncAt);
  useEffect(() => {
    if (!offline || !user) return;
    let alive = true;
    Promise.all([offline.api.getStoreSettings().catch(() => null), offline.api.getSalesMe().catch(() => null)]).then(([settings, me]) => {
      if (!alive) return;
      setLeader(leaderModeOn(sellerAppFeatures(settings), me, userCan(user, "pedidos.autorizar")));
      setMinVersion(settings?.sellerAppMinVersion ?? null);
      setTrackLocation(sellerAppFeatures(settings).locationTracking);
    });
    return () => {
      alive = false;
    };
  }, [offline, user, dataVersion, offlineState?.lastFullSyncAt]);

  // Service worker só do app (escopo /vendedor/): guarda as telas pra abrir sem internet. O painel não muda.
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/vendedor-sw.js", { scope: "/vendedor/" }).catch(() => undefined);
  }, []);

  if (isLogin) return <>{children}</>;
  if (loading || !user || !offline) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Carregando…</div>;
  }

  if (minVersion && compareVersions(APP_VENDEDOR_VERSIONS[0].version, minVersion) < 0) return <UpdateRequired current={APP_VENDEDOR_VERSIONS[0].version} />;

  const showNav = !hideNav;
  const isHome = pathname === "/vendedor/inicio";
  const title = isHome ? `Olá, ${user.name.trim().split(/\s+/)[0] || "vendedor"}` : TITLES[pathname] ?? brand?.storeName ?? "Vendas";
  return (
    <ChromeContext.Provider value={{ setHideNav, setBand, offline, offlineState }}>
      <SalesApiProvider value={offline.api}>
      <div className="full-app min-h-screen bg-slate-50" style={{ ["--vnav-h" as string]: showNav ? NAV_HEIGHT : "0px" }}>
        <VendedorHeader
          title={title}
          storeName={isHome ? brand?.storeName : undefined}
          offline={offline}
          offlineState={offlineState}
          showSync={!hideNav}
          onSynced={() => setDataVersion((v) => v + 1)}
          onLogout={async () => {
            await logout();
            router.replace("/vendedor/entrar");
          }}
        >
          {isHome && !hideNav ? band : null}
        </VendedorHeader>

        <main className="px-4 md:px-8 pt-4" style={{ paddingBottom: showNav ? `calc(${NAV_HEIGHT} + 1rem)` : "1rem" }}>
          {!userCan(user, "pedidos.criar") ? (
            <p className="text-sm text-slate-600 bg-white border border-slate-200 rounded-lg p-4">
              Seu usuário não tem a permissão &ldquo;Digitar pedido (força de vendas)&rdquo;. Peça ao administrador em Configurações → Perfis de
              acesso.
            </p>
          ) : (
            <>
              <OfflineBar offline={offline} state={offlineState} />
              <InstallBanner />
              <DeviceGate>
                <div key={dataVersion}>{children}</div>
              </DeviceGate>
            </>
          )}
        </main>

        {showNav && (
          <nav
            className={`fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid ${leader ? "grid-cols-5" : "grid-cols-4"}`}
            style={{ height: NAV_HEIGHT, paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            {(leader ? [TABS[0], TABS[1], AUTHORIZE_TAB, TABS[2], TABS[3]] : TABS).map((tab) => {
              const active = tab.match(pathname);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center justify-center gap-0.5 text-xs ${active ? "text-slate-900 font-bold" : "text-slate-500 font-medium"}`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className={`w-6 h-6 ${active ? "text-[var(--full-ink)]" : ""}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={active ? 2.2 : 1.7}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <path d={tab.icon} />
                  </svg>
                  <span className={active ? "border-b-[3px] border-[var(--full-green)] leading-4" : "leading-4 border-b-[3px] border-transparent"}>{tab.label}</span>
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

// Topo navy: título (saudação na Início), última sincronização e ⟳, Sair. Na Início recebe a faixa de resumo (children).
function VendedorHeader({
  title,
  storeName,
  offline,
  offlineState,
  showSync,
  onSynced,
  onLogout,
  children,
}: {
  title: string;
  storeName?: string;
  offline: OfflineSales;
  offlineState: OfflineState | null;
  showSync: boolean;
  onSynced: () => void;
  onLogout: () => void;
  children?: React.ReactNode;
}) {
  const sync = useSync(offline, offlineState, onSynced);
  return (
    <header className="full-band px-4 md:px-8 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="font-display text-lg font-extrabold leading-tight truncate">{title}</p>
          <p className={`text-xs truncate ${sync.never && !sync.busy ? "text-amber-300 font-semibold" : "text-white/70"}`}>
            {showSync ? sync.label : storeName}
            {showSync && storeName ? ` · ${storeName}` : ""}
          </p>
        </div>
        {showSync && <SyncButton busy={sync.busy} onClick={sync.run} highlight={sync.never} />}
        <button type="button" onClick={onLogout} className="shrink-0 text-xs text-white/70 border border-white/20 rounded-md px-2.5 py-1.5">
          Sair
        </button>
      </div>
      {sync.message && (
        <button
          type="button"
          onClick={sync.clearMessage}
          className={`mt-2 w-full text-left text-xs rounded-md px-2.5 py-1.5 ${sync.message.ok ? "bg-white/10 text-[var(--full-green)]" : "bg-red-500/20 text-red-200"}`}
        >
          {sync.message.text}
        </button>
      )}
      {children}
    </header>
  );
}

// Sinal do app para a Equipe em campo: ao abrir, a cada sincronização completa e a cada 5 min com o app aberto e visível.
// Localização só quando a empresa liga (o celular pede a permissão uma vez). Falhou? Tenta no próximo sinal.
function useHeartbeat(offline: OfflineSales | null, trackLocation: boolean, lastSyncAt?: string) {
  useEffect(() => {
    if (!offline) return;
    let sending = false;
    const beat = async () => {
      if (sending || !navigator.onLine || document.visibilityState !== "visible") return;
      sending = true;
      try {
        let coords: GeolocationCoordinates | null = null;
        if (trackLocation && "geolocation" in navigator) {
          coords = await new Promise<GeolocationCoordinates | null>((resolve) =>
            navigator.geolocation.getCurrentPosition(
              (p) => resolve(p.coords),
              () => resolve(null),
              { timeout: 10_000, maximumAge: 120_000, enableHighAccuracy: false },
            ),
          );
        }
        await apiClient.sendSellerHeartbeat({
          appVersion: APP_VENDEDOR_VERSIONS[0].version,
          lastSyncAt: offline.getState().lastFullSyncAt ?? undefined,
          deviceLabel: await deviceLabel(),
          ...(coords ? { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy } : {}),
        });
      } catch {
        /* próximo sinal */
      } finally {
        sending = false;
      }
    };
    beat();
    const timer = window.setInterval(beat, 5 * 60_000);
    const onVisible = () => document.visibilityState === "visible" && beat();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [offline, trackLocation, lastSyncAt]);
}

// Versão abaixo da mínima: limpa as telas guardadas e recarrega a versão nova do servidor.
function UpdateRequired({ current }: { current: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="full-app min-h-screen flex flex-col items-center justify-center px-6 text-center bg-[#021F33] text-white">
      <p className="text-4xl" aria-hidden>
        ⬆️
      </p>
      <h1 className="text-xl font-bold mt-2">Atualize o app</h1>
      <p className="text-sm text-white/75 mt-2 max-w-xs">A empresa pediu uma versão mais nova (você está na {current}). Os pedidos guardados no celular não se perdem.</p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
            await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
            const keys = (await caches?.keys()) ?? [];
            await Promise.all(keys.filter((k) => k.startsWith("vendedor-")).map((k) => caches.delete(k)));
          } finally {
            window.location.reload();
          }
        }}
        className="mt-6 bg-[#00FF7A] text-[#021F33] font-extrabold rounded-lg px-6 py-3 disabled:opacity-50"
      >
        {busy ? "Atualizando..." : "Atualizar agora"}
      </button>
    </div>
  );
}

