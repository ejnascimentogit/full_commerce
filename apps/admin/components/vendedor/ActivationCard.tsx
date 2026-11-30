"use client";

import { useEffect, useState } from "react";
import type { AdminUser, SellerIdentity } from "@ecommerce/types";
import { apiClient, deviceLabel, getActivationToken, isStandalone, setActivationToken } from "@ecommerce/api-client";
import { InstallButton } from "./InstallButton";

// Ativar este celular e já entrar, sem e-mail e senha: link do administrador (Android, já preenchido) ou código de
// ativação (iPhone). Mostra de quem é ("1025 · Edimilson Nascimento") antes de confirmar.
const IDENTITY_KEY = "ecommerce.vendedor.identity";

export function savedIdentity(): SellerIdentity | null {
  try {
    const raw = localStorage.getItem(IDENTITY_KEY);
    return raw ? (JSON.parse(raw) as SellerIdentity) : null;
  } catch {
    return null;
  }
}

const ERRORS: Record<string, string> = {
  INVALID_ACTIVATION: "Código não encontrado. Confira a mensagem do administrador.",
  ACTIVATION_EXPIRED: "Este link já foi usado ou venceu. Peça um novo ao administrador.",
  CODE_REQUIRED: "Digite o código de ativação (8 letras e números).",
  CHANNEL_FORBIDDEN: "Seu usuário não tem acesso ao app de vendas. Fale com o administrador.",
};

const formatCode = (v: string) => {
  const raw = v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
};

export function ActivationCard({ onDone }: { onDone: (user: AdminUser) => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [identity, setIdentity] = useState<SellerIdentity | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [standalone, setStandalone] = useState(true);

  useEffect(() => {
    setStandalone(isStandalone());
    const t = getActivationToken();
    if (!t) return;
    setToken(t);
    apiClient
      .previewSellerActivation({ token: t })
      .then(setIdentity)
      .catch((e) => {
        setActivationToken(null);
        setToken(null);
        setError(ERRORS[e instanceof Error ? e.message : ""] ?? null);
      });
  }, []);

  const input = token ? { token } : { code };

  async function preview(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setIdentity(await apiClient.previewSellerActivation({ code }));
    } catch (err) {
      setError(ERRORS[err instanceof Error ? err.message : ""] ?? "Não deu para conferir agora. Veja a internet.");
    } finally {
      setBusy(false);
    }
  }

  async function activate() {
    setBusy(true);
    setError(null);
    try {
      const r = await apiClient.activateSellerDevice({ ...input, label: await deviceLabel() });
      setActivationToken(null);
      try {
        localStorage.setItem(IDENTITY_KEY, JSON.stringify(r.identity));
      } catch {
        /* ignora */
      }
      onDone(r.adminUser);
    } catch (err) {
      setError(ERRORS[err instanceof Error ? err.message : ""] ?? "Não deu para ativar agora. Veja a internet e tente de novo.");
      setBusy(false);
    }
  }

  if (!standalone) {
    return (
      <div className="text-center">
        <p className="text-sm font-semibold text-slate-900">Instale o app para ativar</p>
        <p className="text-xs text-slate-500 mt-1">O app de vendas só funciona instalado. Instale e abra pelo ícone Vendas.</p>
        <div className="mt-3">
          <InstallButton />
        </div>
      </div>
    );
  }

  if (identity) {
    return (
      <div className="text-center">
        <p className="text-xs text-slate-500">Ativar este celular para</p>
        <p className="mt-1 text-lg font-extrabold text-slate-900 leading-tight">
          {identity.sellerCode && <span className="text-[var(--full-ink,#067A45)]">{identity.sellerCode} · </span>}
          {identity.sellerName}
        </p>
        {identity.companyName && <p className="text-xs text-slate-500">{identity.companyName}</p>}
        {error && <p className="text-red-600 text-sm mt-2">{error}</p>}
        <button
          type="button"
          disabled={busy}
          onClick={activate}
          className="mt-4 w-full bg-[var(--full-green,#00FF7A)] text-[var(--full-navy,#021F33)] font-extrabold rounded-lg py-3 disabled:opacity-50"
        >
          {busy ? "Ativando..." : "Sou eu, ativar e entrar"}
        </button>
        {!token && (
          <button type="button" onClick={() => setIdentity(null)} className="mt-2 text-xs text-slate-500">
            Não sou eu
          </button>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={preview}>
      <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="v-code">
        Código de ativação
      </label>
      <input
        id="v-code"
        autoCapitalize="characters"
        autoComplete="one-time-code"
        value={code}
        onChange={(e) => setCode(formatCode(e.target.value))}
        placeholder="XXXX-XXXX"
        className="w-full border border-slate-300 rounded-md px-3 py-2.5 text-center text-lg font-bold tracking-[.25em] uppercase"
      />
      <p className="text-xs text-slate-500 mt-1">Veio na mensagem do administrador, junto com o link.</p>
      {error && <p className="text-red-600 text-sm mt-2">{error}</p>}
      <button
        type="submit"
        disabled={busy || code.replace("-", "").length !== 8}
        className="mt-3 w-full bg-[var(--full-green,#00FF7A)] text-[var(--full-navy,#021F33)] font-extrabold rounded-lg py-3 disabled:opacity-50"
      >
        {busy ? "Conferindo..." : "Continuar"}
      </button>
    </form>
  );
}
