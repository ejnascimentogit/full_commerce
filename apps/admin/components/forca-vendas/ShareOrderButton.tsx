"use client";

import { useState } from "react";
import type { Order } from "@ecommerce/types";

// Botão "Enviar espelho pelo WhatsApp": gera o PDF do pedido no aparelho (funciona sem internet) e abre o compartilhar.
export function ShareOrderButton({ order, customerName, phone, className }: { order: Order; customerName?: string; phone?: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          try {
            const { shareOrderPdf } = await import("@/lib/order-pdf");
            const r = await shareOrderPdf(order, { customerName, phone });
            if (r === "fallback") setMsg("PDF baixado: anexe na conversa do WhatsApp que abriu.");
          } catch {
            setMsg("Não deu para gerar o espelho.");
          } finally {
            setBusy(false);
          }
        }}
        className={
          className ??
          "w-full flex items-center justify-center gap-2 bg-[#25D366] hover:brightness-95 disabled:opacity-60 text-white text-sm font-semibold rounded-md py-2.5"
        }
      >
        <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden>
          <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2.2-.6.2-1.1.1-1.2l-.5-.3Z" />
        </svg>
        {busy ? "Gerando…" : "Enviar espelho pelo WhatsApp"}
      </button>
      {msg && <p className="text-xs text-slate-500 mt-1 text-center">{msg}</p>}
    </>
  );
}
