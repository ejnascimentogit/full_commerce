"use client";

import { useEffect, useMemo, useState } from "react";
import type { SalesProduct } from "@ecommerce/types";
import { packSizeOf, packUnitLabel, salesBasePrice } from "@ecommerce/api-client";
import { useSalesApi } from "@/components/forca-vendas/sales-api-context";
import { money } from "@/lib/whatsapp";

// App do vendedor -> Produtos: consulta rápida de preço, embalagem, promoção e estoque (só leitura). Busca por nome,
// código, marca, código de referência ou embalagem.
const UNIT: Record<string, string> = { un: "un", kg: "kg", cx: "cx" };

export default function VendedorProdutosPage() {
  const [products, setProducts] = useState<SalesProduct[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyPromo, setOnlyPromo] = useState(false);
  const [open, setOpen] = useState<SalesProduct | null>(null);
  const api = useSalesApi();

  useEffect(() => {
    api
      .getSalesProducts()
      .then((p) => setProducts(p ?? []))
      .catch(() => setError(true));
  }, [api]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (products ?? []).filter((p) => {
      if (onlyPromo && !(p.promoPrice != null && p.promoPrice < p.listPrice)) return false;
      if (!q) return true;
      return [p.name, p.sku, p.brand, p.customerReferenceCode, p.packaging].some((v) => (v ?? "").toLowerCase().includes(q));
    });
  }, [products, query, onlyPromo]);

  return (
    <div>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Buscar produto, código, marca ou embalagem"
        className="w-full border border-slate-300 rounded-md px-3 py-2.5 text-sm mb-2 bg-white"
      />
      <label className="flex items-center gap-2 text-sm text-slate-600 mb-3">
        <input type="checkbox" checked={onlyPromo} onChange={(e) => setOnlyPromo(e.target.checked)} />
        Só em promoção
      </label>

      {error ? (
        <p className="text-sm text-red-700 bg-red-50 rounded-lg p-3">
          Não deu para carregar os produtos. Sem internet, a lista só aparece depois de abrir esta aba uma vez com sinal.
        </p>
      ) : products === null ? (
        <p className="text-sm text-slate-500">Carregando produtos…</p>
      ) : (
        <>
          <p className="text-xs text-slate-500 mb-2">{filtered.length} produtos</p>
          <ul className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            {filtered.map((p) => {
              const base = salesBasePrice(p);
              const pack = packSizeOf(p);
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => setOpen(p)} className="w-full text-left px-4 py-3 flex items-center gap-3 active:bg-slate-50">
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-slate-900">{p.name}</span>
                      <span className="block text-xs text-slate-500">
                        {p.packaging && <span className="font-medium text-slate-700">{p.packaging} · </span>}
                        Cód. {p.sku} · Estoque <span className={p.stock <= 0 ? "text-red-600" : ""}>{p.stock}</span>
                      </span>
                    </span>
                    <span className="text-right shrink-0">
                      {base < p.listPrice && <span className="block text-xs text-slate-400 line-through">{money(p.listPrice)}</span>}
                      <span className="block text-sm font-semibold text-slate-900">
                        {money(base)}
                        <span className="text-xs font-normal text-slate-500">/{UNIT[p.unitType] ?? p.unitType}</span>
                      </span>
                      {pack > 1 && (
                        <span className="block text-xs text-slate-500">
                          {packUnitLabel(p.masterUnit, p.packaging)} {money(base * pack)}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end" onClick={() => setOpen(null)}>
          <div
            className="bg-white w-full max-h-[85vh] overflow-y-auto rounded-t-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={open.name}
          >
            <div className="flex gap-3">
              {open.photos[0] && (
                // eslint-disable-next-line @next/next/no-img-element -- fotos do catálogo (URL externa ou data-URI)
                <img src={open.photos[0]} alt="" className="w-20 h-20 rounded-md object-contain border border-slate-100 shrink-0" />
              )}
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-900">{open.name}</h2>
                <p className="text-xs text-slate-500">
                  Cód. {open.sku}
                  {open.brand ? ` · ${open.brand}` : ""}
                  {open.customerReferenceCode ? ` · Ref. ${open.customerReferenceCode}` : ""}
                </p>
              </div>
            </div>
            <dl className="mt-4 space-y-1.5 text-sm">
              <Row label="Preço" value={`${money(salesBasePrice(open))}/${UNIT[open.unitType] ?? open.unitType}`} />
              {salesBasePrice(open) < open.listPrice && <Row label="Preço de tabela" value={money(open.listPrice)} />}
              {open.packaging && <Row label="Embalagem" value={open.packaging} />}
              {packSizeOf(open) > 1 && (
                <Row
                  label={`Preço da ${packUnitLabel(open.masterUnit, open.packaging)}`}
                  value={`${money(salesBasePrice(open) * packSizeOf(open))} (${packSizeOf(open)} ${open.unitType})`}
                />
              )}
              <Row label="Estoque" value={`${open.stock} ${open.unitType}`} />
              {open.isVariableWeight && <Row label="Peso médio" value={`~${open.avgWeight ?? 1} kg (preço final pela pesagem)`} />}
            </dl>
            {open.description && <p className="text-sm text-slate-600 mt-3">{open.description}</p>}
            <button type="button" onClick={() => setOpen(null)} className="w-full mt-5 border border-slate-300 rounded-md py-2.5 text-sm font-medium text-slate-700">
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right text-slate-900">{value}</dd>
    </div>
  );
}
