import type { Address, Customer, DeliveryRegion, Order, OrderItem, OrderBlockReason, OrderPaymentStatus, OrderStatus, PaymentMethod, Product, Promotion, QuoteItem } from "@ecommerce/types";
import { isValidDocument } from "./documents";

// Pure business-rule functions — no React, no fetch, no storage. Shared by every
// app (storefront, mobile, admin) so the rules from the ecommerce skill (frete
// grátis para CNPJ, sem pedido mínimo, preço variável por peso) live in exactly
// one place instead of being reimplemented per platform.

// Ordem fixa da hierarquia de pagamento (PIX, Débito, Crédito, Dinheiro) —
// usada tanto pro checkout ordenar as abas quanto pro admin listar o filtro
// de formas habilitadas, sempre na mesma sequência em todo o app.
export const PAYMENT_METHOD_ORDER: PaymentMethod[] = ["pix", "debit", "credit", "cash"];

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  pix: "PIX",
  debit: "Cartão de débito",
  credit: "Cartão de crédito",
  cash: "Dinheiro à vista",
};

export function unitPriceOf(product: Product): number {
  return product.salePrice && product.salePrice > 0 ? product.salePrice : product.basePrice;
}

// ---------- Venda por embalagem (ex.: CX 20KG) ----------
// Produto padrão (un ou kg, sem peso variável) com "quantidade da embalagem" > 1 é vendido em embalagens: o cliente/vendedor
// digita 2 e leva 2 × 20 = 40, cobrando 40 × preço unitário. Produto "cx" continua com preço por caixa (boxQuantity só
// informa), e peso variável continua pelo peso médio. Mesma regra no servidor (supabase/functions/api/index.ts, packSizeOf).
export function packSizeOf(product: Pick<Product, "unitType" | "isVariableWeight" | "boxQuantity">): number {
  if (product.isVariableWeight || product.unitType === "cx") return 1;
  const n = Number(product.boxQuantity);
  return Number.isFinite(n) && n > 1 ? n : 1;
}

/** Sigla da embalagem pra exibir: a unidade master ("CX"); sem ela, a 1ª palavra da embalagem ("CX" de "CX 20KG"); senão "emb.". */
export function packUnitLabel(packUnit?: string, packaging?: string): string {
  const unit = packUnit?.trim() || packaging?.trim().split(/\s+/)[0];
  return unit ? unit.toUpperCase() : "emb.";
}

/** Texto da quantidade: "2 CX (40 kg)" em produto por embalagem; senão "3 un". */
export function formatPackQuantity(quantity: number, unitType: string, packSize = 1, packUnit?: string, packaging?: string): string {
  const fmt = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
  if (packSize > 1) return `${fmt(quantity)} ${packUnitLabel(packUnit, packaging)} (${fmt(quantity * packSize)} ${unitType})`;
  return `${fmt(quantity)} ${unitType}`;
}

/** Atalho pra item de pedido/orçamento (dados congelados). */
export function formatItemQuantity(item: { quantity: number; unitType: string; packSize?: number; packUnit?: string; packaging?: string }): string {
  return formatPackQuantity(item.quantity, item.unitType, item.packSize ?? 1, item.packUnit, item.packaging);
}

/** Texto da quantidade a partir do produto vivo (carrinho, Novo pedido). */
export function formatProductQuantity(product: Product, quantity: number): string {
  return formatPackQuantity(quantity, product.unitType, packSizeOf(product), product.masterUnit, product.packaging);
}

/** Valor de uma linha a partir do produto vivo (carrinho, checkout): embalagem e peso variável incluídos. */
export function productLineSubtotal(product: Product, quantity: number, unitPrice = unitPriceOf(product)): number {
  const factor = product.isVariableWeight ? product.avgWeight ?? 1 : packSizeOf(product);
  return Math.round(unitPrice * factor * quantity * 100) / 100;
}

export function buildOrderItem(product: Product, quantity: number): OrderItem {
  const unitPrice = unitPriceOf(product);
  const packSize = packSizeOf(product);
  const estimatedSubtotal = product.isVariableWeight
    ? unitPrice * (product.avgWeight ?? 1) * quantity
    : unitPrice * quantity * packSize;
  return {
    productId: product.id,
    vendorId: product.vendorId,
    name: product.name,
    sku: product.sku,
    unitType: product.unitType,
    unitPrice,
    quantity,
    estimatedSubtotal,
    ...(packSize > 1 ? { packSize, packUnit: product.masterUnit, packaging: product.packaging } : {}),
  };
}

