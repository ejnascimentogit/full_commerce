"use client";

import type { Product, ProductSaleUnitInput, SaleUnitPriceMode } from "@ecommerce/types";
import { baseEquivalentPrice, saleUnitPrice } from "@ecommerce/api-client";

// Produtos → Unidades e preços. Cada unidade vale "fator" na unidade base do produto; o preço de cada canal sai do
// fator × preço base, com desconto, ou de um preço próprio. Não existe preço digitado no pedido: é sempre daqui.

const MODES: { value: SaleUnitPriceMode; label: string }[] = [
  { value: "factor", label: "Fator × preço base" },
  { value: "discount", label: "Fator × base − desconto" },
  { value: "fixed", label: "Preço próprio" },
];

const money = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (v: string) => Number(v.replace(",", "."));

export function blankSaleUnit(baseUnit: string): ProductSaleUnitInput {
  return {
    unit: "",
    factor: 1,
    variableWeight: false,
    minQty: 1,
    step: baseUnit === "kg" ? 0.001 : 1,
    storeMode: "factor",
    storeDiscountPercent: 0,
    sellerMode: "factor",
    sellerDiscountPercent: 0,
    isDefault: false,
    active: true,
    sort: 0,
  };
}

export function SaleUnitsEditor({
  units,
  onChange,
  prices,
  baseUnit,
  canSetSellerPrice,
}: {
  units: ProductSaleUnitInput[];
  onChange: (units: ProductSaleUnitInput[]) => void;
  prices: Pick<Product, "basePrice" | "salePrice" | "sellerPrice">;
  baseUnit: string;
  canSetSellerPrice: boolean;
}) {
  const base = baseUnit.toUpperCase();
  const set = (i: number, patch: Partial<ProductSaleUnitInput>) =>
    onChange(units.map((u, j) => (j === i ? { ...u, ...patch } : patch.isDefault ? { ...u, isDefault: false } : u)));

  return (
    <div className="space-y-3">
      {units.map((u, i) => (
        <div key={i} className={`border rounded-lg p-3 ${u.active ? "border-slate-200 bg-white" : "border-dashed border-slate-200 bg-slate-50 opacity-80"}`}>
          <div className="flex flex-wrap items-end gap-3">
            <Small label="Sigla">
              <input
                value={u.unit}
                maxLength={4}
                onChange={(e) => set(i, { unit: e.target.value.replace(/[^A-Za-z]/g, "").toUpperCase() })}
                placeholder="CX"
                className="w-16 border border-slate-300 rounded-md px-2 py-1.5 text-sm uppercase"
              />
            </Small>
            <Small label={`Vale quantos ${base}`}>
              <input type="number" step="0.001" min="0" value={u.factor} onChange={(e) => set(i, { factor: num(e.target.value) })} className="w-24 border border-slate-300 rounded-md px-2 py-1.5 text-sm" />
            </Small>
            <Small label="Mínimo">
              <input type="number" step="0.001" min="0" value={u.minQty} onChange={(e) => set(i, { minQty: num(e.target.value) })} className="w-20 border border-slate-300 rounded-md px-2 py-1.5 text-sm" />
            </Small>
            <Small label="Múltiplo">
              <input type="number" step="0.001" min="0" value={u.step} onChange={(e) => set(i, { step: num(e.target.value) })} className="w-20 border border-slate-300 rounded-md px-2 py-1.5 text-sm" />
            </Small>
            <label className="flex items-center gap-1.5 text-xs text-slate-600 pb-2">
              <input type="checkbox" checked={u.variableWeight} onChange={(e) => set(i, { variableWeight: e.target.checked })} />
              Peso variável
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-600 pb-2">
              <input type="radio" name="sale-unit-default" checked={u.isDefault} onChange={() => set(i, { isDefault: true, active: true })} />
              Padrão
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-600 pb-2">
              <input type="checkbox" checked={u.active} onChange={(e) => set(i, { active: e.target.checked, ...(e.target.checked ? {} : { isDefault: false }) })} />
              Ativa
            </label>
            {units.length > 1 && (
              <button type="button" onClick={() => onChange(units.filter((_, j) => j !== i))} className="ml-auto text-xs text-red-600 hover:underline pb-2">
                Remover
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1.5">
            1 {u.unit || "?"} = {String(u.factor).replace(".", ",")} {base}
            {u.variableWeight && " (peso médio, acerta no faturamento)"}
          </p>
          <div className="grid sm:grid-cols-2 gap-3 mt-2">
            <Channel
              title="Loja"
              mode={u.storeMode}
              discount={u.storeDiscountPercent}
              price={u.storePrice}
              onChange={(p) => set(i, { storeMode: p.mode, storeDiscountPercent: p.discount, storePrice: p.price })}
              result={saleUnitPrice(prices, u, "store")}
              factor={u.factor}
              base={base}
            />
            <Channel
              title="Força de vendas"
              mode={u.sellerMode}
              discount={u.sellerDiscountPercent}
              price={u.sellerPrice}
              onChange={(p) => set(i, { sellerMode: p.mode, sellerDiscountPercent: p.discount, sellerPrice: p.price })}
              result={saleUnitPrice(prices, u, "seller")}
              factor={u.factor}
              base={base}
              disabled={!canSetSellerPrice}
            />
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...units, blankSaleUnit(baseUnit)])}
        disabled={units.length >= 12}
        className="text-sm font-medium text-brand-700 hover:underline disabled:opacity-40"
      >
        + Adicionar unidade
      </button>
    </div>
  );
}

function Channel({
  title,
  mode,
  discount,
  price,
  onChange,
  result,
  factor,
  base,
  disabled,
}: {
  title: string;
  mode: SaleUnitPriceMode;
  discount: number;
  price?: number;
  onChange: (p: { mode: SaleUnitPriceMode; discount: number; price?: number }) => void;
  result: number;
  factor: number;
  base: string;
  disabled?: boolean;
}) {
  return (
    <div className="rounded-md bg-slate-50 border border-slate-100 p-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-600">{title}</span>
        <span className="text-sm font-semibold text-slate-900">{money(result)}</span>
      </div>
      <div className="flex gap-2 mt-1.5">
        <select
          value={mode}
          disabled={disabled}
          onChange={(e) => onChange({ mode: e.target.value as SaleUnitPriceMode, discount, price })}
          className="flex-1 border border-slate-300 rounded-md px-2 py-1 text-xs bg-white disabled:opacity-60"
        >
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        {mode === "discount" && (
          <input
            type="number"
            step="0.01"
            min="0"
            max="99.99"
            disabled={disabled}
            value={discount}
            onChange={(e) => onChange({ mode, discount: num(e.target.value) || 0, price })}
            className="w-20 border border-slate-300 rounded-md px-2 py-1 text-xs"
            aria-label="Desconto %"
          />
        )}
        {mode === "fixed" && (
          <input
            type="number"
            step="0.01"
            min="0"
            disabled={disabled}
            value={price ?? ""}
            placeholder="R$"
            onChange={(e) => onChange({ mode, discount, price: e.target.value === "" ? undefined : num(e.target.value) })}
            className="w-24 border border-slate-300 rounded-md px-2 py-1 text-xs"
            aria-label="Preço próprio"
          />
        )}
        {mode === "discount" && <span className="text-xs text-slate-500 self-center">%</span>}
      </div>
      {factor !== 1 && factor > 0 && (
        <p className="text-[11px] text-slate-500 mt-1">
          sai {money(baseEquivalentPrice(result, factor))}/{base}
        </p>
      )}
    </div>
  );
}

function Small({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="block text-[11px] font-medium text-slate-500 mb-0.5">{label}</span>
      {children}
    </div>
  );
}
