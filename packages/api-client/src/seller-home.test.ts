import { describe, expect, it } from "vitest";
import { compactMoney, goalProgress, leaderModeOn, sellerAppFeatures, sellerHomeSummary, weekSeries } from "./seller-home";

// 2026-11-27 é sexta. 15h em São Paulo = 18h UTC.
const NOW = new Date("2026-11-27T18:00:00Z");
const o = (customerId: string, total: number, createdAt: string, status = "RELEASED") => ({ customerId, total, createdAt, status: status as never });

describe("sellerAppFeatures", () => {
  it("tudo desligado quando a empresa não configurou", () => {
    expect(sellerAppFeatures(null)).toEqual({
      goals: false,
      commission: false,
      currentAccount: false,
      messages: false,
      supervisorMode: false,
      managerMode: false,
      leaderSellView: false,
      orderOnBehalf: false,
      deviceLock: false,
      locationTracking: false,
    });
    expect(sellerAppFeatures({ sellerApp: { goals: true } as never }).goals).toBe(true);
  });
});

describe("sellerHomeSummary", () => {
  it("soma mês e hoje no fuso de São Paulo, ignora cancelado e conta positivação só da carteira", () => {
    const s = sellerHomeSummary(
      [
        o("a", 100, "2026-11-27T12:00:00Z"),
        o("a", 50, "2026-11-10T12:00:00Z", "DELIVERED"),
        o("b", 70, "2026-11-20T12:00:00Z", "OUT_FOR_DELIVERY"),
        o("c", 999, "2026-11-21T12:00:00Z", "CANCELLED"),
        o("x", 30, "2026-11-22T12:00:00Z"),
        // 00:30 de 1º/11 em SP ainda é outubro? Não: 03:30 UTC de 1º/11 = 00:30 SP, novembro.
        o("a", 10, "2026-11-01T03:30:00Z"),
        // 02:00 UTC de 1º/11 = 23:00 de 31/10 em SP: fica fora do mês.
        o("a", 5, "2026-11-01T02:00:00Z"),
      ],
      ["a", "b", "c"],
      NOW,
    );
    expect(s.monthTotal).toBe(260);
    expect(s.todayTotal).toBe(100);
    expect(s.positivated).toBe(2);
    expect(s.portfolio).toBe(3);
    expect(s.stages).toEqual({ andamento: 3, entrega: 1, entregue: 1 });
  });
});

describe("weekSeries", () => {
  it("últimos 7 dias terminando hoje, melhor dia e comparação com os 7 anteriores", () => {
    const w = weekSeries(
      [
        o("a", 100, "2026-11-23T15:00:00Z"), // segunda
        o("a", 300, "2026-11-27T15:00:00Z"), // sexta (hoje)
        o("a", 200, "2026-11-17T15:00:00Z"), // terça anterior
        o("a", 999, "2026-11-20T15:00:00Z"), // sexta anterior = antes da janela de 14 dias? não: 20/11 é o "anterior" de 27/11
        o("a", 777, "2026-11-13T15:00:00Z"), // fora das duas janelas
      ],
      NOW,
    );
    expect(w.days.map((d) => d.label).join("")).toBe("SDSTQQS");
    expect(w.days[0].date).toBe("2026-11-21");
    expect(w.days[6].date).toBe("2026-11-27");
    expect(w.days[6].current).toBe(300);
    expect(w.days[6].previous).toBe(999);
    expect(w.best).toBe(6);
    // 400 contra 1199 (200 + 999) = -67%
    expect(w.changePercent).toBe(-67);
  });

  it("semana sem venda não tem melhor dia nem variação", () => {
    const w = weekSeries([], NOW);
    expect(w.best).toBeNull();
    expect(w.changePercent).toBeNull();
  });
});

describe("goalProgress", () => {
  it("sem meta ou meta zerada não mostra nada", () => {
    expect(goalProgress(null, 100, 1)).toBeNull();
    expect(goalProgress({ salesPersonId: "1", month: "2026-11", targetValue: 0, targetPositivation: 0 }, 100, 1)).toBeNull();
  });
  it("calcula % e quanto falta", () => {
    expect(goalProgress({ salesPersonId: "1", month: "2026-11", targetValue: 1000, targetPositivation: 4 }, 680, 3)).toEqual({
      valuePercent: 68,
      remaining: 320,
      positivationPercent: 75,
    });
    expect(goalProgress({ salesPersonId: "1", month: "2026-11", targetValue: 500, targetPositivation: 0 }, 800, 3)?.remaining).toBe(0);
  });
});

describe("compactMoney", () => {
  it("encurta milhares", () => {
    expect(compactMoney(2850)).toMatch(/2,9\s?mil/);
    expect(compactMoney(357232)).toMatch(/357,2\s?mil/);
    expect(compactMoney(640)).toBe("640");
  });
});

describe("leaderModeOn", () => {
  const f = { ...sellerAppFeatures(null), supervisorMode: true };
  it("só liga com cargo, chave da empresa e permissão de autorizar", () => {
    expect(leaderModeOn(f, { role: "supervisor" }, true)).toBe(true);
    expect(leaderModeOn(f, { role: "supervisor" }, false)).toBe(false);
    expect(leaderModeOn(f, { role: "gerente" }, true)).toBe(false);
    expect(leaderModeOn({ ...f, managerMode: true }, { role: "gerente" }, true)).toBe(true);
    expect(leaderModeOn(f, { role: "vendedor" }, true)).toBe(false);
    expect(leaderModeOn(f, null, true)).toBe(false);
  });
});

describe("compareVersions", () => {
  it("compara por número, não por texto", async () => {
    const { compareVersions } = await import("./seller-home");
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.6.0", "1.6.0")).toBe(0);
    expect(compareVersions("1.5.2", "1.6.0")).toBeLessThan(0);
  });
});
