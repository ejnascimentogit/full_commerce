"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { DeliveryRegion, Order, SalesPerson } from "@ecommerce/types";
import { apiClient } from "@ecommerce/api-client";
import { money } from "@/lib/whatsapp";
import { salesLabel } from "@/components/SalesRepField";

// Portal de vendas -> Gestão de vendas: vendas (pedidos não cancelados) do período, com totais e ranking por vendedor,
// supervisor, gerente, rota, estado e cidade. A lista de pedidos já vem filtrada pelo servidor pela carteira de quem
// está vendo (supervisor vê a equipe dele, gerente a dele, administrador tudo).
type Periodo = "hoje" | "7d" | "mes" | "90d";
type Origem = "todas" | "painel" | "loja";
type Dimensao = "vendedor" | "supervisor" | "gerente" | "rota" | "estado" | "cidade";

const PERIODOS: [Periodo, string][] = [
  ["hoje", "Hoje"],
  ["7d", "7 dias"],
  ["mes", "Este mês"],
  ["90d", "90 dias"],
];
const ORIGENS: [Origem, string][] = [
  ["todas", "Todas as origens"],
  ["painel", "Vendedores"],
  ["loja", "Loja / app do cliente"],
];
const DIMENSOES: [Dimensao, string][] = [
  ["vendedor", "Vendedor"],
  ["supervisor", "Supervisor"],
  ["gerente", "Gerente"],
  ["rota", "Rota"],
  ["estado", "Estado"],
  ["cidade", "Cidade"],
];
const TOP = 10;

function inicioDoPeriodo(p: Periodo): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (p === "7d") d.setDate(d.getDate() - 6);
  if (p === "mes") d.setDate(1);
  if (p === "90d") d.setDate(d.getDate() - 89);
  return d;
}
const dia = (d: Date) => d.toLocaleDateString("en-CA");

