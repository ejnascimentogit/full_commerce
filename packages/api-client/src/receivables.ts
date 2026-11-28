import type { Receivable, ReceivablesSummary } from "@ecommerce/types";

// Regras puras do contas a receber (mesma conta no servidor: supabase/functions/api/index.ts, receivablesSummary).
// Cliente BLOQUEADO = tem título sem baixa com vencimento antes de hoje. Título em aberto que ainda não venceu não bloqueia.

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "Hoje" no fuso de São Paulo, como AAAA-MM-DD (vencimento é data, sem hora). */
export function todayInSaoPaulo(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.UTC(+fromIso.slice(0, 4), +fromIso.slice(5, 7) - 1, +fromIso.slice(8, 10));
  const b = Date.UTC(+toIso.slice(0, 4), +toIso.slice(5, 7) - 1, +toIso.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

export type ReceivableSituation = "pago" | "vencido" | "a_vencer";

export function receivableSituation(r: Pick<Receivable, "paid" | "dueDate">, today: string): ReceivableSituation {
  if (r.paid) return "pago";
  return r.dueDate < today ? "vencido" : "a_vencer";
}

export function receivablesSummary(list: Pick<Receivable, "paid" | "dueDate" | "amount">[], today: string): ReceivablesSummary {
  let openTotal = 0;
  let openCount = 0;
  let overdueTotal = 0;
  let overdueCount = 0;
  let maxDaysOverdue = 0;
  for (const r of list) {
    if (r.paid) continue;
    openTotal += r.amount;
    openCount++;
    if (r.dueDate < today) {
      overdueTotal += r.amount;
      overdueCount++;
      maxDaysOverdue = Math.max(maxDaysOverdue, daysBetween(r.dueDate, today));
    }
  }
  return { openTotal: round2(openTotal), openCount, overdueTotal: round2(overdueTotal), overdueCount, maxDaysOverdue, blocked: overdueCount > 0 };
}

export const RECEIVABLE_SITUATION_LABEL: Record<ReceivableSituation, string> = {
  pago: "Pago",
  vencido: "Vencido",
  a_vencer: "A vencer",
};
