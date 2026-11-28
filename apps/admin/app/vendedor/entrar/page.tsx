"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { PasswordField } from "@/components/PasswordField";
import { useStoreBrand } from "@/lib/use-store-brand";

// Login do app do vendedor: mesma conta do painel (e-mail e senha criados em Configurações -> Equipe), mas fica dentro
// do app instalado e, ao entrar, vai direto para Pedidos.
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
    if (!loading && user && !renovar) router.replace("/vendedor/pedidos");
  }, [loading, user, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(email.trim(), password, { keepSignedIn: true });
      router.replace("/vendedor/pedidos");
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
    <div className="min-h-screen bg-slate-900 flex items-center justify-center px-4">
      <div className="bg-white rounded-xl p-6 w-full max-w-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">App de vendas</p>
        <h1 className="text-xl font-bold text-slate-900 mb-5">{brand ? brand.storeName : <span className="invisible">.</span>}</h1>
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
            className="w-full bg-brand-600 text-white font-semibold rounded-md py-3 hover:bg-brand-700 disabled:opacity-50"
          >
            {submitting ? "Entrando..." : "Entrar"}
          </button>
        </form>
        <p className="text-xs text-slate-500 mt-4 text-center">Use o mesmo e-mail e senha do painel. Esqueceu? Fale com o administrador.</p>
      </div>
    </div>
  );
}
