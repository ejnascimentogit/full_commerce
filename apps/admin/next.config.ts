import type { NextConfig } from "next";
import { execSync } from "node:child_process";

// Versão do painel mostrada no menu (abaixo de "Painel Admin"): v.AAAA.MM.DD.N, em que N é a ordem da publicação no dia
// (1, 2, 3...) e volta a 1 no dia seguinte. Cada merge/push na main é uma publicação, então N = quantos commits da main
// (só a linha principal, sem os commits internos de cada pull request) existem desde a meia-noite de Brasília até este.
// Ordem de tentativa: git (se o histórico do build alcança a meia-noite) -> API pública do GitHub -> só a data.
const REPO = "ejnascimentogit/full_commerce";

function git(args: string): string {
  return execSync(`git ${args}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
}

function countFromGit(sha: string, sinceIso: string): number | null {
  try {
    const target = sha || "HEAD";
    const lista = git(`log --first-parent --format=%cI ${target}`).split("\n").filter(Boolean);
    if (lista.length === 0) return null;
    const desdeMeiaNoite = lista.filter((d) => new Date(d).getTime() >= new Date(sinceIso).getTime()).length;
    // Se o commit mais antigo disponível já é de hoje, o histórico foi cortado (clone raso) e a conta não é confiável.
    const maisAntigoEhHoje = new Date(lista[lista.length - 1]).getTime() >= new Date(sinceIso).getTime();
    return maisAntigoEhHoje ? null : desdeMeiaNoite;
  } catch {
    return null;
  }
}

async function countFromGithub(sha: string, sinceIso: string): Promise<number | null> {
  if (!sha) return null;
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/commits?sha=${sha}&since=${encodeURIComponent(sinceIso)}&per_page=100`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "fullcommerce-admin-build" },
    });
    if (!res.ok) return null;
    const commits = (await res.json()) as { parents?: unknown[] }[];
    // Só os merges contam como publicação; se o próprio commit publicado não for merge (push direto), soma 1.
    const merges = commits.filter((c) => (c.parents?.length ?? 0) > 1).length;
    const topoEhMerge = (commits[0]?.parents?.length ?? 0) > 1;
    return merges + (topoEhMerge ? 0 : 1);
  } catch {
    return null;
  }
}

async function adminVersion(): Promise<string> {
  const date = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const label = date.replaceAll("-", ".");
  let sha = process.env.WORKERS_CI_COMMIT_SHA ?? "";
  if (!sha) {
    try {
      sha = git("rev-parse HEAD");
    } catch {
      sha = "";
    }
  }
  const sinceIso = `${date}T00:00:00-03:00`;
  const n = countFromGit(sha, sinceIso) ?? (await countFromGithub(sha, sinceIso));
  return `v.${label}${n && n > 0 ? `.${n}` : ""}`;
}

const buildConfig = async (): Promise<NextConfig> => ({
  env: { NEXT_PUBLIC_ADMIN_VERSION: await adminVersion() },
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
});

export default buildConfig;
