"use client";

import { useEffect, useState } from "react";
import type { SellerAppFeatures } from "@ecommerce/types";
import { apiClient, sellerAppFeatures } from "@ecommerce/api-client";
import { CollapsibleSection } from "./CollapsibleSection";
import { APP_VENDEDOR_VERSIONS } from "@/lib/app-vendedor-versao";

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
    key: "locationTracking",
    label: "Localização da equipe",
    hint: "O app registra onde o vendedor está ao abrir, sincronizar, enviar pedido e a cada 5 min com o app aberto (Portal de vendas → Equipe em campo). O celular pede permissão uma vez. Avise a equipe antes de ligar (LGPD).",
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
      <MinVersionField />
    </CollapsibleSection>
  );
}

// Versão mínima do app: quem estiver abaixo é obrigado a atualizar ao abrir. Use depois de publicar uma correção (ou ao
// voltar para uma versão anterior, baixe o número junto).
function MinVersionField() {
  const [value, setValue] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    apiClient
      .getStoreSettings()
      .then((s) => {
        setValue(s.sellerAppMinVersion ?? "");
        setSaved(s.sellerAppMinVersion ?? "");
      })
      .catch(() => setValue(""));
  }, []);
  if (value === null) return null;
  const valid = value === "" || /^\d+\.\d+\.\d+$/.test(value);
  return (
    <div className="mt-4 border border-slate-200 rounded-lg px-4 py-3">
      <label htmlFor="min-version" className="block text-sm font-medium text-slate-800">
        Versão mínima do app
      </label>
      <p className="text-xs text-slate-500">Abaixo dela, o app pede para atualizar ao abrir. A mais nova hoje é a {APP_VENDEDOR_VERSIONS[0].version}. Vazio = sem exigência.</p>
      <div className="flex gap-2 mt-2">
        <input id="min-version" value={value} onChange={(e) => setValue(e.target.value.trim())} placeholder="ex.: 1.6.0" className="w-32 border border-slate-300 rounded-md px-3 py-1.5 text-sm" />
        <button
          type="button"
          disabled={!valid || value === saved}
          onClick={async () => {
            try {
              const s = await apiClient.updateStoreSettings({ sellerAppMinVersion: value });
              setSaved(s.sellerAppMinVersion ?? "");
              setMsg("Versão mínima salva.");
            } catch {
              setMsg("Não foi possível salvar.");
            }
          }}
          className="bg-brand-600 text-white text-sm rounded-md px-3 py-1.5 disabled:opacity-40"
        >
          Salvar
        </button>
      </div>
      {!valid && <p className="text-xs text-amber-700 mt-1">Use o formato 1.6.0.</p>}
      {msg && <p className="text-xs text-slate-600 mt-1">{msg}</p>}
    </div>
  );
}

