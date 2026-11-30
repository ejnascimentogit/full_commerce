import type { OrderStatus, SalesGoal, SellerAppFeatures, StoreSettings } from "@ecommerce/types";

// Tela Início do app do vendedor: contas puras (sem React, sem rede), pra testar e reaproveitar no app nativo.
// Tudo é calculado sobre os pedidos que o aparelho já tem (carteira, 90 a 180 dias), no fuso de São Paulo.

export const DEFAULT_SELLER_APP: SellerAppFeatures = {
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
};

/** Compara versões "1.6.0": negativo se a < b, zero se iguais, positivo se a > b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number(n) || 0);
  const pb = b.split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Modo supervisor/gerente ligado para esta pessoa: cargo na Área de vendas + chave da empresa + permissão de autorizar. */
export function leaderModeOn(features: SellerAppFeatures, me: { role: string } | null | undefined, canAuthorize: boolean): boolean {
  if (!me || !canAuthorize) return false;
  return (me.role === "supervisor" && features.supervisorMode) || (me.role === "gerente" && features.managerMode);
}

/** Chaves do app com o padrão (tudo desligado) por baixo: empresa sem a configuração salva vê tudo desligado. */
export function sellerAppFeatures(settings?: Pick<StoreSettings, "sellerApp"> | null): SellerAppFeatures {
  return { ...DEFAULT_SELLER_APP, ...(settings?.sellerApp ?? {}) };
}

interface HomeOrder {
  customerId: string;
  total: number;
  status: OrderStatus;
  createdAt: string;
}

/** "AAAA-MM-DD" do instante no fuso de São Paulo. */
export function spDate(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Dia da semana (0 = domingo) de uma data "AAAA-MM-DD". */
function weekday(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Grupos da barra da faixa de resumo: o que está andando, saindo e entregue no mês. */
export type HomeStage = "andamento" | "entrega" | "entregue";
const STAGE_OF: Partial<Record<OrderStatus, HomeStage>> = {
  RELEASED: "andamento",
  ASSEMBLED: "andamento",
  INVOICED: "andamento",
  OUT_FOR_DELIVERY: "entrega",
  DELIVERED: "entregue",
};

export interface SellerHomeSummary {
  monthTotal: number;
  todayTotal: number;
  /** Clientes da carteira com pelo menos 1 pedido válido no mês. */
  positivated: number;
  portfolio: number;
  /** Pedidos do mês por grupo (bloqueados e cancelados ficam fora: bloqueio aparece em Atenção). */
  stages: Record<HomeStage, number>;
}

/** Pedido cancelado não conta como venda. */
const counts = (o: HomeOrder) => o.status !== "CANCELLED";

export function sellerHomeSummary(orders: HomeOrder[], portfolioIds: string[], now: Date = new Date()): SellerHomeSummary {
  const today = spDate(now);
  const month = today.slice(0, 7);
  const mine = new Set(portfolioIds);
  const positivated = new Set<string>();
  const stages: Record<HomeStage, number> = { andamento: 0, entrega: 0, entregue: 0 };
  let monthTotal = 0;
  let todayTotal = 0;
  for (const o of orders) {
    if (!counts(o)) continue;
    const day = spDate(o.createdAt);
    if (day.slice(0, 7) !== month) continue;
    monthTotal += o.total;
    if (day === today) todayTotal += o.total;
    if (mine.has(o.customerId)) positivated.add(o.customerId);
    const stage = STAGE_OF[o.status];
    if (stage) stages[stage] += 1;
  }
  return { monthTotal: round2(monthTotal), todayTotal: round2(todayTotal), positivated: positivated.size, portfolio: mine.size, stages };
}

export interface WeekDay {
  /** "AAAA-MM-DD". */
  date: string;
  /** Inicial do dia da semana (D S T Q Q S S). */
  label: string;
  /** Dia da semana (0 = domingo). */
  weekday: number;
  current: number;
  /** Mesmo dia da semana anterior. */
  previous: number;
}

export interface WeekSeries {
  days: WeekDay[];
  /** Índice do melhor dia dos últimos 7 (null = sem venda). */
  best: number | null;
  /** Variação dos últimos 7 dias sobre os 7 anteriores, em % (null = anteriores sem venda). */
  changePercent: number | null;
}

const LABELS = ["D", "S", "T", "Q", "Q", "S", "S"];

/** Vendas por dia dos últimos 7 dias (terminando hoje) e dos 7 anteriores, para o gráfico da Início. Janela móvel: o
 * gráfico nunca fica vazio no começo da semana. */
export function weekSeries(orders: HomeOrder[], now: Date = new Date()): WeekSeries {
  const today = spDate(now);
  const start = addDays(today, -6);
  const byDay = new Map<string, number>();
  for (const o of orders) {
    if (!counts(o)) continue;
    const day = spDate(o.createdAt);
    byDay.set(day, (byDay.get(day) ?? 0) + o.total);
  }
  const days: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    const wd = weekday(date);
    return { date, label: LABELS[wd], weekday: wd, current: round2(byDay.get(date) ?? 0), previous: round2(byDay.get(addDays(date, -7)) ?? 0) };
  });
  let best: number | null = null;
  days.forEach((d, i) => {
    if (d.current > 0 && (best === null || d.current > days[best].current)) best = i;
  });
  const cur = days.reduce((s, d) => s + d.current, 0);
  const prev = days.reduce((s, d) => s + d.previous, 0);
  const changePercent = prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;
  return { days, best, changePercent };
}

export interface GoalProgress {
  /** % do valor vendido sobre a meta (null = sem meta de valor). */
  valuePercent: number | null;
  /** Quanto falta para a meta de valor (0 quando passou). */
  remaining: number;
  /** % de clientes positivados sobre a meta de positivação (null = sem meta de positivação). */
  positivationPercent: number | null;
}

export function goalProgress(goal: SalesGoal | null | undefined, monthTotal: number, positivated: number): GoalProgress | null {
  if (!goal || (goal.targetValue <= 0 && goal.targetPositivation <= 0)) return null;
  return {
    valuePercent: goal.targetValue > 0 ? Math.round((monthTotal / goal.targetValue) * 100) : null,
    remaining: goal.targetValue > 0 ? round2(Math.max(0, goal.targetValue - monthTotal)) : 0,
    positivationPercent: goal.targetPositivation > 0 ? Math.round((positivated / goal.targetPositivation) * 100) : null,
  };
}

/** Valor curto pra caber na faixa do celular: 2.850 · 35,7 mil · 1,2 mi. */
export function compactMoney(value: number): string {
  return new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: value >= 1000 ? 1 : 0 }).format(value);
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