// Converte um item de orçamento (preço/sku/fornecedor já congelados no
// momento em que o orçamento foi criado, ver Quote/QuoteItem) num OrderItem
// pronto pra gravar num pedido — usado na conversão orçamento -> pedido
// (loja e mock). Diferente de buildOrderItem, não busca preço vivo de
// produto: o preço já foi congelado em QuoteItem.referenceUnitPrice.
export function buildOrderItemFromQuoteItem(item: QuoteItem): OrderItem {
  const unitPrice = item.referenceUnitPrice ?? 0;
  const packSize = item.packSize ?? 1;
  return {
    productId: item.productId,
    vendorId: item.vendorId,
    name: item.name,
    sku: item.sku,
    unitType: item.unitType,
    unitPrice,
    quantity: item.quantity,
    estimatedSubtotal: unitPrice * item.quantity * packSize,
    ...(packSize > 1 ? { packSize, packUnit: item.packUnit, packaging: item.packaging } : {}),
  };
}

// Roteirização: a região do cliente não é escolhida por ele — é o resultado de
// casar o bairro do endereço contra as zonas que o admin cadastrou. Sem match,
// o cliente fica sem regionId (undefined) até o admin criar/ajustar uma zona.
export function matchRegionByNeighborhood(regions: DeliveryRegion[], neighborhood: string): DeliveryRegion | undefined {
  const target = neighborhood.trim().toLowerCase();
  if (!target) return undefined;
  return regions.find((r) => r.active && r.neighborhoods.some((n) => n.trim().toLowerCase() === target));
}

export interface ShippingSettings {
  /** Regra padrão (herdada do Praso) é `true`. Configurável em Configurações no admin. */
  freeShippingForCnpj: boolean;
  shippingCost: number;
}

export function calculateShipping(customer: Pick<Customer, "documentType">, settings: ShippingSettings): number {
  if (customer.documentType === "cnpj" && settings.freeShippingForCnpj) return 0;
  return settings.shippingCost;
}

// `shipping` já vem calculado por quem chama (via calculateShipping, ou 0 se um
// cupom freeShipping foi aplicado) — calculateOrderTotals só soma, não decide frete.
export function calculateOrderTotals(items: OrderItem[], shipping: number, options?: { discount?: number }) {
  const subtotal = items.reduce((sum, item) => sum + item.estimatedSubtotal, 0);
  const discount = options?.discount ?? 0;
  return { subtotal, discount, shipping, total: Math.max(0, subtotal - discount) + shipping };
}

// Cupons/promoções automáticas — regidas pelo interruptor StoreSettings.promotionsEnabled
// (checado por quem chama, não aqui: essas funções são puras e não sabem de settings).
export function isPromotionActive(
  promotion: Pick<Promotion, "startsAt" | "endsAt" | "maxUses" | "currentUses">,
  at: string = new Date().toISOString(),
): boolean {
  if (promotion.startsAt > at || promotion.endsAt < at) return false;
  if (promotion.maxUses != null && promotion.currentUses >= promotion.maxUses) return false;
  return true;
}

export function findPromotionByCoupon(promotions: Promotion[], code: string): Promotion | undefined {
  const target = code.trim().toUpperCase();
  if (!target) return undefined;
  return promotions.find((p) => p.couponCode && p.couponCode.toUpperCase() === target && isPromotionActive(p));
}

export interface PromotionCartLine {
  product: Product;
  subtotal: number;
}

// Desconto em R$ que a promoção tira do subtotal — não mexe em frete (freeShipping
// é aplicado à parte, via freeShippingOverride em calculateOrderTotals) nem valida
// vigência/usos (isso é isPromotionActive, chamado antes).
export function calculatePromotionDiscount(promotion: Promotion, lines: PromotionCartLine[], orderSubtotal: number): number {
  if (promotion.rules.minOrderValue && orderSubtotal < promotion.rules.minOrderValue) return 0;
  const eligible = lines.filter((line) => {
    if (promotion.rules.categoryIds && !promotion.rules.categoryIds.includes(line.product.categoryId)) return false;
    if (promotion.rules.vendorId && line.product.vendorId !== promotion.rules.vendorId) return false;
    if (promotion.rules.productIds && !promotion.rules.productIds.includes(line.product.id)) return false;
    return true;
  });
  const eligibleSubtotal = eligible.reduce((sum, line) => sum + line.subtotal, 0);
  if (eligibleSubtotal <= 0) return 0;
  if (promotion.type === "percentage") return Math.round(eligibleSubtotal * (promotion.value / 100) * 100) / 100;
  if (promotion.type === "fixed" || promotion.type === "coupon") return Math.min(promotion.value, eligibleSubtotal);
  return 0;
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  BLOCKED: "Bloqueado",
  RELEASED: "Liberado",
  ASSEMBLED: "Montado",
  INVOICED: "Faturado",
  OUT_FOR_DELIVERY: "Em entrega",
  DELIVERED: "Entregue",
  CANCELLED: "Cancelado",
};

