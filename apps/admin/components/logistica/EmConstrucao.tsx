"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AdminShell } from "@/components/AdminShell";

export type SubTab = { href: string; label: string };

// Tela reservada (Logística, Marketing...): mostra o que ela vai fazer enquanto definimos e construímos o conteúdo.
export function EmConstrucao({
  title,
  intro,
  items,
  tabs,
  section = "Logística",
}: {
  title: string;
  intro: string;
  items: string[];
  tabs?: SubTab[];
  section?: string;
}) {
  const pathname = usePathname();
  return (
    <AdminShell>
    <div className="max-w-3xl">
      <p className="text-xs font-semibold uppercase tracking-[.08em] text-brand-700">{section}</p>
      <h1 className="text-2xl font-bold text-slate-900 mt-1">{title}</h1>
      {tabs && (
        <nav className="mt-4 flex gap-1 border-b border-slate-200">
          {tabs.map((t) => {
            const active = pathname === t.href;
            return (
              <Link
                key={t.href}
                href={t.href}
                className={`px-3 py-2 text-sm font-medium -mb-px border-b-2 ${active ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
      )}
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