export function GestaoVendasTab() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [team, setTeam] = useState<SalesPerson[]>([]);
  const [regions, setRegions] = useState<DeliveryRegion[]>([]);
  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const [origem, setOrigem] = useState<Origem>("todas");
  const [dim, setDim] = useState<Dimensao>("vendedor");
  const [tabela, setTabela] = useState(false);
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    apiClient.getAdminOrders().then((o) => setOrders(o ?? [])).catch(() => setOrders([]));
    apiClient.getSalesTeam().then(setTeam).catch(() => setTeam([]));
    apiClient.getRegions({ includeInactive: true }).then(setRegions).catch(() => setRegions([]));
  }, []);

  const byId = useMemo(() => new Map(team.map((p) => [p.id, p])), [team]);
  const regionName = useMemo(() => new Map(regions.map((r) => [r.id, r.name])), [regions]);

  const inicio = inicioDoPeriodo(periodo);
  const doPeriodo = (orders ?? []).filter(
    (o) => new Date(o.createdAt) >= inicio && o.status !== "CANCELLED" && (origem === "todas" || (o.origin ?? "loja") === origem),
  );
  const total = doPeriodo.reduce((s, o) => s + o.total, 0);
  const clientes = new Set(doPeriodo.map((o) => o.customerId)).size;
  const bloqueados = doPeriodo.filter((o) => o.status === "BLOCKED").length;

  function chave(o: Order): string {
    const rep = o.salesRepId ? byId.get(o.salesRepId) : undefined;
    const sup = o.salesSupervisorId ? byId.get(o.salesSupervisorId) : rep?.parentId ? byId.get(rep.parentId) : undefined;
    const ger = o.salesManagerId ? byId.get(o.salesManagerId) : sup?.parentId ? byId.get(sup.parentId) : undefined;
    switch (dim) {
      case "vendedor":
        return rep ? salesLabel(rep) : o.origin === "painel" ? o.sellerName ?? "Vendedor sem cadastro" : "Loja (sem vendedor)";
      case "supervisor":
        return sup ? salesLabel(sup) : "Sem supervisor";
      case "gerente":
        return ger ? salesLabel(ger) : "Sem gerente";
      case "rota":
        return (o.regionId && regionName.get(o.regionId)) || "Sem rota";
      case "estado":
        return o.shippingAddress?.state?.toUpperCase() || "Sem estado";
      case "cidade":
        return o.shippingAddress?.city ? `${o.shippingAddress.city}${o.shippingAddress.state ? `/${o.shippingAddress.state.toUpperCase()}` : ""}` : "Sem cidade";
    }
  }

  const ranking = (() => {
    const m = new Map<string, { valor: number; pedidos: number }>();
    for (const o of doPeriodo) {
      const k = chave(o);
      const cur = m.get(k) ?? { valor: 0, pedidos: 0 };
      m.set(k, { valor: cur.valor + o.total, pedidos: cur.pedidos + 1 });
    }
    const rows = [...m.entries()].map(([nome, v]) => ({ nome, ...v })).sort((a, b) => b.valor - a.valor);
    if (rows.length <= TOP) return rows;
    const rest = rows.slice(TOP - 1);
    return [...rows.slice(0, TOP - 1), { nome: `Outros (${rest.length})`, valor: rest.reduce((s, r) => s + r.valor, 0), pedidos: rest.reduce((s, r) => s + r.pedidos, 0) }];
  })();
  const maxRank = Math.max(1, ...ranking.map((r) => r.valor));

  const porDia = (() => {
    const dias: { d: string; label: string; valor: number; pedidos: number }[] = [];
    for (const d = new Date(inicio); d <= new Date(); d.setDate(d.getDate() + 1)) {
      dias.push({ d: dia(d), label: d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }), valor: 0, pedidos: 0 });
    }
    const idx = new Map(dias.map((x, i) => [x.d, i]));
    for (const o of doPeriodo) {
      const i = idx.get(dia(new Date(o.createdAt)));
      if (i != null) {
        dias[i].valor += o.total;
        dias[i].pedidos += 1;
      }
    }
    return dias;
  })();
  const maxDia = Math.max(1, ...porDia.map((x) => x.valor));
  const labelEvery = Math.ceil(porDia.length / 10);

  if (orders === null) return <p className="text-sm text-slate-500">Carregando vendas…</p>;

  const chip = (active: boolean) =>
    `shrink-0 text-xs font-medium rounded-full px-3 py-1.5 border ${active ? "bg-brand-600 text-white border-brand-600" : "bg-white text-slate-600 border-slate-300"}`;

  return (
    <div className="viz-root space-y-4">
      {/* Filtros: uma linha só, acima de tudo. */}
      <div className="flex flex-wrap items-center gap-2">
        {PERIODOS.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setPeriodo(id)} className={chip(periodo === id)}>
            {label}
          </button>
        ))}
        <select value={origem} onChange={(e) => setOrigem(e.target.value as Origem)} className="text-xs border border-slate-300 rounded-full px-3 py-1.5 bg-white">
          {ORIGENS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          ["Vendido", money(total)],
          ["Pedidos", String(doPeriodo.length)],
          ["Ticket médio", money(doPeriodo.length ? total / doPeriodo.length : 0)],
          ["Clientes atendidos", String(clientes)],
        ].map(([label, value]) => (
          <div key={label} className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{value}</p>
          </div>
        ))}
        <Link href="/comercial/vendas" className="bg-white border border-slate-200 rounded-lg p-4 hover:bg-slate-50">
          <p className="text-xs text-slate-500">Bloqueados (financeiro, pagamento, estoque)</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{bloqueados}</p>
        </Link>
      </div>

      <section className="bg-white border border-slate-200 rounded-lg p-4">
        <h3 className="text-sm font-semibold text-slate-900">Vendas por dia</h3>
        <p className="text-xs text-slate-500 mb-3">Valor dos pedidos (sem cancelados). Passe o mouse para ver o dia.</p>
        <div className="relative h-40 flex items-end gap-[2px] border-b border-slate-200" role="img" aria-label="Vendas por dia">
          {porDia.map((x) => (
            <div
              key={x.d}
              className="flex-1 h-full flex items-end relative"
              onMouseEnter={() => setHover(x.d)}
              onMouseLeave={() => setHover(null)}
            >
              <div
                className="w-full rounded-t-[4px]"
                style={{ height: `${(x.valor / maxDia) * 100}%`, minHeight: x.valor ? 2 : 0, background: "var(--series-1)", opacity: hover && hover !== x.d ? 0.45 : 1 }}
              />
              {hover === x.d && (
                <div className="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap bg-slate-900 text-white text-xs rounded-md px-2 py-1 shadow">
                  {x.label}: {money(x.valor)} · {x.pedidos} {x.pedidos === 1 ? "pedido" : "pedidos"}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="flex gap-[2px] mt-1">
          {porDia.map((x, i) => (
            <span key={x.d} className="flex-1 text-[10px] text-slate-400 text-center">
              {i % labelEvery === 0 ? x.label : ""}
            </span>
          ))}
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Vendas por {DIMENSOES.find(([d]) => d === dim)?.[1].toLowerCase()}</h3>
            <p className="text-xs text-slate-500">Maiores {TOP - 1} e o resto somado em “Outros”.</p>
          </div>
          <button type="button" onClick={() => setTabela(!tabela)} className="text-xs text-brand-700 underline">
            {tabela ? "Ver gráfico" : "Ver tabela"}
          </button>
        </div>
        <div className="flex flex-wrap gap-2 mb-4">
          {DIMENSOES.map(([id, label]) => (
            <button key={id} type="button" onClick={() => setDim(id)} className={chip(dim === id)}>
              {label}
            </button>
          ))}
        </div>
        {ranking.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhuma venda no período.</p>
        ) : tabela ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="py-1.5">{DIMENSOES.find(([d]) => d === dim)?.[1]}</th>
                <th className="py-1.5 text-right">Pedidos</th>
                <th className="py-1.5 text-right">Vendido</th>
                <th className="py-1.5 text-right">% do total</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map((r) => (
                <tr key={r.nome} className="border-b border-slate-100">
                  <td className="py-1.5">{r.nome}</td>
                  <td className="py-1.5 text-right">{r.pedidos}</td>
                  <td className="py-1.5 text-right">{money(r.valor)}</td>
                  <td className="py-1.5 text-right">{total ? ((r.valor / total) * 100).toFixed(1).replace(".", ",") : "0"}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ul className="space-y-2">
            {ranking.map((r) => (
              <li key={r.nome} className="grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3 text-sm" title={`${r.nome}: ${money(r.valor)} · ${r.pedidos} pedidos`}>
                <span className="truncate text-slate-700">{r.nome}</span>
                <span className="h-4 rounded-[4px]" style={{ background: "var(--viz-track)" }}>
                  <span className="block h-4 rounded-[4px]" style={{ width: `${(r.valor / maxRank) * 100}%`, background: "var(--series-1)" }} />
                </span>
                <span className="text-slate-900 tabular-nums">
                  {money(r.valor)} <span className="text-xs text-slate-500">· {r.pedidos}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
