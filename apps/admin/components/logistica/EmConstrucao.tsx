"use client";

import { AdminShell } from "@/components/AdminShell";

// Tela reservada da área de Logística: mostra o que ela vai fazer enquanto definimos e construímos o conteúdo.
export function EmConstrucao({ title, intro, items }: { title: string; intro: string; items: string[] }) {
  return (
    <AdminShell>
    <div className="max-w-3xl">
      <p className="text-xs font-semibold uppercase tracking-[.08em] text-brand-700">Logística</p>
      <h1 className="text-2xl font-bold text-slate-900 mt-1">{title}</h1>
      <p className="text-sm text-slate-600 mt-2">{intro}</p>
      <div className="mt-6 bg-white border border-slate-200 rounded-lg p-5">
        <p className="text-sm font-semibold text-slate-800 mb-3">O que esta aba vai fazer</p>
        <ul className="space-y-2 text-sm text-slate-600 list-disc pl-5">
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
        <p className="mt-5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
          Em construção: o conteúdo desta aba ainda vai ser definido e aprovado antes de ser feito.
        </p>
      </div>
    </div>
    </AdminShell>
  );
}
