"use client";

import { useCallback, useEffect, useState } from "react";
import type { SellerDeviceState } from "@ecommerce/types";
import { apiClient } from "@ecommerce/api-client";
import { useAdminAuth } from "@/lib/admin-auth-context";
import { ActivationCard } from "./ActivationCard";

// Trava por aparelho (Configurações -> App de vendas). Com a trava ligada, quem entrou por e-mail e senha num celular não
// ativado vê só a ativação (link/código). Sem internet, vale o último estado guardado; o servidor confere de novo.
const LAST_STATE = "ecommerce.vendedor.deviceState";

export function DeviceGate({ children }: { children: React.ReactNode }) {
  const { acceptSession } = useAdminAuth();
  const [state, setState] = useState<SellerDeviceState | null>(() => {
    try {
      const raw = localStorage.getItem(LAST_STATE);
      return raw ? (JSON.parse(raw) as SellerDeviceState) : null;
    } catch {
      return null;
    }
  });

  const check = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const s = await apiClient.getSellerDeviceState();
      if (!s) return;
      setState(s);
      try {
        localStorage.setItem(LAST_STATE, JSON.stringify(s));
      } catch {
        /* ignora */
      }
    } catch {
      /* sem resposta: fica o último estado */
    }
  }, []);

  useEffect(() => {
    check();
    const onVisible = () => document.visibilityState === "visible" && check();
    window.addEventListener("vendedor:device", check);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("vendedor:device", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  const blocked = state?.lockOn && (state.status === "not_activated" || state.status === "revoked");
  if (!blocked) return <>{children}</>;

  return (
    <div className="max-w-sm mx-auto bg-white border border-slate-200 rounded-xl p-5 mt-2">
      <p className="text-center text-3xl" aria-hidden>
        🔒
      </p>
      <h2 className="text-center text-lg font-bold text-slate-900 mt-1">{state?.status === "revoked" ? "Aparelho desligado" : "Ative este celular"}</h2>
      <p className="text-center text-sm text-slate-600 mt-1 mb-4">
        {state?.status === "revoked"
          ? "O administrador desligou este celular. Peça um link novo."
          : "A empresa liberou o app só no celular ativado. Use o link ou o código que o administrador mandou."}
      </p>
      <ActivationCard
        onDone={(u) => {
          acceptSession(u);
          check();
        }}
      />
    </div>
  );
}
