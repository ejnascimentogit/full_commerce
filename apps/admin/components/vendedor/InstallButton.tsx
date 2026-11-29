"use client";

import { useEffect, useState } from "react";

// Botão "Instalar o app" já na tela de entrada (antes do login), pra quem abre o link pelo Chrome/Google não precisar
// achar o menu ⋮. Android/Chrome: abre a janela nativa de instalação (beforeinstallprompt). iPhone/Safari: não existe
// esse botão no navegador, então mostra o passo a passo. Aberto como app (já instalado): não mostra nada.
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: "accepted" | "dismissed" }> };

export function InstallButton() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [mode, setMode] = useState<"hidden" | "android" | "ios" | "done">("hidden");

  useEffect(() => {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) return;
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
      setMode("ios");
      return;
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as InstallPromptEvent);
      setMode("android");
    };
    const onInstalled = () => {
      setPromptEvent(null);
      setMode("done");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (mode === "hidden") return null;
  if (mode === "done") {
    return <p className="text-sm text-[var(--full-green)] font-semibold mt-5 text-center">App instalado ✓ Procure o ícone Vendas no celular.</p>;
  }
  if (mode === "ios") {
    return (
      <p className="text-xs text-white/75 mt-5 text-center max-w-sm leading-relaxed">
        Para instalar no iPhone: no Safari, toque em <b className="text-white">Compartilhar</b> (quadrado com seta) e em{" "}
        <b className="text-white">Adicionar à Tela de Início</b>.
      </p>
    );
  }
  return (
    <button
      type="button"
      onClick={async () => {
        if (!promptEvent) return;
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice?.catch(() => undefined);
        if (choice?.outcome === "accepted") setMode("done");
      }}
      className="mt-5 inline-flex items-center gap-2 rounded-lg border-2 border-[var(--full-green)] text-[var(--full-green)] font-bold text-sm px-4 py-2.5"
    >
      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14" />
      </svg>
      Instalar o app no celular
    </button>
  );
}
