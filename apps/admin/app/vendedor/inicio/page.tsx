"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Customer, OrderAuthorization, SalesGoal, SalesOrder, StoreSettings } from "@ecommerce/types";
import { compactMoney, goalProgress, sellerAppFeatures, sellerHomeSummary, weekSeries, type WeekSeries } from "@ecommerce/api-client";
import { money } from "@/lib/whatsapp";
import { useSalesApi } from "@/components/forca-vendas/sales-api-context";
import { useVendedorChrome } from "@/components/vendedor/VendedorShell";

// App do vendedor -> Início (layout da família Full): faixa de resumo no topo (vendido no mês, hoje, positivados e o que
// precisa de atenção), meta do mês (só com a chave ligada e meta cadastrada), atalhos e o gráfico de vendas da semana.
// Tudo sai dos dados que o aparelho já tem, então funciona sem internet. Regra da família Full: nenhum número repete.

const STAGE_COLORS = { andamento: "#5FA8DC", entrega: "#F59E0B", entregue: "var(--full-green)" } as const;
const STAGE_LABELS = { andamento: "Em andamento", entrega: "Em entrega", entregue: "Entregues" } as const;
const WEEKDAY_NAMES = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export default function VendedorInicio() {
  const api = useSalesApi();
  const { setBand, offlineState } = useVendedorChrome();
  const [orders, setOrders] = useState<SalesOrder[] | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [auths, setAuths] = useState<OrderAuthorization[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [goal, setGoal] = useState<SalesGoal | null>(null);
  const queue = offlineState?.queue ?? [];

  useEffect(() => {
    api.getSalesOrders().then((o) => setOrders(o ?? [])).catch(() => setOrders([]));
    api.getSalesCustomers().then((c) => setCustomers(c ?? [])).catch(() => undefined);
    api.getSalesAuthorizations().then((a) => setAuths(a ?? [])).catch(() => undefined);
    api.getStoreSettings().then(setSettings).catch(() => undefined);
    api.getSalesGoal().then(setGoal).catch(() => undefined);
  }, [api, queue.length, offlineState?.lastFullSyncAt]);

  const features = sellerAppFeatures(settings);
  const summary = useMemo(() => sellerHomeSummary(orders ?? [], customers.map((c) => c.id)), [orders, customers]);
  const week = useMemo(() => weekSeries(orders ?? []), [orders]);
  const progress = features.goals ? goalProgress(goal, summary.monthTotal, summary.positivated) : null;

  // Atenção: pedido bloqueado, preço em autorização ou recusado (15 dias) e pedido no aparelho sem subir.
  const attention =
    (orders ?? []).filter((o) => o.status === "BLOCKED").length +
    auths.filter((a) => a.status === "pending" || (a.status === "rejected" && Date.now() - new Date(a.decidedAt ?? a.createdAt).getTime() < 15 * 86_400_000)).length +
    queue.length;

  // A faixa de resumo mora no topo navy (shell); some ao sair da Início.
  useEffect(() => {
    const totalStages = summary.stages.andamento + summary.stages.entrega + summary.stages.entregue;
    setBand(
      <div className="mt-3">
        <div className="grid grid-cols-4 gap-2">
          <Kpi value={orders ? compactMoney(summary.monthTotal) : "…"} label="No mês" tone="dest" />
          <Kpi value={orders ? compactMoney(summary.todayTotal) : "…"} label="Hoje" />
          <Kpi value={`${summary.positivated}/${summary.portfolio}`} label="Positiv." />
          <Kpi value={String(attention)} label="Atenção" tone={attention > 0 ? "alerta" : undefined} />
        </div>
        {totalStages > 0 && (
          <>
            <div className="flex h-1.5 rounded-full overflow-hidden gap-0.5 mt-2.5" aria-hidden>
              {(Object.keys(STAGE_COLORS) as (keyof typeof STAGE_COLORS)[]).map((k) =>
                summary.stages[k] > 0 ? <i key={k} style={{ flex: summary.stages[k], background: STAGE_COLORS[k] }} /> : null,
              )}
            </div>
            <p className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1.5 text-[10.5px] text-white/70">
              {(Object.keys(STAGE_COLORS) as (keyof typeof STAGE_COLORS)[]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1">
                  <i className="w-2 h-2 rounded-full inline-block" style={{ background: STAGE_COLORS[k] }} />
                  {STAGE_LABELS[k]} <b className="text-white">{summary.stages[k]}</b>
                </span>
              ))}
            </p>
          </>
        )}
      </div>,
    );
  }, [setBand, summary, attention, orders]);
  useEffect(() => () => setBand(null), [setBand]);

  return (
    <div className="space-y-2">
      {progress && (
        <section className="bg-white border border-slate-200 rounded-lg p-3 shadow-[0_1px_2px_rgba(2,31,51,.05)]">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Meta do mês</h2>
            {progress.valuePercent != null && <span className="text-sm font-extrabold text-[var(--full-ink)] tabular-nums">{progress.valuePercent}%</span>}
          </div>
          {progress.valuePercent != null && (
            <div className="h-1.5 rounded-full bg-slate-200 mt-2 overflow-hidden" role="progressbar" aria-valuenow={progress.valuePercent} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-[var(--full-ink)]" style={{ width: `${Math.min(100, progress.valuePercent)}%` }} />
            </div>
          )}
          <p className="text-xs text-slate-500 mt-1.5">
            {progress.valuePercent != null && (progress.remaining > 0 ? `faltam ${money(progress.remaining)}` : "meta de valor batida ✓")}
            {progress.valuePercent != null && progress.positivationPercent != null && " · "}
            {progress.positivationPercent != null && `positivação ${progress.positivationPercent}% da meta`}
          </p>
        </section>
      )}

      {attention > 0 && (
        <Link
          href="/vendedor/pedidos?filtro=atencao"
          className="block bg-amber-50 border border-amber-300 text-amber-900 rounded-lg px-3 py-2.5 text-sm font-semibold"
        >
          {/* Sem repetir o número da faixa (regra da família Full). */}
          ⚠ {attention === 1 ? "Um pedido precisa" : "Pedidos precisam"} de atenção · ver ›
        </Link>
      )}

      <nav className="grid grid-cols-3 gap-2" aria-label="Atalhos">
        <Tile href="/vendedor/clientes" label="Clientes" icon="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21a7 7 0 0 1 14 0M16 3.1a4 4 0 0 1 0 7.8M22 21a7 7 0 0 0-4-6.3" />
        <Tile href="/vendedor/pedidos" label="Pedidos" icon="M2 3h3l3 12h11l2-8H6M9 20.5a1 1 0 1 0 0-.01M18 20.5a1 1 0 1 0 0-.01" />
        <Tile href="/vendedor/produtos" label="Produtos" icon="M3 7l9-4 9 4-9 4-9-4ZM3 7v10l9 4 9-4V7M12 11v10" />
        <Tile label="Consultas" icon="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM21 21l-5-5" />
        <Tile label="Objetivos" icon="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" />
        <Tile label="Mensagens" icon="M4 4h16v12H8l-4 4V4Z" />
      </nav>

      <WeekChart week={week} loading={orders === null} />
    </div>
  );
}

