"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { PasswordField } from "@/components/PasswordField";
import { useStoreBrand } from "@/lib/use-store-brand";

export default function LoginPage() {
  const { login } = useAdminAuth();
  const brand = useStoreBrand("admin");
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(email, password);
      router.push("/");
    } catch (err) {
      setError(
        err instanceof Error && err.message === "CHANNEL_FORBIDDEN"
          ? "Seu usuário não tem acesso ao painel. Entre pelo app de vendas (endereço /vendedor)."
          : "E-mail ou senha inválidos.",
      );
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center px-4">
      <div className="bg-white rounded-lg p-8 w-full max-w-sm">
        <h1 className="text-xl font-bold text-slate-900 mb-1">
          {brand ? brand.storeName : <span className="invisible">.</span>}
        </h1>
        <p className="text-sm text-slate-500 mb-6">Painel administrativo</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">E-mail</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
            />
          </div>
          <PasswordField label="Senha" value={password} onChange={setPassword} required />

          <p className="text-right -mt-2">
            <Link href="/esqueci-senha" className="text-xs text-brand-600 font-medium hover:underline">
              Esqueci minha senha
            </Link>
          </p>

          {error && <p className="text-red-600 text-sm">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-brand-600 text-white font-semibold rounded-md py-2.5 hover:bg-brand-700 disabled:opacity-50"
          >
            {submitting ? "Entrando..." : "Entrar"}
          </button>
        </form>

        <p className="text-sm text-slate-500 mt-4 text-center">
          Ainda não tem conta?{" "}
          <Link href="/criar-conta" className="text-brand-600 font-medium hover:underline">
            Criar conta de administrador
          </Link>
        </p>
      </div>
    </div>
  );
}
