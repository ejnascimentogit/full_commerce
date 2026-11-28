"use client";

import Link from "next/link";
import type { OfflineSales, OfflineState } from "@ecommerce/api-client";

// Faixa de situação do app do vendedor: sem internet (e de quando são os dados na tela), pedidos esperando sinal,
// pedidos recusados na sincronização e login vencido. Some quando está tudo em dia.
export function OfflineBar({ offline, state }: { offline: OfflineSales; state: OfflineState | null }) {
  if (!state) return null;
  const pending = state.queue.filter((q) => q.status === "pending").length;
  const failed = state.queue.filter((q) => q.status === "failed").length;
  const waiting = pending + state.pendingDrafts;
  const since = state.lastOnlineAt
    ? new Date(state.lastOnlineAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : null;

  if (state.online && !waiting && !failed && !state.needsLogin) return null;
  return (
    <div className="space-y-2 mb-4">
      {!state.online && (
        <div className="rounded-lg bg-slate-800 text-white px-3 py-2.5 text-sm">
          <p className="font-semibold">📶 Sem internet</p>
          <p className="text-xs text-slate-300">
            Mostrando os dados salvos{since ? ` em ${since}` : ""}. Pode digitar pedidos: eles ficam no aparelho e vão sozinhos quando o sinal voltar.
          </p>
        </div>
      )}
      {waiting > 0 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 text-sm flex items-center gap-3">
          <p className="flex-1 text-amber-900">
            {pending > 0 && `${pending} ${pending === 1 ? "pedido aguardando" : "pedidos aguardando"} envio`}
            {pending > 0 && state.pendingDrafts > 0 && " · "}
            {state.pendingDrafts > 0 && `${state.pendingDrafts} ${state.pendingDrafts === 1 ? "rascunho" : "rascunhos"} no aparelho`}
          </p>
          <button
            type="button"
            disabled={state.syncing}
            onClick={() => offline.sync().catch(() => undefined)}
            className="shrink-0 bg-amber-600 text-white text-xs font-semibold rounded-md px-3 py-1.5 disabled:opacity-60"
          >
            {state.syncing ? "Enviando…" : "Enviar agora"}
          </button>
        </div>
      )}
      {failed > 0 && (
        <Link href="/vendedor/pedidos" className="block rounded-lg bg-red-50 border border-red-200 px-3 py-2.5 text-sm text-red-800">
          ⚠️ {failed} {failed === 1 ? "pedido foi recusado" : "pedidos foram recusados"} ao enviar. Toque para ver e corrigir.
        </Link>
      )}
      {state.needsLogin && (
        <Link href="/vendedor/entrar?renovar=1" className="block rounded-lg bg-red-50 border border-red-200 px-3 py-2.5 text-sm text-red-800">
          🔒 Seu acesso venceu. Toque para entrar de novo — a fila continua guardada.
        </Link>
      )}
    </div>
  );
}