/** Fluxo do pedido, na ordem. Cancelado fica fora (pode acontecer antes de Entregue). */
export const ORDER_STATUS_FLOW: OrderStatus[] = ["BLOCKED", "RELEASED", "ASSEMBLED", "INVOICED", "OUT_FOR_DELIVERY", "DELIVERED"];

/** Próximo passo que a equipe marca no painel (Bloqueado só sai quando os motivos são resolvidos). */
export function nextOrderStatus(status: OrderStatus): OrderStatus | undefined {
  if (status === "BLOCKED" || status === "CANCELLED" || status === "DELIVERED") return undefined;
  return ORDER_STATUS_FLOW[ORDER_STATUS_FLOW.indexOf(status) + 1];
}

export const ORDER_BLOCK_REASON_LABEL: Record<OrderBlockReason, string> = {
  financeiro: "Financeiro (título vencido)",
  pagamento: "Aguardando pagamento",
  estoque: "Estoque insuficiente",
  cadastro: "Cadastro do cliente",
};

export const ORDER_PAYMENT_STATUS_LABEL: Record<OrderPaymentStatus, string> = {
  pending: "Pagamento pendente",
  confirmed: "Pagamento confirmado",
  refunded: "Pagamento estornado",
};

/** Formas que exigem o pagamento confirmado antes de liberar o pedido da loja (PIX e cartão). */
export const PREPAID_METHODS = ["pix", "credit", "debit"] as const;

// "Itens mais vendidos" é calculado de verdade a partir dos pedidos (soma de
// quantidade por produto), não é curadoria manual — ao contrário de "sazonais",
// que é um flag do admin porque não dá pra inferir estação do ano dos dados.
export function getBestSellingProducts(orders: Order[], products: Product[], limit = 12): Product[] {
  const quantityByProduct = new Map<string, number>();
  for (const order of orders) {
    if (order.status === "CANCELLED") continue;
    for (const item of order.items) {
      quantityByProduct.set(item.productId, (quantityByProduct.get(item.productId) ?? 0) + item.quantity);
    }
  }
  return [...quantityByProduct.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([productId]) => products.find((p) => p.id === productId))
    .filter((p): p is Product => Boolean(p));
}

// Deriva a paleta de 5 tons (50/100/500/600/700) a partir de uma única cor base
// escolhida pelo admin, ajustando luminosidade em HSL — assim a tela de
// configurações só precisa de um color picker, não cinco.
function hexToHsl(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s * 100, l * 100];
}

function hslToHex(h: number, s: number, l: number): string {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lNorm - c / 2;
  let [r, g, b] = [0, 0, 0];
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export interface BrandPalette {
  50: string;
  100: string;
  500: string;
  600: string;
  700: string;
}

export function deriveBrandPalette(baseHex: string): BrandPalette {
  const [h, s] = hexToHsl(baseHex);
  return {
    50: hslToHex(h, Math.min(s, 60), 96),
    100: hslToHex(h, Math.min(s, 70), 90),
    500: hslToHex(h, s, 55),
    600: baseHex,
    700: hslToHex(h, s, 32),
  };
}

/**
 * Situação inicial do pedido (mesma regra no servidor, supabase/functions/api/index.ts -> orderInitialState):
 * - loja/app do cliente com PIX ou cartão: Bloqueado (aguardando pagamento) até o financeiro confirmar;
 * - cliente com título vencido (pedido aceito pela configuração): Bloqueado (financeiro);
 * - item acima do estoque: Bloqueado (estoque);
 * - senão: Liberado.
 */
export function initialOrderState(input: {
  origin: "loja" | "painel";
  paymentMethod: PaymentMethod;
  financialHold?: boolean;
  stockShort?: boolean;
}): { status: OrderStatus; blockReasons: OrderBlockReason[]; paymentStatus: OrderPaymentStatus } {
  const reasons: OrderBlockReason[] = [];
  if (input.financialHold) reasons.push("financeiro");
  if (input.origin === "loja" && (PREPAID_METHODS as readonly string[]).includes(input.paymentMethod)) reasons.push("pagamento");
  if (input.stockShort) reasons.push("estoque");
  return { status: reasons.length ? "BLOCKED" : "RELEASED", blockReasons: reasons, paymentStatus: "pending" };
}

/** Tira um motivo de bloqueio; sem motivo nenhum, o pedido bloqueado vira Liberado. */
export function releaseBlockReason(order: Pick<Order, "status" | "blockReasons">, reason: OrderBlockReason): { status: OrderStatus; blockReasons: OrderBlockReason[] } {
  const blockReasons = (order.blockReasons ?? []).filter((r) => r !== reason);
  const status = order.status === "BLOCKED" && blockReasons.length === 0 ? "RELEASED" : order.status;
  return { status, blockReasons };
}

/** Status antigos (antes do fluxo Bloqueado/Liberado/Montado/Faturado) -> novos. Usado na migração e no modo de teste. */
export const LEGACY_ORDER_STATUS: Record<string, OrderStatus> = {
  PENDING: "BLOCKED",
  AWAITING_PAYMENT: "BLOCKED",
  PAID: "RELEASED",
  PREPARING: "ASSEMBLED",
  REFUNDED: "CANCELLED",
};

/** Como o CLIENTE vê o status (loja e app do cliente): sem expor motivo interno de bloqueio. */
export const CUSTOMER_ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  BLOCKED: "Em análise",
  RELEASED: "Pedido confirmado",
  ASSEMBLED: "Em separação",
  INVOICED: "Nota fiscal emitida",
  OUT_FOR_DELIVERY: "Saiu para entrega",
  DELIVERED: "Entregue",
  CANCELLED: "Cancelado",
};

