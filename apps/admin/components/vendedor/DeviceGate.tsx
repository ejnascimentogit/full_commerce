"use client";

import { useCallback, useEffect, useState } from "react";
import type { SellerDeviceState } from "@ecommerce/types";
import { apiClient, deviceLabel, getActivationToken, isStandalone, setActivationToken } from "@ecommerce/api-client";
import { InstallButton } from "./InstallButton";

// Trava por aparelho (Configurações -> App de vendas). Com a trava ligada, o app só abre as telas no celular ativado pelo
// link do cadastro do vendedor. Sem internet, vale o último estado guardado (o servidor confere de novo ao sincronizar).
const LAST_STATE = "ecommerce.vendedor.deviceState";

const ERRORS: Record<string, string> = {
  INVALID_ACTIVATION: "Este link/código não é do seu login. Peça um novo ao administrador.",
  ACTIVATION_EXPIRED: "Este link já foi usado ou venceu. Peça um novo ao administrador.",
  WRONG_CODE: "Código errado. Confira a mensagem do administrador.",
  CODE_REQUIRED: "Digite o código de 6 dígitos.",
};

export function DeviceGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SellerDeviceState | null>(() => {
    try {
      const raw = localStorage.getItem(LAST_STATE);
      return raw ? (JSON.parse(raw) as SellerDeviceState) : null;
    } catch {
      return null;
    }
  });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remember = (s: SellerDeviceState) => {
    setState(s);
    try {
      localStorage.setItem(LAST_STATE, JSON.stringify(s));
    } catch {
      /* ignora */
    }
  };

  const activate = useCallback(async (input: { token?: string; code?: string }) => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.activateSellerDevice({ ...input, label: await deviceLabel() });
      setActivationToken(null);
      remember(await apiClient.getSellerDeviceState());
    } catch (e) {
      const codeErr = e instanceof Error ? e.message : "";
      if (input.token) setActivationToken(null);
      setError(ERRORS[codeErr] ?? "Não deu para ativar agora. Confira a internet e tente de novo.");
    } finally {
      setBusy(false);
    }
  }, []);

  const check = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const s = await apiClient.getSellerDeviceState();
      if (!s) return;
      remember(s);
      // Veio pelo link no Android: ativa sozinho na primeira abertura do app instalado.
      const token = getActivationToken();
      if (s.lockOn && s.status !== "ok" && token && isStandalone()) await activate({ token });
    } catch {
      /* sem resposta: fica o último estado */
    }
  }, [activate]);

  useEffect(() => {
    check();
    const onDevice = () => check();
    const onVisible = () => document.visibilityState === "visible" && check();
    window.addEventListener("vendedor:device", onDevice);
    window.addEventListener("online", onDevice);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("vendedor:device", onDevice);
      window.removeEventListener("online", onDevice);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  const blocked = state?.lockOn && (state.status === "not_activated" || state.status === "revoked");
  if (!blocked) return <>{children}</>;

  const standalone = isStandalone();
  return (
    <div className="max-w-sm mx-auto bg-white border border-slate-200 rounded-xl p-5 mt-2 text-center">
      <p className="text-3xl" aria-hidden>
        🔒
      </p>
      <h2 className="text-lg font-bold text-slate-900 mt-1">{state?.status === "revoked" ? "Aparelho desligado" : "Ative este aparelho"}</h2>
      {!standalone ? (
        <>
          <p className="text-sm text-slate-600 mt-2">O app de vendas só funciona instalado no seu celular. Instale e abra pelo ícone Vendas.</p>
          <div className="mt-4">
            <InstallButton />
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-slate-600 mt-2">
            {state?.status === "revoked"
              ? "O administrador desligou este celular. Peça um link novo e digite o código que vier na mensagem."
              : "Abra o link que o administrador mandou ou digite o código de 6 dígitos da mensagem."}
          </p>
          <form
            className="mt-4 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              activate({ code });
            }}
          >
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              placeholder="000000"
              className="flex-1 min-w-0 border border-slate-300 rounded-md px-3 py-2.5 text-center text-lg tracking-[.4em] tabular-nums"
            />
            <button type="submit" disabled={busy || code.length !== 6} className="bg-[#00FF7A] text-[#021F33] font-extrabold rounded-md px-4 disabled:opacity-50">
              {busy ? "…" : "Ativar"}
            </button>
          </form>
        </>
      )}
      {error && <p className="text-sm text-red-700 mt-3">{error}</p>}
    </div>
  );
}
