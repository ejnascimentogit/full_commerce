"use client";

import { useEffect, useState } from "react";
import type { StockErpSystem, StockSource, StockSourceSettings } from "@ecommerce/types";
import { apiClient } from "@ecommerce/api-client";
import { CollapsibleSection } from "./CollapsibleSection";

// Configurações -> Estoque: de onde vem o saldo. Por enquanto só guarda a escolha; a leitura do ERP e a importação
// da planilha entram nas próximas etapas (cada sistema tem a sua integração).

const SOURCES: { value: StockSource; label: string; hint: string }[] = [
  {
    value: "full",
    label: "Controlado no Full Commerce",
    hint: "O saldo muda pela Entrada de mercadoria, pelo Ajuste de estoque e pelas vendas (Logística → Controle de estoque).",
  },
  {
    value: "erp",
    label: "Vem do ERP (integração)",
    hint: "O ERP é o dono do saldo: o Full só lê e mostra. Entrada e ajuste são feitos no ERP.",
  },
  {
    value: "spreadsheet",
    label: "Planilha do cliente (Excel/CSV)",
    hint: "O cliente envia um arquivo com o saldo de cada produto e o Full atualiza a partir dele.",
  },
];

const ERP_SYSTEMS: { value: StockErpSystem; label: string }[] = [
  { value: "winthor", label: "WinThor (TOTVS)" },
  { value: "sankhya", label: "Sankhya" },
  { value: "protheus", label: "Protheus (TOTVS)" },
  { value: "omie", label: "Omie" },
  { value: "bling", label: "Bling" },
  { value: "api", label: "API própria do cliente" },
  { value: "other", label: "Outro sistema" },
];

const SYNC: { value: number; label: string }[] = [
  { value: 15, label: "A cada 15 minutos" },
  { value: 30, label: "A cada 30 minutos" },
  { value: 60, label: "A cada 1 hora" },
  { value: 240, label: "A cada 4 horas" },
  { value: 1440, label: "1 vez por dia" },
];

function downloadTemplate() {
  const csv = "codigo;codigo_cliente;estoque;unidade\n100001;;150;UN\n100002;ABC-22;32,5;KG\n";
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "modelo-estoque.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export function EstoqueSection() {
  const [saved, setSaved] = useState<StockSourceSettings | null>(null);
  const [draft, setDraft] = useState<StockSourceSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    apiClient
      .getStoreSettings()
      .then((s) => {
        const v = s.stockSource ?? { source: "full" as const };
        setSaved(v);
        setDraft(v);
      })
      .catch(() => setMessage({ ok: false, text: "Não deu para carregar a configuração de estoque." }));
  }, []);

  const changed = JSON.stringify(saved) !== JSON.stringify(draft);
  const invalid = draft?.source === "erp" && (!draft.erpSystem || (draft.erpSystem === "other" && !draft.erpName?.trim()));

  async function save() {
    if (!draft || invalid) return;
    setSaving(true);
    setMessage(null);
    try {
      const clean: StockSourceSettings =
        draft.source === "erp"
          ? { source: "erp", erpSystem: draft.erpSystem, erpName: draft.erpSystem === "other" ? draft.erpName : undefined, syncMinutes: draft.syncMinutes ?? 60 }
          : { source: draft.source };
      const s = await apiClient.updateStoreSettings({ stockSource: clean });
      setSaved(s.stockSource);
      setDraft(s.stockSource);
      setMessage({ ok: true, text: "Origem do estoque salva." });
    } catch {
      setMessage({ ok: false, text: "Não foi possível salvar." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <CollapsibleSection expandKey="estoque" title="Estoque" className="bg-white border border-slate-200 shadow-md rounded-lg p-5 mt-6 max-w-xl">
      <p className="text-sm text-slate-500 mb-4">De onde vem o saldo de estoque da empresa. Vale para a loja e para o app de vendas.</p>
      {!draft ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : (
        <div className="space-y-3">
          <div className="space-y-2">
            {SOURCES.map((s) => (
              <label
                key={s.value}
                className={`flex items-start gap-3 rounded-lg border px-4 py-3 cursor-pointer ${draft.source === s.value ? "border-brand-500 bg-brand-50" : "border-slate-200"}`}
              >
                <input
                  type="radio"
                  name="stock-source"
                  className="mt-1 accent-brand-600"
                  checked={draft.source === s.value}
                  onChange={() => setDraft({ ...draft, source: s.value })}
                />
                <span>
                  <span className="block text-sm font-medium text-slate-800">{s.label}</span>
                  <span className="block text-xs text-slate-500">{s.hint}</span>
                </span>
              </label>
            ))}
          </div>

          {draft.source === "erp" && (
            <div className="rounded-lg border border-slate-200 p-4 space-y-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Sistema</label>
                <select
                  value={draft.erpSystem ?? ""}
                  onChange={(e) => setDraft({ ...draft, erpSystem: (e.target.value || undefined) as StockErpSystem | undefined })}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                >
                  <option value="">Escolha o sistema…</option>
                  {ERP_SYSTEMS.map((e) => (
                    <option key={e.value} value={e.value}>
                      {e.label}
                    </option>
                  ))}
                </select>
              </div>
              {draft.erpSystem === "other" && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Nome do sistema</label>
                  <input
                    value={draft.erpName ?? ""}
                    maxLength={60}
                    onChange={(e) => setDraft({ ...draft, erpName: e.target.value })}
                    className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Atualizar o saldo</label>
                <select
                  value={draft.syncMinutes ?? 60}
                  onChange={(e) => setDraft({ ...draft, syncMinutes: Number(e.target.value) })}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
                >
                  {SYNC.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                Conexão com o ERP: em breve. A integração de cada sistema (endereço, usuário e chave da API) é configurada aqui quando ficar pronta.
              </p>
            </div>
          )}

          {draft.source === "spreadsheet" && (
            <div className="rounded-lg border border-slate-200 p-4 space-y-2">
              <p className="text-sm text-slate-700">
                Colunas do arquivo: <strong>codigo</strong> (código do produto no Full) ou <strong>codigo_cliente</strong> (código no sistema do cliente),{" "}
                <strong>estoque</strong> e <strong>unidade</strong> (UN, KG, CX…; convertida para a unidade base).
              </p>
              <button type="button" onClick={downloadTemplate} className="text-sm font-medium text-brand-700 hover:underline">
                Baixar modelo da planilha
              </button>
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                Importar o arquivo: em breve. Vai mostrar a prévia (produtos encontrados, não encontrados e a diferença de saldo) antes de confirmar.
              </p>
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={!changed || invalid || saving}
              className="bg-brand-600 text-white text-sm font-semibold rounded-md px-4 py-2 hover:bg-brand-700 disabled:opacity-40"
            >
              {saving ? "Salvando…" : "Salvar"}
            </button>
            {invalid && <span className="text-xs text-slate-500">Escolha o sistema (e o nome, se for outro).</span>}
          </div>
        </div>
      )}
      {message && <p className={`text-sm mt-3 ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>}
    </CollapsibleSection>
  );
}
