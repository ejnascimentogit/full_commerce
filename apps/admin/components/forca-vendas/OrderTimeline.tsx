"use client";

import type { Order, OrderStatus } from "@ecommerce/types";
import { ORDER_STATUS_LABEL } from "@ecommerce/api-client";

const STEPS: OrderStatus[] = ["RELEASED", "ASSEMBLED", "INVOICED", "OUT_FOR_DELIVERY", "DELIVERED"];

// Linha do tempo do pedido (de cima para baixo), com a data e a hora de cada etapa. Bloqueado aparece se aconteceu.
export function OrderTimeline({ order }: { order: Pick<Order, "status" | "statusHistory"> }) {
  const steps: OrderStatus[] =
    order.status === "CANCELLED"
      ? [...new Set(order.statusHistory.map((h) => h.status))]
      : (["BLOCKED", ...STEPS] as OrderStatus[]).filter((st) => st !== "BLOCKED" || order.statusHistory.some((h) => h.status === "BLOCKED"));
  return (
    <ol className="border-l-2 border-slate-200 ml-2 space-y-3" aria-label="Linha do tempo do pedido">
      {steps.map((st) => {
        const when = [...order.statusHistory].reverse().find((h) => h.status === st)?.changedAt;
        const current = order.status === st;
        return (
          <li key={st} className="relative pl-4">
            <span
              className={`absolute -left-[7px] top-1 w-3 h-3 rounded-full ${current ? "bg-brand-600 ring-4 ring-brand-100" : when ? "bg-brand-600" : "bg-slate-300"}`}
              aria-hidden
            />
            <p className={`text-sm ${current ? "font-semibold text-slate-900" : when ? "text-slate-800" : "text-slate-400"}`}>{ORDER_STATUS_LABEL[st]}</p>
            <p className="text-xs text-slate-500">{when ? new Date(when).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "aguardando"}</p>
          </li>
        );
      })}
    </ol>
  );
}