function Kpi({ value, label, tone }: { value: string; label: string; tone?: "dest" | "alerta" }) {
  return (
    <div className="min-w-0">
      <b
        className={`block text-[15px] font-extrabold leading-tight tabular-nums truncate ${
          tone === "dest" ? "text-[var(--full-green)]" : tone === "alerta" ? "text-[var(--full-red-soft)]" : "text-white"
        }`}
      >
        {value}
      </b>
      <span className="block text-[9.5px] font-semibold uppercase tracking-[.05em] text-white/70 truncate">{label}</span>
    </div>
  );
}

function Tile({ href, label, icon }: { href?: string; label: string; icon: string }) {
  const body = (
    <>
      <svg viewBox="0 0 24 24" className="w-5 h-5 text-[var(--full-ink)]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={icon} />
      </svg>
      <span className="text-xs font-semibold text-slate-900">{label}</span>
      {!href && <span className="text-[10px] text-slate-400 -mt-0.5">em breve</span>}
    </>
  );
  const cls = "bg-white border border-slate-200 rounded-lg py-2.5 px-1 flex flex-col items-center gap-1 text-center";
  return href ? (
    <Link href={href} className={`${cls} active:bg-slate-50`}>
      {body}
    </Link>
  ) : (
    <div className={`${cls} opacity-70`} aria-disabled>
      {body}
    </div>
  );
}

// Curva suave (Catmull-Rom -> Bézier) passando pelos pontos.
function smoothPath(points: [number, number][]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M${points[0][0]},${points[0][1]}`;
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0]},${p2[1].toFixed(1)}`;
  }
  return d;
}

