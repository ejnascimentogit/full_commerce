import { mockApiClient } from "./mock";
import { createRestApiClient } from "./rest";
import type { ApiClient } from "./types";

export type {
  AdminCreateCustomerInput,
  ApiClient,
  CreateOrderInput,
  CreateOrderItemInput,
  CreatePromotionInput,
  CreateProductInput,
  Paginated,
  ProductQuery,
  RegisterAddressInput,
  RegisterInput,
  UpdatePromotionInput,
  UpdateProductInput,
} from "./types";
export { packageLabels } from "./mock";
export {
  ORDER_STATUS_FLOW,
  ORDER_STATUS_LABEL,
  ORDER_BLOCK_REASON_LABEL,
  ORDER_PAYMENT_STATUS_LABEL,
  PREPAID_METHODS,
  nextOrderStatus,
  initialOrderState,
  releaseBlockReason,
  LEGACY_ORDER_STATUS,
  CUSTOMER_ORDER_STATUS_LABEL,
  customerOrderStatusLabel,
  customerDisplayName,
  customerSubtitle,
  customerPendingFields,
  PAYMENT_METHOD_ORDER,
  PAYMENT_METHOD_LABEL,
  calculateOrderTotals,
  calculatePromotionDiscount,
  calculateShipping,
  deriveBrandPalette,
  findPromotionByCoupon,
  formatItemQuantity,
  formatPackQuantity,
  formatProductQuantity,
  getBestSellingProducts,
  isPromotionActive,
  matchRegionByNeighborhood,
  packSizeOf,
  packUnitLabel,
  productLineSubtotal,
  unitPriceOf,
} from "./domain";
export type { BrandPalette, ShippingSettings } from "./domain";
export { findByDocument, formatCPF, formatCNPJ, formatDocument, isValidCPF, isValidCNPJ, isValidDocument, onlyDigits } from "./documents";
export { lookupCep, formatCep, findCepByAddress } from "./cep";
export { cleanCompanyName, lookupCnpj } from "./cnpj";
export type { CnpjData } from "./cnpj";
export { customerNumber } from "./customer-code";
export {
  daysBetween,
  RECEIVABLE_SITUATION_LABEL,
  receivableSituation,
  receivablesSummary,
  todayInSaoPaulo,
} from "./receivables";
export type { ReceivableSituation } from "./receivables";
export { createOfflineSalesApi, issuesFromError, isNetworkError, memoryStore } from "./offline-sales";
export { compactMoney, DEFAULT_SELLER_APP, goalProgress, leaderModeOn, sellerAppFeatures, sellerHomeSummary, spDate, weekSeries, compareVersions } from "./seller-home";
export type { GoalProgress, HomeStage, SellerHomeSummary, WeekDay, WeekSeries } from "./seller-home";
export type { KeyValueStore, OfflineSales, OfflineState, QueuedOrder, QueuedResult, QueueMeta, SalesApi, SyncResult } from "./offline-sales";
export {
  customersInPortfolio,
  discountFromPrice,
  lineDiscountPercent,
  lineNetPrice,
  lineSubtotal,
  maxUnitPrice,
  minUnitPrice,
  netUnitPrice,
  salesBasePrice,
  salesLineSubtotal,
  salesOrderAlerts,
  salesOrderTotals,
  salesPriceRange,
} from "./sales";
export type { SalesAlert, SalesAlertLevel, SalesOrderTotals } from "./sales";
export { formatPhone } from "./phone";
export type { CepAddress } from "./cep";
export { ADMIN_FAQ, buildCustomerFaq, searchFaq } from "./faq";
export type { FaqEntry } from "./faq";
export {
  ALL_PERMISSION_KEYS,
  LEGACY_TABS,
  PERMISSION_GROUPS,
  PERMISSION_REQUIRES,
  permissionLabel,
  setPermission,
  userCan,
  userCanAny,
} from "./permissions-catalog";
export type { PermissionGroup, PermissionItem } from "./permissions-catalog";

// The single place that decides mock vs. real backend. Everything else in the
// three apps imports `apiClient` from here and never touches mock/ or rest/ directly.
export function createApiClient(): ApiClient {
  const mode = process.env.NEXT_PUBLIC_API_MODE ?? "mock";
  if (mode === "rest") {
    const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
    return createRestApiClient(baseUrl);
  }
  return mockApiClient;
}

export const apiClient = createApiClient();

import type { OrderAuthorization as _OrderAuthorization } from "@ecommerce/types";
/** Resposta do envio do pedido que caiu no bloqueio comercial (preço): aguardando autorização, ainda não é pedido. */
export function isOrderAuthorization(x: unknown): x is _OrderAuthorization {
  return !!x && typeof x === "object" && (x as { kind?: string }).kind === "authorization";
}

export { baseEquivalentPrice, baseQuantity, channelBasePrice, saleUnitPrice, saleUnitsProblems, validSaleQuantity } from "./sale-units";
export type { SaleChannel } from "./sale-units";
export { deviceLabel, getActivationToken, getDeviceKey, isStandalone, setActivationToken, setDeviceKey } from "./device-key";
