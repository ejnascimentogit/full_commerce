"use client";

import Link from "next/link";
import { APP_VENDEDOR_VERSION } from "@/lib/app-vendedor-versao";

// App do vendedor -> Mais: o que não cabe nas abas de baixo. Produtos já funciona; o resto entra nas próximas fases.
const ITEMS: { href?: string; label: string; hint: string; icon: string }[] = [
  { href: "/vendedor/produtos", label: "Produtos", hint: "Tabela de preços, estoque e embalagens", icon: "M3 7l9-4 9 4-9 4-9-4ZM3 7v10l9 4 9-4V7M12 11v10" },
  { label: "Consultas", hint: "Títulos em aberto, positivação, promoções", icon: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM21 21l-5-5" },
  { label: "Objetivos", hint: "Metas do mês em detalhe", icon: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z" },
  { label: "Mensagens", hint: "Recados da empresa para a equipe", icon: "M4 4h16v12H8l-4 4V4Z" },
];

export default function VendedorMais() {
  return (
    <>
    <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
      {ITEMS.map((it) => {
        const body = (
          <>
            <svg viewBox="0 0 24 24" className="w-5 h-5 text-[var(--full-ink)] shrink-0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={it.icon} />
            </svg>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-slate-900">{it.label}</span>
              <span className="block text-xs text-slate-500 truncate">{it.hint}</span>
            </span>
            {it.href ? <span className="text-slate-400" aria-hidden>›</span> : <span className="text-[11px] text-slate-400">em breve</span>}
          </>
        );
        return (
          <li key={it.label}>
            {it.href ? (
              <Link href={it.href} className="flex items-center gap-3 px-4 py-3 active:bg-slate-50">
                {body}
              </Link>
            ) : (
              <div className="flex items-center gap-3 px-4 py-3 opacity-70" aria-disabled>
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ul>
    <p className="text-center text-xs text-slate-400 mt-4">App de vendas · versão {APP_VENDEDOR_VERSION}</p>
    </>
  );
}
