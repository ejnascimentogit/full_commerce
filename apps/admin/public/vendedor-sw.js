// Service worker do app do vendedor (escopo /vendedor/, registrado no VendedorShell). Diferente do /sw.js do painel
// (que não guarda nada), este guarda as telas do app e os arquivos delas pra o app ABRIR sem internet. Os dados
// (clientes, produtos, pedidos) não passam por aqui: ficam no IndexedDB, pela camada offline do app.
//
// - Telas (/vendedor/...): tenta a rede primeiro (sempre a versão mais nova); sem rede, abre a última guardada.
// - Arquivos /_next/static/: têm hash no nome (nunca mudam), então vêm do cache se já tiver.
// - Chamadas à API (outro domínio) e o resto: passam direto, sem cache.
const CACHE = "vendedor-v5";
const PAGES = ["/vendedor/inicio", "/vendedor/pedidos", "/vendedor/mais", "/vendedor/autorizar", "/vendedor/clientes", "/vendedor/produtos", "/vendedor/entrar", "/vendedor/ativar"];
const FALLBACK_PAGE = "/vendedor/inicio";
const EXTRA = ["/vendedor/manifest.webmanifest", "/vendedor-icon-192.png", "/vendedor-icon-512.png", "/vendedor-icon-maskable-512.png", "/vendedor-apple-touch-icon.png"];

function assetsIn(html) {
  const found = new Set();
  for (const m of html.matchAll(/\/_next\/static\/[^"'\s)\\]+/g)) found.add(m[0]);
  return [...found];
}

async function cachePage(cache, path) {
  const res = await fetch(path, { cache: "no-store", credentials: "same-origin" });
  if (!res.ok || res.redirected) return [];
  await cache.put(path, res.clone());
  return assetsIn(await res.text());
}

// Baixa as telas e todos os arquivos que elas usam; depois apaga arquivos de versões antigas que nenhuma tela usa mais.
async function refreshAll() {
  const cache = await caches.open(CACHE);
  const assets = new Set();
  for (const page of PAGES) {
    try {
      for (const a of await cachePage(cache, page)) assets.add(a);
    } catch {
      /* sem rede agora: fica a versão guardada */
    }
  }
  await Promise.all(
    [...assets, ...EXTRA].map(async (url) => {
      if (await cache.match(url)) return;
      try {
        const res = await fetch(url);
        if (res.ok) await cache.put(url, res);
      } catch {
        /* tenta na próxima */
      }
    }),
  );
  if (assets.size > 0) {
    for (const req of await cache.keys()) {
      const path = new URL(req.url).pathname;
      if (path.startsWith("/_next/static/") && !assets.has(path)) await cache.delete(req);
    }
  }
}

let lastRefresh = 0;
function refreshSoon(event) {
  if (Date.now() - lastRefresh < 10 * 60 * 1000) return;
  lastRefresh = Date.now();
  event.waitUntil(refreshAll().catch(() => undefined));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    refreshAll()
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("vendedor-") && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Telas do app.
  if (req.mode === "navigate" && url.pathname.startsWith("/vendedor")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        try {
          const res = await fetch(req);
          if (res.ok && !res.redirected && PAGES.includes(url.pathname)) {
            await cache.put(url.pathname, res.clone());
            refreshSoon(event);
          }
          return res;
        } catch {
          const page = PAGES.includes(url.pathname) ? url.pathname : FALLBACK_PAGE;
          return (await cache.match(page)) ?? (await cache.match(FALLBACK_PAGE)) ?? Response.error();
        }
      })(),
    );
    return;
  }

  // Dados de navegação interna do Next (troca de aba sem recarregar). Sem rede, o Next faz a troca recarregando a tela,
  // que aí vem do cache acima.
  if (req.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        try {
          const res = await fetch(req);
          if (res.ok) await cache.put(req, res.clone());
          return res;
        } catch {
          return (await cache.match(req)) ?? Response.error();
        }
      })(),
    );
    return;
  }

  // Arquivos com hash e ícones.
  if (url.pathname.startsWith("/_next/static/") || EXTRA.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(url.pathname);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) await cache.put(url.pathname, res.clone());
        return res;
      })(),
    );
  }
});
