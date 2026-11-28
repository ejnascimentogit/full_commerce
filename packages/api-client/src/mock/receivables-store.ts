import type { Receivable, ReceivableInput } from "@ecommerce/types";
import { todayInSaoPaulo } from "../receivables";

// Contas a receber do mock (localStorage). Já vem com 2 títulos de demonstração do primeiro cliente: um vencido (pra
// ver o bloqueio) e um a vencer. No real: tabela ecommerce.receivables.
const STORAGE_KEY = "ecommerce.mock.receivables";

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function seed(): Receivable[] {
  const today = todayInSaoPaulo();
  const base = { customerId: "customer-mock-1", paid: false, createdAt: new Date().toISOString(), createdByName: "Financeiro" };
  return [
    { ...base, id: "rec-1", documentNumber: "DUP-1001/1", issueDate: addDays(today, -40), dueDate: addDays(today, -10), amount: 169.45 },
    { ...base, id: "rec-2", documentNumber: "DUP-1001/2", issueDate: addDays(today, -40), dueDate: addDays(today, 20), amount: 169.45 },
    {
      ...base,
      id: "rec-3",
      documentNumber: "DUP-0998/1",
      issueDate: addDays(today, -70),
      dueDate: addDays(today, -40),
      amount: 393.53,
      paid: true,
      paidAmount: 393.53,
      paidAt: addDays(today, -41),
      paidByName: "Financeiro",
    },
  ];
}

function readAll(): Receivable[] {
  if (typeof window === "undefined") return seed();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* recomeça do seed */
  }
  const initial = seed();
  writeAll(initial);
  return initial;
}

function writeAll(list: Receivable[]): void {
  if (typeof window !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function listReceivables(): Receivable[] {
  return readAll();
}

export function createReceivable(input: ReceivableInput, createdByName: string): Receivable {
  const r: Receivable = {
    id: `rec-${Date.now()}`,
    customerId: input.customerId,
    orderId: input.orderId,
    documentNumber: input.documentNumber.trim(),
    issueDate: input.issueDate ?? todayInSaoPaulo(),
    dueDate: input.dueDate,
    amount: Math.round(input.amount * 100) / 100,
    paid: false,
    note: input.note,
    createdByName,
    createdAt: new Date().toISOString(),
  };
  writeAll([...readAll(), r]);
  return r;
}

export function updateReceivable(id: string, patch: Partial<Receivable>): Receivable {
  const list = readAll();
  const i = list.findIndex((r) => r.id === id);
  if (i < 0) throw new Error("NOT_FOUND");
  list[i] = { ...list[i], ...patch };
  writeAll(list);
  return list[i];
}

export function deleteReceivable(id: string): void {
  writeAll(readAll().filter((r) => r.id !== id));
}
