"use client";

import { useEffect, useState } from "react";
import type { SellerAccess, SellerActivationLink } from "@ecommerce/types";
import { apiClient } from "@ecommerce/api-client";

// Cadastro do vendedor -> Acesso ao app: aparelho ativado, gerar link (uso único, 48 h, com código de ativação) e
// desligar o aparelho. Com a trava ligada (Configurações -> App de vendas), o app só funciona no celular ativado.
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");

export function SellerAccessSection({ salesPersonId, sellerName, hasLogin }: { salesPersonId: string; sellerName: string; hasLogin: boolean }) {
  const [access, setAccess] = useState<SellerAccess | null>(null);
  const [link, setLink] = useState<SellerActivationLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const load = () => apiClient.getSellerAccess(salesPersonId).then(setAccess).catch(() => setAccess(null));
  useEffect(() => {
    if (hasLogin) load();
  }, [salesPersonId, hasLogin]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!hasLogin) {
    return (
      <Box>
        <p className="text-xs text-slate-500">Escolha e salve o login da equipe para liberar o acesso ao app.</p>
      </Box>
    );
  }

  async function generate() {
    if (access?.device && !confirm("Gerar um link novo desliga o celular ativado agora quando o novo for ativado. Continuar?")) return;
    setBusy(true);
    setMsg(null);
    try {
      setLink(await apiClient.createSellerActivationLink(salesPersonId));
      await load();
    } catch {
      setMsg("Não deu para gerar o link.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!confirm("Desligar o aparelho deste vendedor? Ele só volta a usar o app com um link novo.")) return;
    setBusy(true);
    try {
      await apiClient.revokeSellerDevice(salesPersonId);
      setLink(null);
      await load();
      setMsg("Aparelho desligado.");
    } finally {
      setBusy(false);
    }
  }

  const message = link
    ? `Olá, ${sellerName.split(" ")[0]}! Este é o seu link para ativar o app de vendas (vale para um celular, até ${when(link.expiresAt)}):\n${link.url}\n\nCódigo de ativação: ${link.code}\n\nNão repasse este link nem o código.`
    : "";

  return (
    <Box>
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-800">Acesso ao app</p>
        <span className={`text-[11px] px-2 py-0.5 rounded-full ${access?.lockOn ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
          trava {access?.lockOn ? "ligada" : "desligada"}
        </span>
      </div>
      {!access ? (
        <p className="text-xs text-slate-500 mt-2">Carregando…</p>
      ) : (
        <>
          {access.device ? (
            <div className="mt-2 text-xs text-slate-600">
              <p className="text-sm text-slate-900 font-medium">📱 {access.device.label || "Aparelho ativado"}</p>
              <p>
                Ativado em {when(access.device.activatedAt)} · último uso {when(access.device.lastSeenAt)}
              </p>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">Nenhum aparelho ativado.</p>
          )}
          {access.link && !link && <p className="mt-1 text-xs text-amber-700">Link enviado aguardando ativação (vence {when(access.link.expiresAt)}).</p>}

          {link && (
            <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs">
              <p className="font-semibold text-emerald-800">Link gerado (uso único, vence {when(link.expiresAt)})</p>
              <p className="mt-1 break-all text-slate-700">{link.url}</p>
              <p className="mt-1 text-slate-700">
                Código de ativação: <b className="tracking-widest text-sm">{link.code}</b> <span className="text-slate-500">(o iPhone pede)</span>
              </p>
              <div className="flex gap-2 mt-2">
                <button type="button" onClick={() => navigator.clipboard?.writeText(message).then(() => setMsg("Mensagem copiada."))} className="border border-slate-300 bg-white rounded-md px-3 py-1.5">
                  Copiar
                </button>
                <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className="bg-[#25D366] text-white font-semibold rounded-md px-3 py-1.5">
                  Enviar pelo WhatsApp
                </a>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" disabled={busy} onClick={generate} className="bg-brand-600 hover:bg-brand-700 text-white text-xs font-medium rounded-md px-3 py-2 disabled:opacity-50">
              {access.device ? "Gerar link para outro aparelho" : "Gerar link do app"}
            </button>
            {(access.device || access.link) && (
              <button type="button" disabled={busy} onClick={revoke} className="text-xs text-red-600 border border-red-200 rounded-md px-3 py-2">
                Desligar aparelho
              </button>
            )}
          </div>
          {!access.lockOn && (
            <p className="text-[11px] text-slate-400 mt-2">A trava liga em Configurações → App de vendas. Desligada, o vendedor entra de qualquer aparelho.</p>
          )}
          {access.history.length > 0 && (
            <>
              <button type="button" onClick={() => setShowHistory(!showHistory)} className="text-[11px] text-slate-500 mt-2">
                {showHistory ? "▾" : "▸"} Aparelhos anteriores ({access.history.length})
              </button>
              {showHistory && (
                <ul className="mt-1 space-y-1 text-[11px] text-slate-500">
                  {access.history.map((d) => (
                    <li key={d.id}>
                      {d.label || "Aparelho"} · {when(d.activatedAt)} até {when(d.revokedAt)} ({d.revokedReason})
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
      {msg && <p className="text-xs text-slate-600 mt-2">{msg}</p>}
    </Box>
  );
}

function Box({ children }: { children: React.ReactNode }) {
  return <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">{children}</div>;
}
