import type { NextConfig } from "next";
import { execSync } from "node:child_process";

// Versão do painel mostrada no menu (abaixo de "Painel Admin"): data da publicação + commit curto, ex. v.2026.11.29.a1b2c3d.
// No Cloudflare (Workers Builds) o commit vem de WORKERS_CI_COMMIT_SHA; localmente, do git; sem nenhum dos dois, só a data.
function adminVersion(): string {
  const date = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).replaceAll("-", ".");
  let sha = process.env.WORKERS_CI_COMMIT_SHA ?? "";
  if (!sha) {
    try {
      sha = execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch {
      sha = "";
    }
  }
  return `v.${date}${sha ? `.${sha.slice(0, 7)}` : ""}`;
}

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_ADMIN_VERSION: adminVersion() },
  transpilePackages: ["@ecommerce/api-client", "@ecommerce/types"],
  async headers() {
    // Mesmo motivo do storefront: painel admin é todo client-side, cachear o
    // HTML no CDN só faz o Cloudflare servir telas antigas depois de um deploy.
    return [
      {
        source: "/:path((?!_next/static|_next/image|favicon.ico).*)",
        headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }],
      },
    ];
  },
};

export default nextConfig;
