import { describe, expect, it } from "vitest";
import { baseEquivalentPrice, baseQuantity, channelBasePrice, saleUnitPrice, saleUnitsProblems, validSaleQuantity } from "./sale-units";

const unit = (over: Record<string, unknown> = {}) => ({
  factor: 1,
  storeMode: "factor" as const,
  storeDiscountPercent: 0,
  storePrice: undefined as number | undefined,
  sellerMode: "factor" as const,
  sellerDiscountPercent: 0,
  sellerPrice: undefined as number | undefined,
  ...over,
});

describe("preço por unidade de venda", () => {
  const coca = { basePrice: 3.5, salePrice: undefined, sellerPrice: 3.3 };
  const charque = { basePrice: 34, salePrice: undefined, sellerPrice: 33 };

  it("preço base por canal: loja usa promoção/tabela, força de vendas usa o próprio ou o da loja", () => {
    expect(channelBasePrice(coca, "store")).toBe(3.5);
    expect(channelBasePrice(coca, "seller")).toBe(3.3);
    expect(channelBasePrice({ basePrice: 10, salePrice: 8 }, "store")).toBe(8);
    expect(channelBasePrice({ basePrice: 10, salePrice: 8 }, "seller")).toBe(8);
  });

  it("fator × base, com desconto ou preço próprio", () => {
    expect(saleUnitPrice(coca, unit({ factor: 6 }), "store")).toBe(21);
    expect(saleUnitPrice(coca, unit({ factor: 6, sellerMode: "fixed", sellerPrice: 19.9 }), "seller")).toBe(19.9);
    expect(saleUnitPrice(charque, unit({ factor: 30, sellerMode: "discount", sellerDiscountPercent: 3 }), "seller")).toBe(960.3);
    expect(saleUnitPrice(charque, unit({ factor: 30 }), "store")).toBe(1020);
    // preço próprio vazio cai no fator (não sai R$ 0)
    expect(saleUnitPrice(coca, unit({ factor: 6, storeMode: "fixed" }), "store")).toBe(21);
  });

  it("equivalência, baixa na base e quantidade válida", () => {
    expect(baseEquivalentPrice(960.3, 30)).toBe(32.01);
    expect(baseQuantity(2, 30)).toBe(60);
    expect(baseQuantity(1.5, 0.75)).toBe(1.125);
    expect(validSaleQuantity(2, { minQty: 1, step: 1 })).toBe(true);
    expect(validSaleQuantity(1.5, { minQty: 1, step: 1 })).toBe(false);
    expect(validSaleQuantity(2.355, { minQty: 0.001, step: 0.001 })).toBe(true);
    expect(validSaleQuantity(0, { minQty: 1, step: 1 })).toBe(false);
  });

  it("checa o cadastro antes de salvar", () => {
    const ok = { unit: "UN", factor: 1, active: true, isDefault: true, storeMode: "factor" as const, sellerMode: "factor" as const, minQty: 1, step: 1 };
    expect(saleUnitsProblems([ok])).toEqual([]);
    expect(saleUnitsProblems([{ ...ok, active: false }])).toContain("Deixe pelo menos uma unidade ativa.");
    expect(saleUnitsProblems([ok, { ...ok }]).some((m) => m.includes("repetida"))).toBe(true);
    expect(saleUnitsProblems([{ ...ok, unit: "caixa" }]).some((m) => m.includes("Sigla"))).toBe(true);
    expect(saleUnitsProblems([{ ...ok, sellerMode: "fixed" as const }]).some((m) => m.includes("força de vendas"))).toBe(true);
  });
});
