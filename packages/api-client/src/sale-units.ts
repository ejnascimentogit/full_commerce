import type { Product, ProductSaleUnit, SaleUnitPriceMode } from "@ecommerce/types";

// Precificação por unidade de venda: contas puras, iguais na tela, no app e no servidor.
// Unidade base = a do estoque e do preço de tabela do produto (unitType). Cada unidade de venda tem um fator (quanto
// vale na base) e um jeito de precificar por canal. O preço da linha é sempre quantidade × preço da unidade.

export type SaleChannel = "store" | "seller";

type PriceSource = Pick<Product, "basePrice" | "salePrice" | "sellerPrice">;
type UnitPricing = Pick<
  ProductSaleUnit,
  "factor" | "storeMode" | "storeDiscountPercent" | "storePrice" | "sellerMode" | "sellerDiscountPercent" | "sellerPrice"
>;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Preço base do canal, por unidade base: loja = promoção ou tabela; força de vendas = preço próprio do canal ou o da loja. */
export function channelBasePrice(product: PriceSource, channel: SaleChannel): number {
  const store = product.salePrice != null && product.salePrice > 0 ? product.salePrice : product.basePrice;
  if (channel === "seller" && product.sellerPrice != null && product.sellerPrice > 0) return product.sellerPrice;
  return store;
}

/** Preço de 1 unidade de venda no canal. */
export function saleUnitPrice(product: PriceSource, unit: UnitPricing, channel: SaleChannel): number {
  const mode: SaleUnitPriceMode = channel === "seller" ? unit.sellerMode : unit.storeMode;
  const discount = channel === "seller" ? unit.sellerDiscountPercent : unit.storeDiscountPercent;
  const own = channel === "seller" ? unit.sellerPrice : unit.storePrice;
  const byFactor = channelBasePrice(product, channel) * unit.factor;
  if (mode === "fixed" && own != null && own > 0) return round2(own);
  if (mode === "discount") return round2(byFactor * (1 - Math.min(Math.max(discount, 0), 99.99) / 100));
  return round2(byFactor);
}

/** Preço equivalente na unidade base (ex.: R$/kg de uma caixa), pra mostrar e pra checar limite de desconto. */
export function baseEquivalentPrice(unitPrice: number, factor: number): number {
  return factor > 0 ? Math.round((unitPrice / factor) * 10000) / 10000 : unitPrice;
}

/** Quantidade na unidade base (baixa de estoque). */
export function baseQuantity(quantity: number, factor: number): number {
  return Math.round(quantity * factor * 1000) / 1000;
}

/** Quantidade válida pra unidade: acima do mínimo e múltipla do passo (com folga de arredondamento). */
export function validSaleQuantity(quantity: number, unit: Pick<ProductSaleUnit, "minQty" | "step">): boolean {
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity < unit.minQty) return false;
  const steps = quantity / unit.step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

/** Checagens do cadastro (antes de salvar): devolve as mensagens de erro, vazia = ok. */
export function saleUnitsProblems(units: Pick<ProductSaleUnit, "unit" | "factor" | "active" | "isDefault" | "storeMode" | "storePrice" | "sellerMode" | "sellerPrice" | "minQty" | "step">[]): string[] {
  const problems: string[] = [];
  const active = units.filter((u) => u.active);
  if (active.length === 0) problems.push("Deixe pelo menos uma unidade ativa.");
  if (units.filter((u) => u.isDefault).length > 1) problems.push("Só uma unidade pode ser a padrão.");
  const seen = new Set<string>();
  for (const u of units) {
    const label = `${u.unit || "?"} ${u.factor}`;
    if (!/^[A-Z]{1,4}$/.test(u.unit)) problems.push(`Sigla inválida em "${label}": use de 1 a 4 letras (UN, PC, CX...).`);
    if (!(u.factor > 0)) problems.push(`Fator de ${u.unit || "?"} precisa ser maior que zero.`);
    if (!(u.minQty > 0) || !(u.step > 0)) problems.push(`Mínimo e múltiplo de ${u.unit} precisam ser maiores que zero.`);
    if (u.storeMode === "fixed" && !(u.storePrice != null && u.storePrice > 0)) problems.push(`${u.unit}: informe o preço próprio da loja.`);
    if (u.sellerMode === "fixed" && !(u.sellerPrice != null && u.sellerPrice > 0)) problems.push(`${u.unit}: informe o preço próprio da força de vendas.`);
    const key = `${u.unit}|${u.factor}`;
    if (seen.has(key)) problems.push(`${u.unit} com fator ${u.factor} está repetida.`);
    seen.add(key);
  }
  return problems;
}
