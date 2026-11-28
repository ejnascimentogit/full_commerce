"use client";

import { useEffect, useState } from "react";

// Convite pra instalar o app do vendedor na tela inicial. Android/Chrome: botão que abre o "Instalar" do navegador.
// iPhone: o Safari não tem esse botão, então mostra o passo a passo (Compartilhar -> Adicionar à Tela de Início).
// Some quando já está instalado (aberto como app) ou depois que o vendedor fecha o aviso.
const DISMISS_KEY = "ecommerce.vendedor.installDismissed";

type InstallPromptEvent = Event & { prompt: () => Promise<void> };

export function InstallBanner() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      dismissed = false;
    }
    if (standalone || dismissed) return;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    setIsIos(ios);
    if (ios) setVisible(true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as InstallPromptEvent);
      setVisible(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  function close() {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* sem armazenamento: só esconde agora */
    }
  }

  if (!visible) return null;
  return (
    <div className="bg-brand-50 border border-brand-100 rounded-lg p-3 mb-4 flex items-start gap-3">
      <div className="flex-1 text-sm text-slate-700">
        <p className="font-semibold text-slate-900">Instale o app de vendas</p>
        {isIos ? (
          <p className="text-xs mt-0.5">No Safari, toque em Compartilhar (quadrado com seta) e depois em &ldquo;Adicionar à Tela de Início&rdquo;.</p>
        ) : (
          <p className="text-xs mt-0.5">Fica na tela inicial e abre direto, sem a barra do navegador.</p>
        )}
      </div>
      {promptEvent && (
        <button
          type="button"
          onClick={async () => {
            await promptEvent.prompt();
            close();
          }}
          className="bg-brand-600 text-white text-sm font-medium rounded-md px-3 py-1.5 shrink-0"
        >
          Instalar
        </button>
      )}
      <button type="button" onClick={close} className="text-slate-400 text-lg leading-none px-1" aria-label="Fechar aviso">
        ×
      </button>
    </div>
  );
}
