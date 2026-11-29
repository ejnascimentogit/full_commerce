"use client";

import { useState } from "react";
import type { OfflineSales, OfflineState } from "@ecommerce/api-client";

// Sincronizar (agora no topo do app, padrão Full): envia o que está no aparelho (pedidos e rascunhos) e baixa tudo da
// carteira — clientes, produtos (preço, embalagem, estoque), financeiro, histórico de cada cliente, pedidos e a meta.
// O topo mostra quando foi a última vez; o botão ⟳ roda e a mensagem do resultado aparece logo abaixo.
export function syncWhen(iso?: string): string {
  if (!iso) return "nunca";
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return sameDay ? `hoje às ${time}` : `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${time}`;
}

export function useSync(offline: OfflineSales, state: OfflineState | null, onSynced: () => void) {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const busy = !!state && (state.syncing || state.downloading);
  const never = !state?.lastFullSyncAt;

  async function run() {
    setMessage(null);
    try {
      const r = await offline.syncAll();
      if (r.stoppedBy === "offline") setMessage({ ok: false, text: "Sem internet agora. Os dados do aparelho continuam valendo." });
      else if (r.stoppedBy === "login") setMessage({ ok: false, text: "Seu acesso venceu: entre de novo para sincronizar." });
      else {
        const parts = [r.sent ? `${r.sent} ${r.sent === 1 ? "pedido enviado" : "pedidos enviados"}` : null, r.failed ? `${r.failed} recusado(s)` : null]
          .filter(Boolean)
          .join(" · ");
        setMessage({ ok: !r.failed, text: `Tudo atualizado no aparelho${parts ? ` · ${parts}` : ""}.` });
        onSynced();
      }
    } catch {
      setMessage({ ok: false, text: "Não deu para sincronizar. Tente de novo." });
    }
  }

  const label = busy
    ? state?.syncing
      ? "Enviando pedidos…"
      : "Baixando dados para o aparelho…"
    : never
      ? "Sincronize antes de sair para a rota"
      : `Sincronizado ${syncWhen(state?.lastFullSyncAt)}`;

  return { run, busy, never, label, message, clearMessage: () => setMessage(null) };
}

/** Botão ⟳ do topo. */
export function SyncButton({ busy, onClick, highlight }: { busy: boolean; onClick: () => void; highlight?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-label={busy ? "Sincronizando" : "Sincronizar"}
      title="Sincronizar"
      className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center disabled:opacity-70 ${
        highlight ? "bg-[var(--full-green)] text-[var(--full-navy)]" : "bg-white/10 text-white"
      }`}
    >
      <svg viewBox="0 0 24 24" className={`w-5 h-5 ${busy ? "animate-spin" : ""}`} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path d="M4 4v5h5M20 20v-5h-5M5.1 15a7 7 0 0 0 12.9 1.9M18.9 9A7 7 0 0 0 6 7.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
