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
