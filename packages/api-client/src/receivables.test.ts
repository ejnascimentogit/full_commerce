import { describe, expect, it } from "vitest";
import { daysBetween, receivableSituation, receivablesSummary, todayInSaoPaulo } from "./receivables";

describe("contas a receber", () => {
  const today = "2026-11-28";
  const list = [
    { amount: 100, dueDate: "2026-11-20", paid: false }, // vencido 8 dias
    { amount: 50.5, dueDate: "2026-11-27", paid: false }, // vencido 1 dia
    { amount: 200, dueDate: "2026-11-28", paid: false }, // vence hoje: ainda não vencido
    { amount: 300, dueDate: "2026-12-10", paid: false },
    { amount: 999, dueDate: "2026-10-01", paid: true },
  ];

  it("bloqueia só com título vencido sem baixa; vencendo hoje não bloqueia", () => {
    expect(receivablesSummary(list, today)).toEqual({
      openTotal: 650.5,
      openCount: 4,
      overdueTotal: 150.5,
      overdueCount: 2,
      maxDaysOverdue: 8,
      blocked: true,
    });
    expect(receivablesSummary(list.slice(2), today).blocked).toBe(false);
    expect(receivablesSummary([], today)).toMatchObject({ blocked: false, openTotal: 0 });
  });

  it("situação do título", () => {
    expect(receivableSituation({ paid: true, dueDate: "2026-01-01" }, today)).toBe("pago");
    expect(receivableSituation({ paid: false, dueDate: "2026-11-27" }, today)).toBe("vencido");
    expect(receivableSituation({ paid: false, dueDate: "2026-11-28" }, today)).toBe("a_vencer");
  });

  it("datas no fuso de São Paulo", () => {
    expect(todayInSaoPaulo(new Date("2026-11-29T02:00:00Z"))).toBe("2026-11-28"); // 23h em SP
    expect(daysBetween("2026-11-20", "2026-11-28")).toBe(8);
    expect(daysBetween("2026-02-27", "2026-03-01")).toBe(2);
  });
});
