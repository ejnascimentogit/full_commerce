"use client";

import { useState } from "react";
import type { OfflineSales, OfflineState } from "@ecommerce/api-client";

// Faixa do botão Sincronizar: envia o que está no aparelho (pedidos e rascunhos) e baixa tudo da carteira — clientes,
// produtos (preço, embalagem, estoque), financeiro e histórico de cada cliente, pedidos. Mostra quando foi a última vez.
function when(iso?: string): string {
  if (!iso) return "nunca";
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return sameDay ? `hoje às ${time}` : `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${time}`;
}

export function SyncBar({ offline, state, onSynced }: { offline: OfflineSales; state: OfflineState | null; onSynced: () => void }) {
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

  return (
    <div className={`rounded-lg border px-3 py-2.5 mb-3 ${never ? "bg-amber-50 border-amber-200" : "bg-white border-slate-200"}`}>
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0 text-xs">
          <p className="font-semibold text-slate-800">
            {busy ? (state?.syncing ? "Enviando pedidos…" : "Baixando dados para o aparelho…") : `Última sincronização: ${when(state?.lastFullSyncAt)}`}
          </p>
          <p className="text-slate-500">
            {never ? "Sincronize com internet antes de sair para a rota." : "Clientes, produtos, preços, estoque e financeiro guardados no celular."}
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={busy}
          className="shrink-0 inline-flex items-center gap-1.5 bg-brand-600 text-white text-xs font-semibold rounded-md px-3 py-2 disabled:opacity-60"
        >
          <svg viewBox="0 0 24 24" className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path d="M4 4v5h5M20 20v-5h-5M5.1 15a7 7 0 0 0 12.9 1.9M18.9 9A7 7 0 0 0 6 7.1" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {busy ? "Sincronizando" : "Sincronizar"}
        </button>
      </div>
      {message && <p className={`text-xs mt-1.5 ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>}
    </div>
  );
}
