"use client";

import { useCallback, useEffect, useState } from "react";
import type { OrderAuthorization } from "@ecommerce/types";
import { apiClient, isNetworkError } from "@ecommerce/api-client";
import { money } from "@/lib/whatsapp";

// App de vendas -> Autorizar (modo supervisor/gerente): pedidos com preço fora da faixa dos vendedores da equipe, para
// autorizar ou recusar pelo celular. É a mesma regra da aba Autorização do Portal de vendas (o servidor só devolve os
// pedidos da hierarquia de quem está logado). Recusar pede observação, que volta para o vendedor; o pedido vira rascunho.
// Precisa de internet: a decisão vale na hora, então não fica na fila do aparelho.
type Tab = "pending" | "decided";

export default function VendedorAutorizar() {
  const [tab, setTab] = useState<Tab>("pending");
  const [pending, setPending] = useState<OrderAuthorization[] | null>(null);
  const [decided, setDecided] = useState<OrderAuthorization[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<OrderAuthorization | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [p, all] = await Promise.all([apiClient.getOrderAuthorizations("pending"), apiClient.getOrderAuthorizations("all")]);
      setPending(p);
      setDecided(all.filter((a) => a.status !== "pending").slice(0, 30));
    } catch (e) {
      setPending([]);
      setError(isNetworkError(e) ? "Sem internet agora. Autorizar precisa de conexão." : "Não deu para carregar os pedidos para autorizar.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function approve(a: OrderAuthorization) {
    setBusy(true);
    try {
      await apiClient.approveOrderAuthorization(a.id);
      setFlash(`Autorizado: pedido de ${a.customerName ?? "cliente"} criado.`);
      await load();
    } catch (e) {
      setFlash(isNetworkError(e) ? "Sem internet: tente de novo quando tiver sinal." : "Não deu para autorizar. Atualize e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    if (!rejecting || !note.trim()) return;
    setBusy(true);
    try {
      await apiClient.rejectOrderAuthorization(rejecting.id, note.trim());
      setFlash(`Recusado: a observação foi para ${rejecting.sellerName ?? "o vendedor"}.`);
      setRejecting(null);
      setNote("");
      await load();
    } catch (e) {
      setFlash(isNetworkError(e) ? "Sem internet: tente de novo quando tiver sinal." : "Não deu para recusar. Atualize e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  const list = tab === "pending" ? pending ?? [] : decided;

  return (
    <div>
      <div className="flex gap-1.5 mb-3">
        {(
          [
            ["pending", "Aguardando", pending?.length ?? 0],
            ["decided", "Decididos", decided.length],
          ] as const
        ).map(([id, label, n]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`text-xs font-medium rounded-full px-3 py-1.5 border ${
              tab === id ? "bg-[var(--full-navy)] text-white border-[var(--full-navy)]" : "bg-white text-slate-600 border-slate-300"
            }`}
          >
            {label} <b className={tab === id ? "text-[var(--full-green)]" : "text-[var(--full-ink)]"}>{n}</b>
          </button>
        ))}
        <button type="button" onClick={load} className="ml-auto text-xs text-slate-500 underline">
          Atualizar
        </button>
      </div>

      {flash && (
        <button type="button" onClick={() => setFlash(null)} className="w-full text-left text-sm bg-green-50 border border-green-200 text-green-800 rounded-lg px-3 py-2 mb-3">
          {flash}
        </button>
      )}
      {error && <p className="text-sm bg-amber-50 border border-amber-300 text-amber-900 rounded-lg px-3 py-2 mb-3">{error}</p>}

      {pending === null ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-lg p-4">
          {tab === "pending" ? "Nenhum pedido esperando sua autorização." : "Nenhuma decisão recente."}
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((a) => {
            const color = a.status === "pending" ? "#B4560F" : a.status === "approved" ? "#067A45" : "#DC2626";
            const open = openId === a.id;
            return (
              <li key={a.id} className="full-stripe bg-white border border-slate-200 rounded-lg p-3" style={{ ["--e" as string]: color }}>
                <button type="button" onClick={() => setOpenId(open ? null : a.id)} className="w-full text-left">
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900 truncate">{a.customerName ?? "Cliente"}</span>
                      <span className="block text-xs text-slate-500">
                        {a.sellerName ?? "Vendedor"} · {new Date(a.createdAt).toLocaleDateString("pt-BR")} · {a.items.length} {a.items.length === 1 ? "item" : "itens"}
                      </span>
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 tabular-nums shrink-0">{money(a.total)}</span>
                  </span>
                  <span className="block text-xs font-semibold text-amber-800 mt-1">
                    {a.issues.length} {a.issues.length === 1 ? "preço fora da regra" : "preços fora da regra"} · {open ? "ocultar" : "ver"} ›
                  </span>
                </button>
                {open && (
                  <ul className="mt-2 border-t border-slate-100 pt-2 space-y-1">
                    {a.issues.map((i, idx) => (
                      <li key={`${i.productId}-${idx}`} className="text-xs">
                        <span className="font-medium text-slate-800">{i.name}</span>
                        <span className="block text-amber-800">{(i as { message?: string }).message ?? i.code}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {a.status !== "pending" ? (
                  <p className={`text-xs mt-2 font-semibold ${a.status === "approved" ? "text-green-700" : "text-red-700"}`}>
                    {a.status === "approved" ? "Autorizado" : "Recusado"}
                    {a.decidedBy ? ` por ${a.decidedBy}` : ""}
                    {a.note ? ` · ${a.note}` : ""}
                  </p>
                ) : (
                  <div className="flex gap-2 mt-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setRejecting(a);
                        setNote("");
                      }}
                      className="flex-1 border-2 border-red-600 text-red-700 font-bold text-sm rounded-lg py-2 disabled:opacity-50"
                    >
                      Recusar
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => approve(a)}
                      className="flex-1 bg-[var(--full-green)] text-[var(--full-navy)] font-extrabold text-sm rounded-lg py-2 disabled:opacity-50"
                    >
                      Autorizar
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {rejecting && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end" onClick={() => !busy && setRejecting(null)}>
          <div className="bg-white w-full rounded-t-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Recusar autorização">
            <h2 className="text-base font-semibold text-slate-900">Recusar o pedido de {rejecting.customerName ?? "cliente"}</h2>
            <p className="text-xs text-slate-500 mt-0.5">A observação vai para {rejecting.sellerName ?? "o vendedor"}, e o pedido volta como rascunho para ele corrigir.</p>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={500}
              autoFocus
              placeholder="Ex.: desconto muito alto, tente até 12%"
              className="w-full mt-3 border border-slate-300 rounded-md px-3 py-2 text-base"
            />
            <div className="flex gap-2 mt-3">
              <button type="button" onClick={() => setRejecting(null)} disabled={busy} className="flex-1 border border-slate-300 rounded-lg py-2.5 text-sm font-medium text-slate-700">
                Voltar
              </button>
              <button type="button" onClick={reject} disabled={busy || !note.trim()} className="flex-1 bg-red-600 text-white rounded-lg py-2.5 text-sm font-bold disabled:opacity-50">
                {busy ? "Enviando…" : "Recusar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
