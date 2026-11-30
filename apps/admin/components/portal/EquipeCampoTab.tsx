"use client";

import { useEffect, useState } from "react";
import type { FieldTeamMember } from "@ecommerce/types";
import { apiClient, compareVersions } from "@ecommerce/api-client";
import { APP_VENDEDOR_VERSIONS } from "@/lib/app-vendedor-versao";
import { money } from "@/lib/whatsapp";

// Portal de vendas -> Equipe em campo: último sinal do app de cada pessoa da equipe (abaixo de quem vê), última
// sincronização, versão do app, onde estava (se a empresa ligou a localização) e pedidos de hoje. Atualiza a cada minuto.
const ROLE: Record<FieldTeamMember["role"], string> = { vendedor: "Vendedor", supervisor: "Supervisor", gerente: "Gerente" };
const LATEST = APP_VENDEDOR_VERSIONS[0].version;

function ago(iso?: string): string {
  if (!iso) return "nunca";
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}
const minutes = (iso?: string) => (iso ? (Date.now() - Date.parse(iso)) / 60_000 : Infinity);

export function EquipeCampoTab() {
  const [team, setTeam] = useState<FieldTeamMember[] | null>(null);
  const [error, setError] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      apiClient
        .getFieldTeam()
        .then((t) => alive && (setTeam(t ?? []), setError(false)))
        .catch(() => alive && setError(true));
    load();
    const timer = window.setInterval(() => {
      load();
      tick((n) => n + 1);
    }, 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  if (error && !team) return <p className="text-sm text-red-700">Não deu para carregar a equipe.</p>;
  if (!team) return <p className="text-sm text-slate-500">Carregando…</p>;
  if (team.length === 0)
    return <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-lg p-4">Ninguém da Área de vendas abaixo de você. Cadastre a equipe em Força de vendas → Área de vendas.</p>;

  const onlineNow = team.filter((m) => minutes(m.lastSeenAt) <= 2).length;
  const outdated = team.filter((m) => m.appVersion && compareVersions(m.appVersion, LATEST) < 0).length;
  const lateSync = team.filter((m) => m.hasLogin && minutes(m.lastSyncAt) > 240).length;
  const todayTotal = team.reduce((t, m) => t + m.todayTotal, 0);
  const todayOrders = team.reduce((t, m) => t + m.todayOrders, 0);

  return (
    <div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <Kpi label="App aberto agora" value={`${onlineNow} de ${team.length}`} tone={onlineNow ? "ok" : undefined} />
        <Kpi label="Sem sincronizar há +4 h" value={String(lateSync)} tone={lateSync ? "bad" : undefined} />
        <Kpi label={`Desatualizados (nova: ${LATEST})`} value={String(outdated)} tone={outdated ? "warn" : undefined} />
        <Kpi label="Pedidos de hoje" value={`${todayOrders} · ${money(todayTotal)}`} />
      </div>
      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
              <th className="px-4 py-2.5 font-medium">Pessoa</th>
              <th className="px-4 py-2.5 font-medium">Sinal do app</th>
              <th className="px-4 py-2.5 font-medium">Última sincronização</th>
              <th className="px-4 py-2.5 font-medium">Versão</th>
              <th className="px-4 py-2.5 font-medium">Onde estava</th>
              <th className="px-4 py-2.5 font-medium text-right">Hoje</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {team.map((m) => {
              const live = minutes(m.lastSeenAt) <= 2;
              const syncLate = minutes(m.lastSyncAt) > 240;
              const old = m.appVersion ? compareVersions(m.appVersion, LATEST) < 0 : false;
              return (
                <tr key={m.salesPersonId}>
                  <td className="px-4 py-2.5">
                    <span className="block font-medium text-slate-900">
                      {m.erpCode || String(m.code).padStart(3, "0")} · {m.name}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {ROLE[m.role]}
                      {m.deviceLabel ? ` · ${m.deviceLabel}` : ""}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {!m.hasLogin ? (
                      <span className="text-xs text-slate-400">sem login</span>
                    ) : (
                      <span className={`inline-flex items-center gap-1.5 ${live ? "text-emerald-700 font-medium" : "text-slate-600"}`}>
                        <span className={`w-2 h-2 rounded-full ${live ? "bg-emerald-500" : minutes(m.lastSeenAt) < 60 ? "bg-amber-400" : "bg-slate-300"}`} />
                        {live ? "aberto agora" : `visto ${ago(m.lastSeenAt)}`}
                      </span>
                    )}
                  </td>
                  <td className={`px-4 py-2.5 whitespace-nowrap ${m.hasLogin && syncLate ? "text-red-700 font-medium" : "text-slate-600"}`}>{m.hasLogin ? ago(m.lastSyncAt) : "—"}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {m.appVersion ? (
                      <span className={`text-xs px-2 py-0.5 rounded-full ${old ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-700"}`}>
                        {m.appVersion}
                        {old ? " · desatualizado" : ""}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {m.lat != null && m.lng != null ? (
                      <a href={`https://www.google.com/maps?q=${m.lat},${m.lng}`} target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline">
                        📍 Ver no mapa <span className="text-xs text-slate-500">({ago(m.locatedAt)})</span>
                      </a>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <span className="block font-medium text-slate-900">{money(m.todayTotal)}</span>
                    <span className="block text-xs text-slate-500">
                      {m.todayOrders} {m.todayOrders === 1 ? "pedido" : "pedidos"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-400 mt-2">
        O app manda sinal ao abrir, ao sincronizar, ao enviar pedido e a cada 5 minutos aberto. Com o app fechado não há sinal nem localização. A
        localização só aparece com a chave ligada em Configurações → App de vendas.
      </p>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" | "bad" }) {
  const color = tone === "ok" ? "text-emerald-700" : tone === "warn" ? "text-amber-700" : tone === "bad" ? "text-red-700" : "text-slate-900";
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-bold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}