function WeekChart({ week, loading }: { week: WeekSeries; loading: boolean }) {
  const [sel, setSel] = useState<number | null>(null);
  const W = 320;
  const TOP = 12;
  const BASE = 112;
  const max = Math.max(1, ...week.days.map((d) => Math.max(d.current, d.previous))) * 1.1;
  const x = (i: number) => 12 + (i * (W - 24)) / 6;
  const y = (v: number) => BASE - (v / max) * (BASE - TOP);
  const current = week.days.map((d, i) => [x(i), y(d.current)] as [number, number]);
  const previous = week.days.map((d, i) => [x(i), y(d.previous)] as [number, number]);
  const lastIdx = current.length - 1;
  const hasData = week.days.some((d) => d.current > 0 || d.previous > 0);
  const focus = sel ?? null;
  const day = focus != null ? week.days[focus] : null;
  const fmtDay = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-3 pb-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">Últimos 7 dias</h2>
        <span className="text-[11px] text-slate-500 flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <i className="inline-block w-3 h-[3px] rounded bg-[var(--full-ink)]" />
            agora
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="inline-block w-3 border-t-2 border-dashed border-slate-400" />
            7 dias antes
          </span>
        </span>
      </div>
      {loading ? (
        <p className="text-xs text-slate-500 py-8 text-center">Carregando…</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} 132`} className="w-full h-auto mt-1 select-none" role="img" aria-label="Vendas por dia nos últimos 7 dias e nos 7 anteriores">
            <defs>
              <linearGradient id="week-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--full-green)" stopOpacity=".28" />
                <stop offset="1" stopColor="var(--full-green)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[TOP + 8, (TOP + BASE) / 2].map((gy) => (
              <line key={gy} x1={0} x2={W} y1={gy} y2={gy} stroke="currentColor" className="text-slate-100" strokeWidth={1} />
            ))}
            <line x1={0} x2={W} y1={BASE} y2={BASE} stroke="currentColor" className="text-slate-200" strokeWidth={1} />
            {hasData && (
              <>
                <path d={smoothPath(previous)} fill="none" stroke="#94A3B8" strokeWidth={1.6} strokeDasharray="4 4" />
                {current.length > 1 && (
                  <path d={`${smoothPath(current)} L${current[lastIdx][0]},${BASE} L${current[0][0]},${BASE} Z`} fill="url(#week-fill)" />
                )}
                <path d={smoothPath(current)} fill="none" stroke="var(--full-ink)" strokeWidth={2.2} strokeLinecap="round" />
                {week.best != null && <circle cx={x(week.best)} cy={y(week.days[week.best].current)} r={4.5} fill="var(--full-ink)" stroke="#fff" strokeWidth={2} />}
              </>
            )}
            {focus != null && <line x1={x(focus)} x2={x(focus)} y1={TOP} y2={BASE} stroke="#94A3B8" strokeWidth={1} />}
            {week.days.map((d, i) => (
              <text
                key={d.date}
                x={x(i)}
                y={127}
                textAnchor="middle"
                fontSize={10.5}
                fontWeight={i === week.best || i === focus ? 700 : 400}
                fill={i === week.best || i === focus ? "currentColor" : "#64748B"}
                className="text-slate-900"
              >
                {d.label}
              </text>
            ))}
            {/* Áreas de toque maiores que a marca: uma coluna por dia. */}
            {week.days.map((d, i) => (
              <rect
                key={`hit-${d.date}`}
                x={x(i) - (W - 24) / 12}
                y={0}
                width={(W - 24) / 6}
                height={132}
                fill="transparent"
                onClick={() => setSel(sel === i ? null : i)}
                onMouseEnter={() => setSel(i)}
                onMouseLeave={() => setSel(null)}
              >
                <title>{`${WEEKDAY_NAMES[d.weekday]}: ${money(d.current)}`}</title>
              </rect>
            ))}
          </svg>
          <p className="text-xs text-slate-500 mt-0.5 min-h-[1rem]">
            {day ? (
              <>
                <b className="text-slate-900">
                  {WEEKDAY_NAMES[day.weekday]} {fmtDay(day.date)}
                </b>
                {` · ${money(day.current)}`} · semana anterior {money(day.previous)}
              </>
            ) : !hasData ? (
              "Nenhuma venda nos últimos 14 dias."
            ) : (
              <>
                {week.best != null ? `${WEEKDAY_NAMES[week.days[week.best].weekday]} (${fmtDay(week.days[week.best].date)}) foi o melhor dia` : "Sem venda nos últimos 7 dias"}
                {week.changePercent != null && (
                  <>
                    {" · "}
                    <b className={week.changePercent >= 0 ? "text-[var(--full-ink)]" : "text-red-600"}>
                      {week.changePercent >= 0 ? "+" : ""}
                      {week.changePercent}%
                    </b>{" "}
                    sobre os 7 dias antes
                  </>
                )}
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}
