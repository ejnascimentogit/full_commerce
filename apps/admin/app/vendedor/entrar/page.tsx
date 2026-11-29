"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { PasswordField } from "@/components/PasswordField";
import { useStoreBrand } from "@/lib/use-store-brand";
import { InstallButton } from "@/components/vendedor/InstallButton";

// Login do app do vendedor: mesma conta do painel (e-mail e senha criados em Configurações -> Equipe), mas fica dentro
// do app instalado e, ao entrar, vai direto para a Início. Visual da família Full: fundo navy, ícone do app (F com a
// seta verde), título em Bricolage e botão verde com texto navy.
export default function VendedorEntrarPage() {
  const { user, loading, login } = useAdminAuth();
  const brand = useStoreBrand("admin");
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // ?renovar=1: o acesso venceu (a fila do app pediu login de novo) — não volta direto mesmo com o usuário guardado.
  useEffect(() => {
    const renovar = new URLSearchParams(window.location.search).has("renovar");
    if (!loading && user && !renovar) router.replace("/vendedor/inicio");
  }, [loading, user, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(email.trim(), password, { keepSignedIn: true });
      router.replace("/vendedor/inicio");
    } catch (err) {
      setError(
        err instanceof Error && err.message === "CHANNEL_FORBIDDEN"
          ? "Seu usuário não tem acesso ao app de vendas. Fale com o administrador."
          : "E-mail ou senha inválidos.",
      );
      setSubmitting(false);
    }
  }

  return (
    <div
      className="full-app min-h-screen flex flex-col items-center justify-center px-5 py-10 relative"
      style={{ background: "radial-gradient(120% 70% at 50% 0%, #0b3a5c 0%, #021f33 55%, #01131f 100%)" }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/vendedor-icon-192.png" alt="" width={84} height={84} className="w-[84px] h-[84px] rounded-[20px] shadow-[0_12px_30px_rgba(0,0,0,.35)]" />
      <h1 className="font-display text-3xl font-extrabold text-white mt-4">Vendas</h1>
      <p className="text-sm text-white/70 mt-0.5 min-h-[1.25rem]">{brand ? `${brand.storeName} · app do vendedor` : ""}</p>
      <div className="bg-white rounded-2xl p-5 w-full max-w-sm mt-7 shadow-[0_20px_40px_rgba(0,0,0,.3)]">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="v-email">
              E-mail
            </label>
            <input
              id="v-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-slate-300 rounded-md px-3 py-2.5 text-base"
            />
          </div>
          <PasswordField label="Senha" value={password} onChange={setPassword} required />
          {error && <p className="text-red-600 text-sm">{error}</p>}
          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-[var(--full-green)] text-[var(--full-navy)] font-extrabold rounded-lg py-3 hover:brightness-95 disabled:opacity-50"
          >
            {submitting ? "Entrando..." : "Entrar"}
          </button>
        </form>
        <p className="text-xs text-slate-500 mt-4 text-center">Use o mesmo e-mail e senha do painel. Esqueceu? Fale com o administrador.</p>
      </div>
      <InstallButton />
      <p className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] text-[11px] uppercase tracking-[.08em] text-white/45">Família Full</p>
    </div>
  );
}
