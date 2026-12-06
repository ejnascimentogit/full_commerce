"use client";

import { CollapsibleSection } from "./CollapsibleSection";
import { useEffect, useState } from "react";
import { apiClient } from "@ecommerce/api-client";
import type { DeliveryRegion } from "@ecommerce/types";

export function RegionsSection() {
  const [regions, setRegions] = useState<DeliveryRegion[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [cutoffTime, setCutoffTime] = useState("19:00");
  const [estimatedDeliveryHours, setEstimatedDeliveryHours] = useState("24");
  const [neighborhoodsText, setNeighborhoodsText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [newNeighborhood, setNewNeighborhood] = useState<Record<string, string>>({});
  // Edição de uma zona (nome, horário de corte e prazo): guarda o rascunho da zona que está sendo editada.
  const [editing, setEditing] = useState<Record<string, { name: string; cutoffTime: string; hours: string }>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  function refresh() {
    apiClient.getRegions({ includeInactive: true }).then(setRegions);
  }

  useEffect(refresh, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const neighborhoods = neighborhoodsText
      .split(/[,\n]/)
      .map((n) => n.trim())
      .filter(Boolean);
    try {
      await apiClient.createRegion({
        name,
        cutoffTime,
        estimatedDeliveryHours: Number(estimatedDeliveryHours),
        neighborhoods,
        active: true,
      });
      setName("");
      setNeighborhoodsText("");
      setShowForm(false);
      refresh();
    } catch {
      alert("Não foi possível salvar a zona. Confira os dados e tente de novo.");
    } finally {
      setSubmitting(false);
    }
  }

  function startEditing(region: DeliveryRegion) {
    setEditing((prev) => ({ ...prev, [region.id]: { name: region.name, cutoffTime: region.cutoffTime, hours: String(region.estimatedDeliveryHours) } }));
  }

  function cancelEditing(id: string) {
    setEditing((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  async function saveEditing(region: DeliveryRegion) {
    const draft = editing[region.id];
    if (!draft) return;
    if (!draft.name.trim()) {
      alert("Informe o nome da zona.");
      return;
    }
    setBusyId(region.id);
    try {
      await apiClient.updateRegion(region.id, { name: draft.name.trim(), cutoffTime: draft.cutoffTime, estimatedDeliveryHours: Number(draft.hours) });
      cancelEditing(region.id);
      refresh();
    } catch {
      alert("Não foi possível salvar a zona. Tente de novo.");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteRegion(region: DeliveryRegion) {
    if (!window.confirm(`Excluir a zona "${region.name}"? Os clientes dela ficam sem região até o bairro ser cadastrado em outra zona.`)) return;
    setBusyId(region.id);
    try {
      await apiClient.deleteRegion(region.id);
      refresh();
    } catch (err) {
      alert(
        err instanceof Error && err.message === "REGION_IN_USE"
          ? "Esta zona já tem pedidos e não pode ser excluída. Use o botão \"Ativa\" para desativá-la."
          : "Não foi possível excluir a zona. Tente de novo.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function addNeighborhood(region: DeliveryRegion) {
    const value = newNeighborhood[region.id]?.trim();
    if (!value) return;
    await apiClient.updateRegion(region.id, { neighborhoods: [...region.neighborhoods, value] });
    setNewNeighborhood((prev) => ({ ...prev, [region.id]: "" }));
    refresh();
  }

  async function removeNeighborhood(region: DeliveryRegion, neighborhood: string) {
    await apiClient.updateRegion(region.id, { neighborhoods: region.neighborhoods.filter((n) => n !== neighborhood) });
    refresh();
  }

  async function toggleActive(region: DeliveryRegion) {
    await apiClient.updateRegion(region.id, { active: !region.active });
    refresh();
  }

  return (
    <CollapsibleSection expandKey="rota" title="Rota" className="bg-white border border-slate-200 shadow-md rounded-lg p-5 mt-6 max-w-2xl" action={<button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="text-sm text-brand-600 border border-brand-200 rounded-md px-3 py-1.5 hover:bg-brand-50"
        >
          {showForm ? "Cancelar" : "+ Nova zona de entrega"}
        </button>}>
      <p className="text-sm text-slate-500 mb-4">
        A região de cada cliente é resolvida automaticamente pelo bairro do endereço — cadastre aqui quais bairros
        cada zona atende. Cliente com bairro fora de qualquer zona fica sem cobertura até você adicionar aqui.
      </p>

      {showForm && (
        <form onSubmit={handleCreate} className="border border-slate-200 rounded-lg p-4 mb-4 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Nome da zona</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Horário de corte</label>
              <input
                type="time"
                required
                value={cutoffTime}
                onChange={(e) => setCutoffTime(e.target.value)}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Prazo de entrega (horas)</label>
              <input
                type="number"
                required
                value={estimatedDeliveryHours}
                onChange={(e) => setEstimatedDeliveryHours(e.target.value)}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Bairros atendidos</label>
            <textarea
              value={neighborhoodsText}
              onChange={(e) => setNeighborhoodsText(e.target.value)}
              rows={3}
              placeholder="Um por linha ou separado por vírgula: Boa Viagem, Pina, Imbiribeira"
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm"
            />
          </div>
          <button type="submit" disabled={submitting} className="bg-brand-600 text-white font-semibold rounded-md px-4 py-2 text-sm hover:bg-brand-700 disabled:opacity-50">
            Salvar zona
          </button>
        </form>
      )}

      <div className="space-y-4">
        {regions.map((region) => (
          <div key={region.id} className="border border-slate-200 rounded-lg p-4">
            {editing[region.id] ? (
              <div className="mb-3 space-y-3 bg-slate-50 border border-slate-200 rounded-md p-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nome da zona</label>
                  <input
                    value={editing[region.id].name}
                    onChange={(e) => setEditing((prev) => ({ ...prev, [region.id]: { ...prev[region.id], name: e.target.value } }))}
                    className="w-full border border-slate-300 rounded-md px-3 py-1.5 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Horário de corte</label>
                    <input
                      type="time"
                      value={editing[region.id].cutoffTime}
                      onChange={(e) => setEditing((prev) => ({ ...prev, [region.id]: { ...prev[region.id], cutoffTime: e.target.value } }))}
                      className="w-full border border-slate-300 rounded-md px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Prazo de entrega (horas)</label>
                    <input
                      type="number"
                      value={editing[region.id].hours}
                      onChange={(e) => setEditing((prev) => ({ ...prev, [region.id]: { ...prev[region.id], hours: e.target.value } }))}
                      className="w-full border border-slate-300 rounded-md px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => saveEditing(region)}
                    disabled={busyId === region.id}
                    className="bg-brand-600 text-white font-semibold rounded-md px-3 py-1.5 text-sm hover:bg-brand-700 disabled:opacity-50"
                  >
                    {busyId === region.id ? "Salvando..." : "Salvar"}
                  </button>
                  <button type="button" onClick={() => cancelEditing(region.id)} className="text-sm text-slate-500 hover:text-slate-700">
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-start justify-between gap-3 mb-3">
                <div>
                  <h3 className="font-medium text-slate-900">{region.name}</h3>
                  <p className="text-xs text-slate-500">
                    Corte {region.cutoffTime} · entrega em {region.estimatedDeliveryHours}h
                  </p>
                  <div className="flex gap-3 mt-1.5">
                    <button type="button" onClick={() => startEditing(region)} className="text-xs font-semibold text-brand-600 hover:text-brand-700">
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteRegion(region)}
                      disabled={busyId === region.id}
                      className="text-xs font-semibold text-red-600 hover:text-red-700 disabled:opacity-50"
                    >
                      Excluir
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleActive(region)}
                  className={`text-xs px-2 py-0.5 rounded-full ${region.active ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-500"}`}
                >
                  {region.active ? "Ativa" : "Inativa"}
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-2 mb-3">
              {region.neighborhoods.map((n) => (
                <span key={n} className="flex items-center gap-1 bg-brand-50 text-brand-700 text-xs font-medium px-2 py-1 rounded-full">
                  {n}
                  <button type="button" onClick={() => removeNeighborhood(region, n)} className="text-brand-400 hover:text-brand-700">
                    ✕
                  </button>
                </span>
              ))}
              {region.neighborhoods.length === 0 && <p className="text-xs text-slate-400">Nenhum bairro cadastrado ainda.</p>}
            </div>

            <div className="flex gap-2 max-w-sm">
              <input
                value={newNeighborhood[region.id] ?? ""}
                onChange={(e) => setNewNeighborhood((prev) => ({ ...prev, [region.id]: e.target.value }))}
                placeholder="Adicionar bairro"
                className="flex-1 border border-slate-300 rounded-md px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() => addNeighborhood(region)}
                className="text-sm text-brand-600 border border-brand-200 rounded-md px-3 hover:bg-brand-50"
              >
                Adicionar
              </button>
            </div>
          </div>
        ))}
        {regions.length === 0 && <p className="text-sm text-slate-500">Nenhuma zona cadastrada ainda.</p>}
      </div>
    </CollapsibleSection>
  );
}
