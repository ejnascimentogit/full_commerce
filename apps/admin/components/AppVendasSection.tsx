"use client";

import { useEffect, useState } from "react";
import type { SellerAppFeatures } from "@ecommerce/types";
import { apiClient, sellerAppFeatures } from "@ecommerce/api-client";
import { CollapsibleSection } from "./CollapsibleSection";

// Configurações -> App de vendas: recursos do app do vendedor que nascem desligados. Desligado = o card some do app.
// Só a meta já funciona (cadastro em Força de vendas -> Área de vendas -> Metas); as outras chaves ficam prontas para as
// próximas fases, quando definirmos a regra de cada uma.
const ITEMS: { key: keyof SellerAppFeatures; label: string; hint: string; ready: boolean }[] = [
  { key: "goals", label: "Meta do mês", hint: "Mostra no Início a barra de % da meta e quanto falta. A meta de cada vendedor é cadastrada em Área de vendas → Metas.", ready: true },
  { key: "commission", label: "Comissão prevista", hint: "Regra de comissão ainda a definir.", ready: false },
  { key: "currentAccount", label: "Saldo de conta corrente (flex)", hint: "Saldo de desconto/acréscimo do vendedor. Regra ainda a definir.", ready: false },
  { key: "messages", label: "Mensagens para a equipe", hint: "Recados da empresa lidos no app. Ainda a definir.", ready: false },
  {
    key: "supervisorMode",
    label: "Modo supervisor no app",
    hint: "Quem é supervisor na Área de vendas e tem a permissão \"Autorizar preço\" ganha a aba Autorizar no app: aprova ou recusa preço fora da faixa pelo celular.",
    ready: true,
  },
  { key: "managerMode", label: "Modo gerente no app", hint: "O mesmo do supervisor, para quem é gerente (vê a equipe inteira abaixo dele).", ready: true },
  {
    key: "leaderSellView",
    label: "Supervisor/gerente alterna \"minha equipe\" e \"minhas vendas\"",
    hint: "Para quem também vende. Chega junto com a aba Equipe.",
    ready: false,
  },
  {
    key: "deviceLock",
    label: "Trava por aparelho",
    hint: "O app só funciona no celular ativado pelo link do cadastro do vendedor (Área de vendas → vendedor → Acesso ao app). Ligue depois de mandar o link para a equipe: quem não ativou fica bloqueado até ativar.",
    ready: true,
  },
  {
    key: "orderOnBehalf",
    label: "Supervisor/gerente digita pedido no nome do vendedor",
    hint: "O pedido sai no nome do vendedor do cliente, com o supervisor registrado como quem digitou.",
    ready: false,
  },
];

export function AppVendasSection() {
  const [features, setFeatures] = useState<SellerAppFeatures | null>(null);
  const [saving, setSaving] = useState<keyof SellerAppFeatures | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    apiClient
      .getStoreSettings()
      .then((s) => setFeatures(sellerAppFeatures(s)))
      .catch(() => setMessage({ ok: false, text: "Não deu para carregar as chaves do app." }));
  }, []);

  async function toggle(key: keyof SellerAppFeatures, value: boolean) {
    if (!features) return;
    setSaving(key);
    setMessage(null);
    try {
      const saved = await apiClient.updateStoreSettings({ sellerApp: { ...features, [key]: value } });
      setFeatures(sellerAppFeatures(saved));
      setMessage({ ok: true, text: "Configuração salva. O vendedor vê na próxima sincronização." });
    } catch {
      setMessage({ ok: false, text: "Não foi possível salvar." });
    } finally {
      setSaving(null);
    }
  }

  return (
    <CollapsibleSection expandKey="app-vendas" title="App de vendas" className="bg-white border border-slate-200 shadow-md rounded-lg p-5 mt-6 max-w-xl">
      <p className="text-sm text-slate-500 mb-4">Recursos do app do vendedor. Tudo começa desligado; ligue quando a regra estiver pronta para a sua empresa.</p>
      {!features ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : (
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {ITEMS.map((it) => (
            <li key={it.key} className="flex items-start gap-3 px-4 py-3">
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium text-slate-800">
                  {it.label}
                  {!it.ready && <span className="ml-2 text-[11px] font-normal text-slate-400">em breve</span>}
                </span>
                <span className="block text-xs text-slate-500">{it.hint}</span>
              </span>
              <label className="inline-flex items-center gap-2 text-sm shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  role="switch"
                  className="w-4 h-4 accent-brand-600"
                  checked={features[it.key]}
                  disabled={saving !== null}
                  onChange={(e) => toggle(it.key, e.target.checked)}
                />
                <span className={features[it.key] ? "text-green-700 font-medium" : "text-slate-500"}>{features[it.key] ? "Ligado" : "Desligado"}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {message && <p className={`text-sm mt-3 ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>}
    </CollapsibleSection>
  );
}