/** Para o cliente: bloqueado só por pagamento aparece como "Aguardando pagamento". */
export function customerOrderStatusLabel(order: Pick<Order, "status" | "blockReasons">): string {
  if (order.status === "BLOCKED" && (order.blockReasons ?? []).length === 1 && order.blockReasons![0] === "pagamento") return "Aguardando pagamento";
  return CUSTOMER_ORDER_STATUS_LABEL[order.status];
}

/**
 * Nome do cliente para mostrar em telas e listas: pessoa jurídica = RAZÃO SOCIAL (ou a fantasia, se faltar);
 * `name` é só o contato (comprador, gerente da loja). Pessoa física = o nome.
 */
export function customerDisplayName(c: Pick<Customer, "name" | "businessName" | "tradeName"> | null | undefined): string {
  if (!c) return "";
  return c.businessName?.trim() || c.tradeName?.trim() || c.name;
}

/** Linha de apoio: fantasia e contato (o que não é o nome principal). */
export function customerSubtitle(c: Pick<Customer, "name" | "businessName" | "tradeName">): string {
  const main = customerDisplayName(c);
  return [c.tradeName && c.tradeName !== main ? c.tradeName : null, c.name && c.name !== main ? `Contato: ${c.name}` : null].filter(Boolean).join(" · ");
}

/**
 * Cadastro mínimo (MVP) do cliente para vender: sem isso, a ficha avisa e não deixa iniciar pedido, e o cadastro não
 * salva. Mesma regra no servidor (customerPendingFields em supabase/functions/api/index.ts).
 */
export function customerPendingFields(
  c: Pick<Customer, "documentType" | "document" | "name" | "businessName" | "phone" | "preferredPaymentMethod"> & {
    addresses?: Pick<Address, "street" | "number" | "neighborhood" | "city" | "state" | "zipCode" | "isDefault">[];
  },
): string[] {
  const out: string[] = [];
  const pj = c.documentType === "cnpj";
  if (!isValidDocument(c.documentType, c.document ?? "")) out.push(pj ? "CNPJ válido" : "CPF válido");
  if (pj && !c.businessName?.trim()) out.push("Razão social");
  if (!c.name?.trim()) out.push(pj ? "Contato" : "Nome");
  if ((c.phone ?? "").replace(/\D/g, "").length < 10) out.push("Telefone");
  if (!c.preferredPaymentMethod) out.push("Condição de pagamento");
  const addr = (c.addresses ?? []).find((a) => a.isDefault) ?? (c.addresses ?? [])[0];
  const missing = !addr
    ? ["rua", "número", "bairro", "cidade", "UF", "CEP"]
    : [
        !addr.street?.trim() && "rua",
        !addr.number?.trim() && "número",
        !addr.neighborhood?.trim() && "bairro",
        !addr.city?.trim() && "cidade",
        !addr.state?.trim() && "UF",
        (addr.zipCode ?? "").replace(/\D/g, "").length !== 8 && "CEP",
      ].filter(Boolean);
  if (missing.length) out.push(`Endereço de entrega (${missing.join(", ")})`);
  return out;
}
