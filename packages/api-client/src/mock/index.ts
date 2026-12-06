import type { FieldTeamMember, SellerAccess, SellerActivationLink, SellerDeviceState, SellerIdentity } from "@ecommerce/types";
import { getDeviceKey, setDeviceKey } from "../device-key";
import type { ProductSaleUnit, ProductSaleUnitInput } from "@ecommerce/types";
import type {
  ApiClient,
  CreateOrderInput,
  CreatePromotionInput,
  CreateProductInput,
  CreateQuoteInput,
  CreateTeamMemberInput,
  Paginated,
  ProductQuery,
  AdminCreateCustomerInput,
  RegisterInput,
  UpdatePromotionInput,
  UpdateProductInput,
  UpdateTeamMemberInput,
} from "../types";
import type {
  AccessAuditEntry,
  AccessProfile,
  Activity,
  ActivityClient,
  ActivityOutcome,
  Address,
  AdminUser,
  Cart,
  CartSyncInput,
  Category,
  Company,
  CompanyDeployResult,
  CompanyAdminLogin,
  CreateAdminOrderInput,
  Customer,
  CustomerFinance,
  OrderIssue,
  OrderBlockReason,
  OrderAuthorization,
  SalesPerson,
  SalesGoal,
  SalesMe,
  SalesPersonInput,
  SalesRole,
  FinancialHoldOrder,
  SalesSnapshot,
  Receivable,
  ReceivableInput,
  DeliveryRegion,
  Order,
  OrderDraft,
  OrderDraftData,
  SalesOrder,
  SalesPriceLimits,
  SalesPricingSettings,
  SalesProduct,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  PermissionKey,
  Product,
  Promotion,
  Quote,
  QuoteItem,
  StoreSettings,
  Vendor,
} from "@ecommerce/types";
import {
  createCategory as createCategoryStore,
  deleteCategory as deleteCategoryStore,
  listCategories,
  updateCategory as updateCategoryStore,
} from "./categories-store";
import { createRegion as createRegionStore, deleteRegion as deleteRegionStore, listRegions, updateRegion as updateRegionStore } from "./regions-store";
import { getSettings, updateSettings } from "./settings-store";
import { createPromotion as createPromotionStore, listPromotions, updatePromotion as updatePromotionStore } from "./promotions-store";
import {
  createTeamMember as createTeamMemberStore,
  listTeamMembers,
  updateTeamMember as updateTeamMemberStore,
} from "./team-members-store";
import {
  createAccessProfile as createAccessProfileStore,
  deleteAccessProfile as deleteAccessProfileStore,
  listAccessAudit,
  listAccessProfiles,
  updateAccessProfile as updateAccessProfileStore,
} from "./access-profiles-store";
import {
  createStaffSector as createStaffSectorStore,
  deleteStaffSector as deleteStaffSectorStore,
  listStaffSectors,
  updateStaffSector as updateStaffSectorStore,
} from "./staff-sectors-store";
import {
  createActivity as createActivityStore,
  createActivityClient as createActivityClientStore,
  createActivityOutcome as createActivityOutcomeStore,
  listActivities,
  listActivityClients,
  listActivityOutcomes,
  updateActivity as updateActivityStore,
  updateActivityClient as updateActivityClientStore,
  updateActivityOutcome as updateActivityOutcomeStore,
} from "./activity-store";
import {
  advanceOrderStatus as advanceOrderStatusStore,
  findAllOrders,
  findOrderById,
  findOrdersByCustomer,
  nextOrderNumber,
  saveOrder,
  replaceOrder,
  updateOrderItems as updateOrderItemsStore,
} from "./orders-store";
import {
  findAllQuotes as findAllQuotesStore,
  findQuoteById as findQuoteByIdStore,
  findQuotesByCustomer as findQuotesByCustomerStore,
  nextQuoteNumber,
  saveQuote as saveQuoteStore,
  updateQuote as updateQuoteStore,
} from "./quotes-store";
import {
  findAllCartsWithItems as findAllCartsWithItemsStore,
  readCarts as readCartsStore,
  syncCarts as syncCartsStore,
} from "./cart-store";
import {
  buildOrderItem,
  buildOrderItemFromQuoteItem,
  calculateOrderTotals,
  calculatePromotionDiscount,
  calculateShipping,
  findPromotionByCoupon,
  getBestSellingProducts,
  isPromotionActive,
  matchRegionByNeighborhood,
  packSizeOf,
  unitPriceOf,
  initialOrderState,
  nextOrderStatus,
  releaseBlockReason,
  customerDisplayName,
  customerPendingFields,
} from "../domain";
import { isValidDocument } from "../documents";
import {
  createCustomer,
  completeFirstAccess as completeFirstAccessStore,
  isFirstAccessPending,
  markFirstAccessPending,
  createCustomerAddress as createCustomerAddressStore,
  findById as findCustomerById,
  listAll as listCustomers,
  updateCustomer as updateCustomerStore,
  updateCustomerAddress as updateCustomerAddressStore,
  verifyPassword,
} from "./customers-store";
import { clearSession, getSessionCustomerId, setSessionCustomerId } from "./session";
import {
  createReceivable as createReceivableStore,
  deleteReceivable as deleteReceivableStore,
  listReceivables as listReceivablesStore,
  updateReceivable as updateReceivableStore,
} from "./receivables-store";
import { receivablesSummary, todayInSaoPaulo } from "../receivables";
import { deleteDraft as deleteDraftStore, listDrafts, saveDraft as saveDraftStore } from "./order-drafts-store";
import { customersInPortfolio, lineDiscountPercent, lineNetPrice, salesPriceRange } from "../sales";
import { saleUnitsProblems } from "../sale-units";
import {
  clearAdminSession,
  createAdminUser,
  findAdminUserById,
  getAdminSessionUserId,
  setAdminSessionUserId,
  verifyAdminPassword,
} from "./admin-store";
import { createProduct as createProductStore, findProductById, listProducts, updateProduct as updateProductStore } from "./products-store";
import { resizeImageToDataUrl } from "./image";
import { createVendor as createVendorStore, listVendors, updateVendor as updateVendorStore } from "./vendors-store";

// Com o navegador sem rede, o mock falha como a API real ("Failed to fetch") — é o que deixa testar o app do vendedor
// sem internet (fila de pedidos, dados guardados) no modo demonstração.
const delay = (ms = 150) =>
  new Promise((resolve, reject) =>
    setTimeout(() => (typeof navigator !== "undefined" && navigator.onLine === false ? reject(new TypeError("Failed to fetch")) : resolve(undefined)), ms),
  );

// Espelha convertQuoteToOrderInternal do backend real (supabase/functions/api/index.ts)
// — mesma máquina de estados (só converte a partir de "accepted", trava contra
// conversão duplicada via convertedOrderId, endereço obrigatório) — pra mock e
// rest se comportarem de forma idêntica. Compartilhada pelas duas rotas
// (cliente e admin), só muda quem chama e como o customerId é resolvido.
function convertQuoteToOrderMock(
  quoteId: string,
  customerId: string,
  input: { addressId?: string; paymentMethod: PaymentMethod; installments?: number },
): Order {
  const quote = findQuoteByIdStore(quoteId);
  if (!quote || quote.customerId !== customerId) throw new Error("NOT_FOUND");
  if (quote.convertedOrderId) throw new Error("QUOTE_ALREADY_CONVERTED");
  if (quote.status !== "accepted") throw new Error("QUOTE_NOT_ACCEPTED");

  const finalAddressId = input.addressId ?? quote.addressId;
  if (!finalAddressId) throw new Error("ADDRESS_REQUIRED");
  const customer = findCustomerById(customerId);
  if (!customer) throw new Error("NOT_FOUND");
  const address = customer.addresses.find((a) => a.id === finalAddressId);
  if (!address) throw new Error("ADDRESS_NOT_FOUND");

  const items: OrderItem[] = quote.items.map(buildOrderItemFromQuoteItem);
  const referenceSubtotal = items.reduce((sum, i) => sum + i.estimatedSubtotal, 0);
  // Mesma decisão do backend real: quotedTotal (negociado pelo vendedor) é a
  // fonte da verdade do subtotal do pedido quando presente, não a soma "de
  // tabela" dos itens — ver comentário equivalente em convertQuoteToOrderInternal.
  const subtotal = quote.quotedTotal ?? referenceSubtotal;

  const settings = getSettings();
  const shipping = calculateShipping(customer, settings);
  const total = Math.max(0, subtotal) + shipping;
  const now = new Date().toISOString();

  const quoteState = initialOrderState({ origin: "loja", paymentMethod: input.paymentMethod, stockShort: stockShort(items) });
  const order: Order = {
    id: `order-${Date.now()}`,
    orderNumber: nextOrderNumber(),
    customerId: customer.id,
    items,
    shippingAddress: address,
    regionId: customer.regionId,
    paymentMethod: input.paymentMethod,
    installments: input.paymentMethod === "credit" ? input.installments : undefined,
    subtotal,
    discount: 0,
    shipping,
    total,
    ...quoteState,
    statusHistory: [{ status: quoteState.status, changedAt: now }],
    createdAt: now,
  };
  const saved = saveOrder(order);
  updateQuoteStore(quote.id, { convertedOrderId: saved.id, status: "converted", addressId: finalAddressId });
  return saved;
}

function mockCurrentAdmin(): AdminUser {
  const id = getAdminSessionUserId();
  const user = id ? findAdminUserById(id) : undefined;
  if (!user) throw new Error("UNAUTHENTICATED");
  return user;
}

// Padrão da empresa para a faixa de preço do Novo pedido (mock, em localStorage). No real: store_settings.
const SALES_PRICING_KEY = "ecommerce.mock.salesPricing";
function readSalesPricing(): SalesPricingSettings {
  const defaults: SalesPricingSettings = { maxDiscountPercent: 0, maxSurchargePercent: 0, allowBlockedCustomerOrders: false };
  if (typeof window === "undefined") return defaults;
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(SALES_PRICING_KEY) ?? "{}") };
  } catch {
    return defaults;
  }
}

function mockPriceLimits(product: Product): SalesPriceLimits {
  const company = readSalesPricing();
  return {
    maxDiscountPercent: product.maxDiscountPercent ?? company.maxDiscountPercent,
    maxSurchargePercent: product.maxSurchargePercent ?? company.maxSurchargePercent,
  };
}

export const mockApiClient: ApiClient = {
  async getRegions(params): Promise<DeliveryRegion[]> {
    await delay();
    return listRegions().filter((r) => params?.includeInactive || r.active);
  },

  async getCategories(): Promise<Category[]> {
    await delay();
    return listCategories();
  },

  async getVendors(params): Promise<Vendor[]> {
    await delay();
    return listVendors().filter((v) => (params?.includeInactive || v.active) && (params?.featured ? v.isFeatured : true));
  },

  async getProducts(params: ProductQuery = {}): Promise<Paginated<Product>> {
    await delay();
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 24;
    const filtered = listProducts().filter((p) => {
      if (params.categoryId && p.categoryId !== params.categoryId) return false;
      if (params.vendorId && p.vendorId !== params.vendorId) return false;
      if (params.q) {
        const q = params.q.toLowerCase();
        if (!p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    const start = (page - 1) * pageSize;
    return {
      items: filtered.slice(start, start + pageSize),
      total: filtered.length,
      page,
      pageSize,
    };
  },

  async getProduct(id: string): Promise<Product> {
    await delay();
    const product = findProductById(id);
    if (!product) throw new Error(`Product not found: ${id}`);
    return product;
  },

  async getFeaturedPromotions(): Promise<Promotion[]> {
    await delay();
    return listPromotions().filter((p) => p.isFeatured && isPromotionActive(p));
  },

  async getBestSellingProducts(limit = 12): Promise<Product[]> {
    await delay();
    return getBestSellingProducts(findAllOrders(), listProducts(), limit);
  },

  async getStoreSettings(): Promise<StoreSettings> {
    await delay();
    return getSettings();
  },

  async getPromotionByCoupon(code: string): Promise<Promotion | null> {
    await delay();
    if (!getSettings().promotionsEnabled) return null;
    return findPromotionByCoupon(listPromotions(), code) ?? null;
  },

  async register(input: RegisterInput): Promise<Customer> {
    await delay(300);
    if (!isValidDocument(input.documentType, input.document)) throw new Error("INVALID_DOCUMENT");
    // Roteirização: a região não vem do formulário — é resolvida pelo bairro do endereço.
    const region = matchRegionByNeighborhood(listRegions(), input.address.neighborhood);
    const customer = createCustomer({ ...input, regionId: region?.id });
    setSessionCustomerId(customer.id);
    return customer;
  },

  async login(email: string, password: string): Promise<Customer> {
    await delay(300);
    const customer = verifyPassword(email, password);
    if (!customer) throw new Error("INVALID_CREDENTIALS");
    setSessionCustomerId(customer.id);
    return customer;
  },

  async checkFirstAccess(email: string): Promise<boolean> {
    await delay(200);
    return isFirstAccessPending(email);
  },

  async completeFirstAccess(input: { email: string; document: string; password: string }): Promise<Customer> {
    await delay(300);
    if (input.password.length < 6) throw new Error("WEAK_PASSWORD");
    const customer = completeFirstAccessStore(input.email, input.document, input.password);
    if (!customer) throw new Error("FIRST_ACCESS_INVALID");
    setSessionCustomerId(customer.id);
    return customer;
  },

  async resetPassword(_email: string): Promise<void> {
    await delay(300);
    // Mock não manda e-mail de verdade, então não tem como completar a redefinição por
    // aqui — só simula o "link enviado" (mesmo comportamento do backend real, que sempre
    // responde sucesso independente do e-mail existir, por segurança).
  },

  async logout(): Promise<void> {
    clearSession();
  },

  async getCurrentCustomer(): Promise<Customer | null> {
    await delay();
    const id = getSessionCustomerId();
    if (!id) return null;
    return findCustomerById(id) ?? null;
  },

  async createOrder(input: CreateOrderInput): Promise<Order> {
    await delay(400);
    const customer = findCustomerById(input.customerId);
    if (!customer) throw new Error("Cliente não autenticado");
    const address = customer.addresses.find((a) => a.id === input.addressId) ?? customer.addresses[0];
    if (!address) throw new Error("Cliente não tem endereço cadastrado");

    const products = input.items.map(({ productId, quantity }) => {
      const product = findProductById(productId);
      if (!product) throw new Error(`Product not found: ${productId}`);
      return { product, quantity };
    });
    const items = products.map(({ product, quantity }) => buildOrderItem(product, quantity));
    const subtotal = items.reduce((sum, item) => sum + item.estimatedSubtotal, 0);

    const settings = getSettings();
    if (settings.minOrderValue && subtotal < settings.minOrderValue) {
      throw new Error("BELOW_MIN_ORDER_VALUE");
    }

    // Cupom: revalidado aqui mesmo que já tenha sido pré-visto no checkout — nunca
    // confia só no valor calculado no cliente.
    let discount = 0;
    let shipping = calculateShipping(customer, settings);
    let appliedPromotion: Promotion | undefined;
    if (input.couponCode && settings.promotionsEnabled) {
      const promotion = findPromotionByCoupon(listPromotions(), input.couponCode);
      if (promotion) {
        appliedPromotion = promotion;
        if (promotion.type === "freeShipping") {
          shipping = 0;
        } else {
          discount = calculatePromotionDiscount(
            promotion,
            items.map((item, i) => ({ product: products[i].product, subtotal: item.estimatedSubtotal })),
            subtotal,
          );
        }
      }
    }

    const totals = calculateOrderTotals(items, shipping, { discount });
    const now = new Date().toISOString();

    const storeState = initialOrderState({ origin: "loja", paymentMethod: input.paymentMethod, stockShort: stockShort(items) });
    const order: Order = {
      id: `order-${Date.now()}`,
      orderNumber: nextOrderNumber(),
      customerId: customer.id,
      items,
      shippingAddress: address,
      regionId: customer.regionId,
      paymentMethod: input.paymentMethod,
      installments: input.paymentMethod === "credit" ? input.installments : undefined,
      ...totals,
      ...storeState,
      statusHistory: [{ status: storeState.status, changedAt: now }],
      createdAt: now,
    };

    const saved = saveOrder(order);
    if (appliedPromotion) updatePromotionStore(appliedPromotion.id, { currentUses: appliedPromotion.currentUses + 1 });
    return saved;
  },

  async getOrder(id: string): Promise<Order> {
    await delay();
    const order = findOrderById(id);
    if (!order) throw new Error(`Order not found: ${id}`);
    return order;
  },

  async getCustomerOrders(customerId: string): Promise<Order[]> {
    await delay();
    return findOrdersByCustomer(customerId);
  },

  async advanceOrderStatus(id: string, status: OrderStatus): Promise<Order> {
    await delay(300);
    const current = findOrderById(id);
    // Bloqueado só sai quando os motivos são resolvidos (financeiro, pagamento, estoque); cancelar pode sempre.
    if (current && status !== "CANCELLED" && (current.status === "BLOCKED" || status !== nextOrderStatus(current.status))) throw new Error("INVALID_TRANSITION");
    const order = advanceOrderStatusStore(id, status);
    if (!order) throw new Error(`Order not found: ${id}`);
    return order;
  },

  async updateOrderItems(id: string, adjustments: { productId: string; finalQuantity: number }[]): Promise<Order> {
    await delay(300);
    const existing = findOrderById(id);
    if (existing && (existing.status === "INVOICED" || existing.status === "OUT_FOR_DELIVERY" || existing.status === "DELIVERED") && !getSettings().allowAdjustmentsAfterDispatch) {
      throw new Error("ORDER_ALREADY_DISPATCHED");
    }
    const adminId = getAdminSessionUserId();
    const admin = adminId ? findAdminUserById(adminId) : null;
    const order = updateOrderItemsStore(id, adjustments, admin?.name ?? "Admin");
    if (!order) throw new Error(`Order not found: ${id}`);
    return order;
  },

  async createQuote(input: CreateQuoteInput): Promise<Quote> {
    await delay(300);
    const customerId = getSessionCustomerId();
    if (!customerId) throw new Error("UNAUTHENTICATED");
    const items: QuoteItem[] = input.items.map(({ productId, quantity }) => {
      const product = findProductById(productId);
      if (!product) throw new Error(`Product not found: ${productId}`);
      return {
        productId: product.id,
        vendorId: product.vendorId,
        name: product.name,
        sku: product.sku,
        unitType: product.unitType,
        quantity,
        ...(packSizeOf(product) > 1 ? { packSize: packSizeOf(product), packUnit: product.masterUnit, packaging: product.packaging } : {}),
        referenceUnitPrice: unitPriceOf(product),
      };
    });
    const quote: Quote = {
      id: `quote-${Date.now()}`,
      quoteNumber: nextQuoteNumber(),
      customerId,
      status: "requested",
      note: input.note,
      createdAt: new Date().toISOString(),
      items,
    };
    return saveQuoteStore(quote);
  },

  async getQuotes(): Promise<Quote[]> {
    await delay();
    const customerId = getSessionCustomerId();
    if (!customerId) return [];
    return findQuotesByCustomerStore(customerId);
  },

  async confirmQuoteAddress(id, input): Promise<Quote> {
    await delay(300);
    const customerId = getSessionCustomerId();
    if (!customerId) throw new Error("UNAUTHENTICATED");
    const quote = findQuoteByIdStore(id);
    if (!quote || quote.customerId !== customerId) throw new Error("NOT_FOUND");
    if (quote.status !== "accepted") throw new Error("QUOTE_NOT_ACCEPTED");

    let addressId: string;
    if ("addressId" in input) {
      const customer = findCustomerById(customerId);
      const address = customer?.addresses.find((a) => a.id === input.addressId);
      if (!address) throw new Error("ADDRESS_NOT_FOUND");
      addressId = address.id;
    } else {
      const created = createCustomerAddressStore(customerId, input.address);
      addressId = created.id;
    }
    return updateQuoteStore(id, { addressId });
  },

  async convertQuoteToOrder(id, input): Promise<Order> {
    await delay(400);
    const customerId = getSessionCustomerId();
    if (!customerId) throw new Error("UNAUTHENTICATED");
    return convertQuoteToOrderMock(id, customerId, input);
  },

  async getCarts(): Promise<Cart[]> {
    await delay();
    const customerId = getSessionCustomerId();
    if (!customerId) return [];
    return readCartsStore(customerId);
  },

  async syncCarts(carts: CartSyncInput[]): Promise<Cart[]> {
    await delay(200);
    const customerId = getSessionCustomerId();
    if (!customerId) throw new Error("UNAUTHENTICATED");
    return syncCartsStore(customerId, carts);
  },

  async registerAdmin(input: { name: string; email: string; password: string }): Promise<AdminUser> {
    await delay(300);
    const user = createAdminUser(input);
    setAdminSessionUserId(user.id);
    return { ...user, isPlatformOwner: user.role === "platformAdmin" };
  },

  async adminLogin(email: string, password: string): Promise<AdminUser> {
    await delay(300);
    const user = verifyAdminPassword(email, password);
    if (!user) throw new Error("INVALID_CREDENTIALS");
    setAdminSessionUserId(user.id);
    return { ...user, isPlatformOwner: user.role === "platformAdmin" };
  },

  async resetAdminPassword(_email: string): Promise<void> {
    await delay(300);
    // Mesma limitação de resetPassword — mock não envia e-mail, só simula sucesso.
  },

  async adminLogout(): Promise<void> {
    clearAdminSession();
  },

  async getCurrentAdminUser(): Promise<AdminUser | null> {
    await delay();
    const id = getAdminSessionUserId();
    if (!id) return null;
    const user = findAdminUserById(id);
    return user ? { ...user, isPlatformOwner: user.role === "platformAdmin" } : null;
  },

  async getCompanies(): Promise<Company[]> {
    await delay();
    return [
      {
        id: "00000000-0000-0000-0000-000000000001",
        name: "Full-Commerce (demo)",
        slug: "fullcommerce",
        branchCode: 1,
        active: true,
        createdAt: new Date().toISOString(),
        ecommerceType: "wholesale",
      },
    ];
  },

  async createCompany(): Promise<Company> {
    throw new Error("Cadastro de empresas só existe no modo com backend real (rest), não no mock.");
  },

  async updateCompany(): Promise<Company> {
    throw new Error("Cadastro de empresas só existe no modo com backend real (rest), não no mock.");
  },

  async deleteCompany(): Promise<void> {
    throw new Error("Cadastro de empresas só existe no modo com backend real (rest), não no mock.");
  },

  async uploadCompanyLogo(): Promise<string> {
    throw new Error("Cadastro de empresas só existe no modo com backend real (rest), não no mock.");
  },

  async getCompanyAdmins(): Promise<CompanyAdminLogin[]> {
    throw new Error("Cadastro de empresas só existe no modo com backend real (rest), não no mock.");
  },

  async createCompanyAdmin(): Promise<CompanyAdminLogin> {
    throw new Error("Cadastro de empresas só existe no modo com backend real (rest), não no mock.");
  },

  async resetCompanyAdminPassword(): Promise<void> {
    throw new Error("Cadastro de empresas só existe no modo com backend real (rest), não no mock.");
  },

  async deployCompany(): Promise<CompanyDeployResult> {
    throw new Error("Cadastro de empresas só existe no modo com backend real (rest), não no mock.");
  },

  async getSalesTeam(): Promise<SalesPerson[]> {
    await delay();
    return listSalesTeam();
  },

  async createSalesPerson(role: SalesRole, input: SalesPersonInput): Promise<SalesPerson> {
    await delay(200);
    const all = listSalesTeam();
    validateMockSalesPerson(role, input, all);
    const person: SalesPerson = {
      id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role,
      code: Math.max(0, ...all.filter((p) => p.role === role).map((p) => p.code)) + 1,
      name: input.name.trim(),
      parentId: role === "gerente" ? undefined : input.parentId,
      adminId: input.adminId || undefined,
      erpCode: input.erpCode?.trim() || undefined,
      active: true,
      createdAt: new Date().toISOString(),
    };
    saveSalesTeam([...all, person]);
    return person;
  },

  async getSalesGoals(month: string): Promise<SalesGoal[]> {
    await delay();
    return listSalesGoals().filter((g) => g.month === month);
  },

  async saveSalesGoals(month: string, goals: Array<Omit<SalesGoal, "month">>): Promise<SalesGoal[]> {
    await delay(200);
    if (mockCurrentAdmin().role !== "platformAdmin") throw new Error("FORBIDDEN");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("INVALID_MONTH");
    const team = new Set(listSalesTeam().map((p) => p.id));
    const clean = goals
      .filter((g) => team.has(g.salesPersonId))
      .map((g) => ({ salesPersonId: g.salesPersonId, month, targetValue: Math.max(0, Number(g.targetValue) || 0), targetPositivation: Math.max(0, Math.trunc(Number(g.targetPositivation) || 0)) }));
    const others = listSalesGoals().filter((g) => g.month !== month || !clean.some((c) => c.salesPersonId === g.salesPersonId));
    saveSalesGoalsStore([...others, ...clean]);
    return listSalesGoals().filter((g) => g.month === month);
  },

  async getSalesMe(): Promise<SalesMe | null> {
    await delay();
    const admin = mockCurrentAdmin();
    const me = listSalesTeam().find((p) => p.adminId === admin.id && p.active);
    return me ? { salesPersonId: me.id, role: me.role, name: me.name } : null;
  },

  // Trava por aparelho (mock): mesmo fluxo do servidor, guardado no navegador. Sem cabeçalho aqui: o "aparelho" é o navegador.
  async getSellerDeviceState(): Promise<SellerDeviceState> {
    await delay();
    const admin = mockCurrentAdmin();
    const lockOn = getSettings().sellerApp?.deviceLock === true;
    if (admin.role !== "staff" || !lockOn) return { lockOn, status: "not_needed" };
    const key = getDeviceKey();
    const dev = mockDevices().find((d) => d.key === key && d.adminId === admin.id);
    return { lockOn, status: !dev ? "not_activated" : dev.revokedAt ? "revoked" : "ok" };
  },

  async previewSellerActivation(input): Promise<SellerIdentity> {
    await delay();
    return mockIdentity(mockActiveLink(input));
  },

  async activateSellerDevice(input) {
    await delay(200);
    const link = mockActiveLink(input);
    const now = new Date().toISOString();
    const key = `mock-${Math.random().toString(36).slice(2)}`;
    const devices = mockDevices().map((d) => (d.adminId === link.adminId && !d.revokedAt ? { ...d, revokedAt: now, revokedReason: "novo aparelho ativado" } : d));
    devices.push({ id: key, key, adminId: link.adminId, label: input.label, activatedAt: now, lastSeenAt: now });
    saveMock(DEVICES_KEY, devices);
    saveMock(LINKS_KEY, mockLinks().map((l) => (l.token === link.token ? { ...l, usedAt: now } : l)));
    setDeviceKey(key);
    setAdminSessionUserId(link.adminId);
    const user = findAdminUserById(link.adminId);
    if (!user) throw new Error("INVALID_ACTIVATION");
    return { adminUser: { ...user, isPlatformOwner: user.role === "platformAdmin" }, identity: mockIdentity(link) };
  },

  async sellerDeviceLogin(): Promise<AdminUser> {
    await delay();
    const dev = mockDevices().find((d) => d.key === getDeviceKey());
    if (!dev) throw new Error("DEVICE_NOT_ACTIVATED");
    if (dev.revokedAt) throw new Error("DEVICE_REVOKED");
    const user = findAdminUserById(dev.adminId);
    if (!user) throw new Error("DEVICE_NOT_ACTIVATED");
    setAdminSessionUserId(user.id);
    return { ...user, isPlatformOwner: user.role === "platformAdmin" };
  },

  async sendSellerHeartbeat(input): Promise<void> {
    const admin = mockCurrentAdmin();
    const all = readJson<Record<string, unknown>>(PRESENCE_KEY, {});
    const track = getSettings().sellerApp?.locationTracking === true;
    all[admin.id] = {
      ...(all[admin.id] as object),
      lastSeenAt: new Date().toISOString(),
      appVersion: input.appVersion,
      lastSyncAt: input.lastSyncAt,
      deviceLabel: input.deviceLabel,
      ...(track && input.lat != null ? { lat: input.lat, lng: input.lng, accuracy: input.accuracy, locatedAt: new Date().toISOString() } : {}),
    };
    saveMock(PRESENCE_KEY, all);
  },

  async getFieldTeam(): Promise<FieldTeamMember[]> {
    await delay();
    const presence = readJson<Record<string, Partial<FieldTeamMember>>>(PRESENCE_KEY, {});
    const today = todayInSaoPaulo();
    const orders = findAllOrders().filter((o) => o.createdAt.slice(0, 10) === today && o.status !== "CANCELLED");
    return listSalesTeam()
      .filter((p) => p.active)
      .map((p) => {
        const mine = orders.filter((o) => (o as { sellerAdminId?: string }).sellerAdminId === p.adminId && p.adminId);
        return {
          salesPersonId: p.id,
          role: p.role,
          code: p.code,
          erpCode: p.erpCode,
          name: p.name,
          hasLogin: Boolean(p.adminId),
          ...(p.adminId ? presence[p.adminId] : {}),
          todayOrders: mine.length,
          todayTotal: mine.reduce((t, o) => t + o.total, 0),
        };
      });
  },

  async getSellerAccess(salesPersonId: string): Promise<SellerAccess> {
    await delay();
    const person = listSalesTeam().find((p) => p.id === salesPersonId);
    const lockOn = getSettings().sellerApp?.deviceLock === true;
    if (!person?.adminId) return { lockOn, device: null, link: null, history: [] };
    const now = new Date().toISOString();
    const devices = mockDevices().filter((d) => d.adminId === person.adminId).reverse();
    const link = mockLinks().filter((l) => l.adminId === person.adminId && !l.usedAt && !l.revokedAt && l.expiresAt > now).pop();
    const strip = ({ key: _k, adminId: _a, ...d }: MockDevice) => d;
    const active = devices.find((d) => !d.revokedAt);
    return { lockOn, device: active ? strip(active) : null, link: link ? { createdAt: link.createdAt, expiresAt: link.expiresAt } : null, history: devices.filter((d) => d.revokedAt).map(strip) };
  },

  async createSellerActivationLink(salesPersonId: string): Promise<SellerActivationLink> {
    await delay(200);
    const person = listSalesTeam().find((p) => p.id === salesPersonId);
    if (!person?.adminId) throw new Error("NO_LOGIN");
    const now = new Date();
    const token = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    const abc = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
    const raw = Array.from({ length: 8 }, () => abc[Math.floor(Math.random() * abc.length)]).join("");
    const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    const expiresAt = new Date(now.getTime() + 48 * 3600_000).toISOString();
    const links = mockLinks().map((l) => (l.adminId === person.adminId && !l.usedAt && !l.revokedAt ? { ...l, revokedAt: now.toISOString() } : l));
    links.push({ token, code, adminId: person.adminId, createdAt: now.toISOString(), expiresAt });
    saveMock(LINKS_KEY, links);
    return { url: `${typeof window === "undefined" ? "" : window.location.origin}/vendedor/ativar?t=${token}`, code, expiresAt };
  },

  async revokeSellerDevice(salesPersonId: string): Promise<void> {
    await delay(200);
    const person = listSalesTeam().find((p) => p.id === salesPersonId);
    if (!person?.adminId) return;
    const now = new Date().toISOString();
    saveMock(DEVICES_KEY, mockDevices().map((d) => (d.adminId === person.adminId && !d.revokedAt ? { ...d, revokedAt: now, revokedReason: "desligado pelo administrador" } : d)));
    saveMock(LINKS_KEY, mockLinks().map((l) => (l.adminId === person.adminId && !l.usedAt && !l.revokedAt ? { ...l, revokedAt: now } : l)));
  },

  async getSalesGoal(): Promise<SalesGoal | null> {
    await delay();
    const admin = mockCurrentAdmin();
    const me = listSalesTeam().find((p) => p.adminId === admin.id && p.active);
    if (!me) return null;
    const month = todayInSaoPaulo().slice(0, 7);
    const goal = listSalesGoals().find((g) => g.salesPersonId === me.id && g.month === month);
    return goal && (goal.targetValue > 0 || goal.targetPositivation > 0) ? goal : null;
  },

  async updateSalesPerson(id: string, patch: Partial<SalesPersonInput>): Promise<SalesPerson> {
    await delay(200);
    const all = listSalesTeam();
    const current = all.find((p) => p.id === id);
    if (!current) throw new Error("NOT_FOUND");
    const next: SalesPerson = {
      ...current,
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.parentId !== undefined ? { parentId: patch.parentId } : {}),
      ...(patch.adminId !== undefined ? { adminId: patch.adminId || undefined } : {}),
      ...(patch.erpCode !== undefined ? { erpCode: patch.erpCode?.trim() || undefined } : {}),
      ...(patch.active !== undefined ? { active: patch.active } : {}),
    };
    validateMockSalesPerson(next.role, next, all, id);
    if (next.active === false && all.some((p) => p.parentId === id && p.active)) throw new Error("HAS_ACTIVE_CHILDREN");
    saveSalesTeam(all.map((p) => (p.id === id ? next : p)));
    if (next.role === "vendedor") {
      for (const c of listCustomers().filter((c) => c.salesRepId === id)) updateCustomerStore(c.id, { assignedStaffId: next.adminId });
    }
    return next;
  },

  async getTeamMembers(): Promise<AdminUser[]> {
    await delay();
    return listTeamMembers();
  },

  async createTeamMember(input: CreateTeamMemberInput): Promise<AdminUser> {
    await delay(300);
    return createTeamMemberStore(input);
  },

  async updateTeamMember(id: string, patch: UpdateTeamMemberInput): Promise<AdminUser> {
    await delay(300);
    return updateTeamMemberStore(id, patch);
  },

  async getStaffSectors() {
    await delay();
    return listStaffSectors();
  },

  async createStaffSector(name: string) {
    await delay(200);
    return createStaffSectorStore(name);
  },

  async updateStaffSector(id, patch) {
    await delay(200);
    return updateStaffSectorStore(id, patch);
  },

  async deleteStaffSector(id: string) {
    await delay(200);
    deleteStaffSectorStore(id);
  },

  async getAccessProfiles(): Promise<AccessProfile[]> {
    await delay();
    return listAccessProfiles();
  },

  async createAccessProfile(input: { name: string; description?: string; permissions?: PermissionKey[]; copyFromId?: string }): Promise<AccessProfile> {
    await delay(200);
    return createAccessProfileStore(input);
  },

  async updateAccessProfile(id: string, patch: { name?: string; description?: string; permissions?: PermissionKey[] }): Promise<AccessProfile> {
    await delay(200);
    return updateAccessProfileStore(id, patch);
  },

  async deleteAccessProfile(id: string): Promise<void> {
    await delay(200);
    deleteAccessProfileStore(id);
  },

  async getAccessAudit(): Promise<AccessAuditEntry[]> {
    await delay();
    return listAccessAudit();
  },

  async getActivityClients(): Promise<ActivityClient[]> {
    await delay();
    return listActivityClients();
  },

  async createActivityClient(input): Promise<ActivityClient> {
    await delay(200);
    return createActivityClientStore(input);
  },

  async updateActivityClient(id, patch): Promise<ActivityClient> {
    await delay(200);
    return updateActivityClientStore(id, patch);
  },

  async getActivityOutcomes(): Promise<ActivityOutcome[]> {
    await delay();
    return listActivityOutcomes();
  },

  async createActivityOutcome(name: string): Promise<ActivityOutcome> {
    await delay(200);
    return createActivityOutcomeStore(name);
  },

  async updateActivityOutcome(id, patch): Promise<ActivityOutcome> {
    await delay(200);
    return updateActivityOutcomeStore(id, patch);
  },

  async getActivities(params): Promise<Activity[]> {
    await delay();
    return listActivities(params);
  },

  async createActivity(input): Promise<Activity> {
    await delay(300);
    const adminId = getAdminSessionUserId();
    return createActivityStore({ ...input, createdByAdminId: adminId ?? "unknown" });
  },

  async updateActivity(id, patch): Promise<Activity> {
    await delay(300);
    return updateActivityStore(id, patch);
  },

  async uploadActivityImage(file: File): Promise<string> {
    await delay(300);
    return resizeImageToDataUrl(file);
  },

  async createProduct(input: CreateProductInput): Promise<Product> {
    await delay(300);
    return createProductStore(input);
  },

  async getAdminProducts(): Promise<Product[]> {
    await delay();
    const adminId = getAdminSessionUserId();
    const admin = adminId ? findAdminUserById(adminId) : null;
    const all = listProducts();
    return admin?.role === "vendorAdmin" ? all.filter((p) => p.vendorId === admin.vendorId) : all;
  },

  async getAdminProduct(id): Promise<Product> {
    await delay();
    const product = findProductById(id);
    if (!product) throw new Error("NOT_FOUND");
    return product;
  },

  async getProductSaleUnits(productId: string): Promise<ProductSaleUnit[]> {
    await delay();
    const product = findProductById(productId);
    if (!product) throw new Error("NOT_FOUND");
    const saved = listSaleUnits().filter((u) => u.productId === productId);
    return saved.length ? saved.sort((a, b) => a.sort - b.sort) : defaultSaleUnits(product);
  },

  async saveProductSaleUnits(productId: string, units: ProductSaleUnitInput[]): Promise<ProductSaleUnit[]> {
    await delay(200);
    if (!findProductById(productId)) throw new Error("NOT_FOUND");
    const problems = saleUnitsProblems(units);
    if (problems.length) throw new Error(problems[0]);
    const clean: ProductSaleUnit[] = units.map((u, i) => ({ ...u, unit: u.unit.toUpperCase(), id: `su-${productId}-${i}-${Date.now()}`, productId, sort: i }));
    if (!clean.some((u) => u.isDefault && u.active)) {
      const first = clean.find((u) => u.active);
      clean.forEach((u) => (u.isDefault = u === first));
    }
    saveSaleUnitsStore([...listSaleUnits().filter((u) => u.productId !== productId), ...clean]);
    return clean;
  },

  async updateProduct(id: string, patch: UpdateProductInput): Promise<Product> {
    await delay(300);
    return updateProductStore(id, patch);
  },

  async uploadProductPhoto(_productId: string | null, file: File): Promise<string> {
    await delay(400);
    return resizeImageToDataUrl(file);
  },

  async getAdminOrders(params): Promise<Order[]> {
    await delay();
    return findAllOrders(params);
  },

  async getAdminOrder(id): Promise<Order> {
    await delay();
    const order = findOrderById(id);
    if (!order) throw new Error("NOT_FOUND");
    return order;
  },

  async getAdminQuotes(): Promise<Quote[]> {
    await delay();
    return findAllQuotesStore();
  },

  async respondAdminQuote(id, patch): Promise<Quote> {
    await delay(300);
    const row: Partial<Quote> = { ...patch };
    if (patch.status === "quoted") row.quotedAt = new Date().toISOString();
    return updateQuoteStore(id, row);
  },

  async convertAdminQuoteToOrder(id, input): Promise<Order> {
    await delay(400);
    const quote = findQuoteByIdStore(id);
    if (!quote) throw new Error("NOT_FOUND");
    return convertQuoteToOrderMock(id, quote.customerId, input);
  },

  // ---------- Força de vendas (mock): carteira = o próprio vendedor; administrador vê todos ----------
  async getSalesCustomers(): Promise<Customer[]> {
    await delay();
    const admin = mockCurrentAdmin();
    const today = todayInSaoPaulo();
    const blocked = new Set(listReceivablesStore().filter((r) => !r.paid && r.dueDate < today).map((r) => r.customerId));
    return customersInPortfolio(listCustomers(), mockPortfolio(admin)).map((c) => ({
      ...c,
      financeBlocked: blocked.has(c.id) || undefined,
    }));
  },

  async getSalesSync(): Promise<SalesSnapshot> {
    const [customers, products, orders, drafts, goal] = await Promise.all([
      mockApiClient.getSalesCustomers(),
      mockApiClient.getSalesProducts(),
      mockApiClient.getSalesOrders(),
      mockApiClient.getOrderDrafts(),
      mockApiClient.getSalesGoal(),
    ]);
    const me = await mockApiClient.getSalesMe();
    const finance: Record<string, CustomerFinance> = {};
    const customerOrders: Record<string, Order[]> = {};
    for (const c of customers) {
      finance[c.id] = await mockApiClient.getSalesCustomerFinance(c.id);
      customerOrders[c.id] = orders.filter((o) => o.customerId === c.id).slice(0, 10);
    }
    return { syncedAt: new Date().toISOString(), customers, products, orders, drafts, finance, customerOrders, goal, me };
  },

  async getSalesCustomerFinance(customerId: string): Promise<CustomerFinance> {
    await delay();
    const list = listReceivablesStore()
      .filter((r) => r.customerId === customerId)
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate));
    return { receivables: list, summary: receivablesSummary(list, todayInSaoPaulo()), allowBlockedCustomerOrders: readSalesPricing().allowBlockedCustomerOrders };
  },

  async getReceivables(query?: { customerId?: string; status?: "open" | "overdue" | "paid" | "all" }): Promise<Receivable[]> {
    await delay();
    const today = todayInSaoPaulo();
    const status = query?.status ?? "open";
    const customers = new Map(listCustomers().map((c) => [c.id, c]));
    return listReceivablesStore()
      .filter((r) => !query?.customerId || r.customerId === query.customerId)
      .filter((r) => status === "all" || (status === "paid" ? r.paid : status === "overdue" ? !r.paid && r.dueDate < today : !r.paid))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .map((r) => ({ ...r, customerName: customerDisplayName(customers.get(r.customerId)) }));
  },

  async createReceivable(input: ReceivableInput): Promise<Receivable> {
    await delay();
    if (!findCustomerById(input.customerId)) throw new Error("CUSTOMER_NOT_FOUND");
    if (!input.documentNumber.trim()) throw new Error("DOCUMENT_REQUIRED");
    if (!(input.amount > 0)) throw new Error("INVALID_AMOUNT");
    return createReceivableStore(input, mockCurrentAdmin().name);
  },

  async updateReceivable(id: string, patch: Partial<Omit<ReceivableInput, "customerId">>): Promise<Receivable> {
    await delay();
    const current = listReceivablesStore().find((r) => r.id === id);
    if (!current) throw new Error("NOT_FOUND");
    if (current.paid) throw new Error("ALREADY_PAID");
    return updateReceivableStore(id, patch);
  },

  async payReceivable(id: string, input: { paidAmount: number; paidAt: string; paymentMethod?: string }): Promise<Receivable> {
    await delay();
    const current = listReceivablesStore().find((r) => r.id === id);
    if (!current) throw new Error("NOT_FOUND");
    if (current.paid) throw new Error("ALREADY_PAID");
    return updateReceivableStore(id, {
      paid: true,
      paidAmount: Math.round(input.paidAmount * 100) / 100,
      paidAt: input.paidAt,
      paymentMethod: input.paymentMethod,
      paidByName: mockCurrentAdmin().name,
    });
  },

  async unpayReceivable(id: string): Promise<Receivable> {
    await delay();
    return updateReceivableStore(id, { paid: false, paidAmount: undefined, paidAt: undefined, paymentMethod: undefined, paidByName: undefined });
  },

  async deleteReceivable(id: string): Promise<void> {
    await delay();
    const current = listReceivablesStore().find((r) => r.id === id);
    if (current?.paid) throw new Error("ALREADY_PAID");
    deleteReceivableStore(id);
  },

  async releaseOrder(id: string, note?: string): Promise<Order> {
    await delay();
    const order = findOrderById(id);
    if (!order?.financialHold) throw new Error("NOT_FOUND");
    return replaceOrder({ ...order, ...withHistory(order, releaseBlockReason(order, "financeiro")), financialHold: undefined, financialStatus: "released", financialNote: note?.trim() || undefined, financialReleasedAt: new Date().toISOString(), financialReleasedBy: mockCurrentAdmin().name });
  },

  async getSalesOrders(): Promise<SalesOrder[]> {
    await delay();
    const admin = mockCurrentAdmin();
    const portfolio = mockPortfolio(admin);
    const all = portfolio === null;
    const customers = new Map(listCustomers().map((c) => [c.id, c]));
    const mine = new Set(customersInPortfolio(listCustomers(), portfolio).map((c) => c.id));
    return findAllOrders()
      .filter((o) => all || mine.has(o.customerId) || o.sellerName === admin.name)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 150)
      .map((o) => {
        const c = customers.get(o.customerId);
        return { ...o, customerName: customerDisplayName(c) || undefined };
      });
  },

  async getSalesCustomerOrders(customerId: string): Promise<Order[]> {
    await delay();
    return findOrdersByCustomer(customerId).slice(0, 10);
  },

  async getSalesProducts(): Promise<SalesProduct[]> {
    await delay();
    return listProducts()
      .filter((p) => p.status === "active")
      .map((p) => ({ ...p, listPrice: unitPriceOf(p), priceLimits: mockPriceLimits(p) }));
  },

  async getSalesPricing(): Promise<SalesPricingSettings> {
    await delay();
    return readSalesPricing();
  },

  async updateSalesPricing(patch: Partial<SalesPricingSettings>): Promise<SalesPricingSettings> {
    await delay(200);
    const clamp = (n: number) => Math.max(0, Math.min(100, Number(n) || 0));
    const current = readSalesPricing();
    const next: SalesPricingSettings = {
      maxDiscountPercent: patch.maxDiscountPercent != null ? clamp(patch.maxDiscountPercent) : current.maxDiscountPercent,
      maxSurchargePercent: patch.maxSurchargePercent != null ? clamp(patch.maxSurchargePercent) : current.maxSurchargePercent,
      allowBlockedCustomerOrders: patch.allowBlockedCustomerOrders ?? current.allowBlockedCustomerOrders,
    };
    if (typeof window !== "undefined") localStorage.setItem(SALES_PRICING_KEY, JSON.stringify(next));
    return next;
  },

  async createAdminOrder(input: CreateAdminOrderInput): Promise<Order | OrderAuthorization> {
    await delay(400);
    const admin = mockCurrentAdmin();
    return mockCreateSalesOrder(input, { sellerId: admin.id, sellerName: admin.name });
  },

  async getOrderAuthorizations(status = "pending"): Promise<OrderAuthorization[]> {
    await delay();
    const scope = mockPortfolio(mockCurrentAdmin());
    return listAuthorizations().filter((a) => (status === "all" || a.status === status) && (scope === null || scope.admins.includes(a.sellerAdminId)));
  },

  async approveOrderAuthorization(id: string, note?: string) {
    await delay(300);
    const auth = listAuthorizations().find((a) => a.id === id);
    if (!auth) throw new Error("NOT_FOUND");
    if (auth.status !== "pending") throw new Error("ALREADY_DECIDED");
    const who = mockCurrentAdmin().name;
    const order = (await mockCreateSalesOrder(authorizationInputs()[id], { sellerId: auth.sellerAdminId, sellerName: auth.sellerName ?? "", authorizedBy: who })) as Order;
    const next = saveAuthorization({ ...auth, status: "approved", decidedBy: who, decidedAt: new Date().toISOString(), orderId: order.id, note: note?.trim() || undefined });
    return { authorization: next, order };
  },

  async rejectOrderAuthorization(id: string, note: string) {
    await delay(300);
    if (!note?.trim()) throw new Error("NOTE_REQUIRED");
    const auth = listAuthorizations().find((a) => a.id === id);
    if (!auth) throw new Error("NOT_FOUND");
    if (auth.status !== "pending") throw new Error("ALREADY_DECIDED");
    const who = mockCurrentAdmin().name;
    const next = saveAuthorization({ ...auth, status: "rejected", decidedBy: who, decidedAt: new Date().toISOString(), note: note.trim() });
    const input = authorizationInputs()[id];
    saveDraftStore(auth.sellerAdminId, id, auth.customerId, {
      addressId: input.addressId,
      paymentMethod: input.paymentMethod,
      installments: input.installments,
      note: input.note,
      items: input.items.map(({ listPriceSeen: _seen, ...l }) => l),
      returnIssues: auth.issues,
      returnMessage: `Não autorizado por ${who}: ${note.trim()}`,
    });
    return { authorization: next };
  },

  async getSalesAuthorizations(): Promise<OrderAuthorization[]> {
    await delay();
    const admin = mockCurrentAdmin();
    return listAuthorizations().filter((a) => a.sellerAdminId === admin.id);
  },

  async confirmOrderPayment(id: string): Promise<Order> {
    await delay();
    const order = findOrderById(id);
    if (!order) throw new Error("NOT_FOUND");
    if (order.paymentStatus === "confirmed") throw new Error("ALREADY_CONFIRMED");
    return replaceOrder({
      ...order,
      ...withHistory(order, releaseBlockReason(order, "pagamento")),
      paymentStatus: "confirmed",
      paymentConfirmedAt: new Date().toISOString(),
      paymentConfirmedBy: mockCurrentAdmin().name,
    });
  },

  async releaseOrderBlock(id: string, reason: "estoque" | "cadastro"): Promise<Order> {
    await delay();
    const order = findOrderById(id);
    if (!order || !(order.blockReasons ?? []).includes(reason)) throw new Error("NOT_FOUND");
    return replaceOrder({ ...order, ...withHistory(order, releaseBlockReason(order, reason)) });
  },

  async rejectFinancialOrder(id: string, note: string): Promise<Order> {
    await delay();
    if (!note?.trim()) throw new Error("NOTE_REQUIRED");
    const order = findOrderById(id);
    if (!order?.financialHold) throw new Error("NOT_FOUND");
    return replaceOrder({ ...order, financialStatus: "rejected", financialNote: note.trim(), financialReleasedBy: mockCurrentAdmin().name, financialReleasedAt: new Date().toISOString() });
  },

  async getFinancialHolds(status = "pending"): Promise<FinancialHoldOrder[]> {
    await delay();
    const today = todayInSaoPaulo();
    const customers = new Map(listCustomers().map((c) => [c.id, c]));
    return findAllOrders()
      .filter((o) =>
        status === "payment"
          ? o.status === "BLOCKED" && (o.blockReasons ?? []).includes("pagamento")
          : o.financialHold && (status === "all" || (o.financialStatus ?? "pending") === status),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((o) => {
        const c = customers.get(o.customerId);
        const finance = receivablesSummary(listReceivablesStore().filter((r) => r.customerId === o.customerId), today);
        return { ...o, customerName: customerDisplayName(c) || undefined, finance };
      });
  },

  async getOrderDrafts(): Promise<OrderDraft[]> {
    await delay();
    return listDrafts(mockCurrentAdmin().id);
  },

  async saveOrderDraft(id: string, input: { customerId: string; data: OrderDraftData }): Promise<OrderDraft> {
    await delay(200);
    return saveDraftStore(mockCurrentAdmin().id, id, input.customerId, input.data);
  },

  async deleteOrderDraft(id: string): Promise<void> {
    await delay(200);
    deleteDraftStore(mockCurrentAdmin().id, id);
  },

  async getAdminCarts(): Promise<Cart[]> {
    await delay();
    return findAllCartsWithItemsStore();
  },

  async getAdminCustomers(): Promise<Customer[]> {
    await delay();
    return listCustomers();
  },

  async createAdminCustomer(input: AdminCreateCustomerInput): Promise<Customer> {
    await delay(300);
    if (!isValidDocument(input.documentType, input.document)) throw new Error("INVALID_DOCUMENT");
    const region = matchRegionByNeighborhood(listRegions(), input.address.neighborhood);
    // Sem setSessionCustomerId: quem cadastra é o admin, não vira o cliente logado.
    const { preferredPaymentMethod, salesRepId, tradeName, stateRegistration, ...rest } = input;
    const rep = salesRepId ? listSalesTeam().find((p) => p.id === salesRepId && p.role === "vendedor") : undefined;
    if (salesRepId && !rep) throw new Error("SALES_REP_NOT_FOUND");
    const { assignedStaffId: legacyStaff, ...base } = rest;
    const assignedStaffId = rep ? rep.adminId : legacyStaff;
    const customer = createCustomer({ ...base, password: `tmp-${Date.now()}-${Math.random()}`, regionId: region?.id });
    markFirstAccessPending(customer.id);
    // Quem cadastrou = a pessoa logada no painel agora.
    const sessionAdminId = getAdminSessionUserId();
    const admin = sessionAdminId ? findAdminUserById(sessionAdminId) : undefined;
    return updateCustomerStore(customer.id, {
      preferredPaymentMethod,
      assignedStaffId,
      salesRepId: rep?.id,
      tradeName: tradeName?.trim() || undefined,
      stateRegistration: stateRegistration?.trim() || undefined,
      createdVia: "painel",
      createdByName: admin?.name,
    });
  },

  async updateCustomer(id, patch): Promise<Customer> {
    await delay(300);
    const current = findCustomerById(id);
    const digits = (v?: string) => (v ?? "").replace(/\D/g, "");
    if (current && patch.document !== undefined && digits(patch.document) !== digits(current.document)) {
      const type = patch.documentType ?? current.documentType;
      if (!isValidDocument(type, patch.document)) throw new Error("INVALID_DOCUMENT");
      if (listCustomers().some((c) => c.id !== id && digits(c.document) === digits(patch.document))) throw new Error("DOCUMENT_IN_USE");
    }
    if (current && patch.email !== undefined && patch.email.trim().toLowerCase() !== current.email.toLowerCase()) {
      if (listCustomers().some((c) => c.id !== id && c.email.toLowerCase() === patch.email!.trim().toLowerCase())) throw new Error("EMAIL_IN_USE");
    }
    if ("salesRepId" in patch) {
      const rep = patch.salesRepId ? listSalesTeam().find((p) => p.id === patch.salesRepId && p.role === "vendedor") : undefined;
      if (patch.salesRepId && !rep) throw new Error("SALES_REP_NOT_FOUND");
      return updateCustomerStore(id, { ...patch, salesRepId: rep?.id, assignedStaffId: rep?.adminId });
    }
    return updateCustomerStore(id, patch);
  },

  async createCustomerAddress(customerId: string, input: Omit<Address, "id">): Promise<Address> {
    await delay(300);
    return createCustomerAddressStore(customerId, input);
  },

  async updateCustomerAddress(addressId: string, patch: Partial<Omit<Address, "id">>): Promise<Address> {
    await delay(300);
    return updateCustomerAddressStore(addressId, patch);
  },

  async createVendor(input: Omit<Vendor, "id">): Promise<Vendor> {
    await delay(300);
    return createVendorStore(input);
  },

  async updateVendor(id: string, patch: Partial<Omit<Vendor, "id">>): Promise<Vendor> {
    await delay(300);
    return updateVendorStore(id, patch);
  },

  async createRegion(input: Omit<DeliveryRegion, "id">): Promise<DeliveryRegion> {
    await delay(300);
    return createRegionStore(input);
  },

  async updateRegion(id: string, patch: Partial<Omit<DeliveryRegion, "id">>): Promise<DeliveryRegion> {
    await delay(300);
    return updateRegionStore(id, patch);
  },

  async deleteRegion(id: string): Promise<void> {
    await delay(300);
    deleteRegionStore(id);
  },

  async updateStoreSettings(patch: Partial<StoreSettings>): Promise<StoreSettings> {
    await delay(300);
    return updateSettings(patch);
  },

  async uploadLogo(file: File): Promise<string> {
    await delay(400);
    return resizeImageToDataUrl(file, 400, 0.9);
  },

  async uploadVendorLogo(file: File): Promise<string> {
    await delay(400);
    return resizeImageToDataUrl(file, 400, 0.9);
  },

  async getAdminPromotions(params): Promise<Promotion[]> {
    await delay();
    const all = listPromotions();
    return params?.vendorId ? all.filter((p) => p.rules.vendorId === params.vendorId) : all;
  },

  async createPromotion(input: CreatePromotionInput): Promise<Promotion> {
    await delay(300);
    return createPromotionStore(input);
  },

  async updatePromotion(id: string, patch: UpdatePromotionInput): Promise<Promotion> {
    await delay(300);
    return updatePromotionStore(id, patch);
  },

  async createCategory(input: Omit<Category, "id">): Promise<Category> {
    await delay(300);
    return createCategoryStore(input);
  },

  async updateCategory(id: string, patch: Partial<Omit<Category, "id">>): Promise<Category> {
    await delay(300);
    return updateCategoryStore(id, patch);
  },

  async deleteCategory(id: string): Promise<void> {
    await delay(300);
    deleteCategoryStore(id);
  },
};

export { packageLabels } from "./data";

// Pedido do vendedor (mesma regra do servidor): problema de item recusa (status de retorno); preço fora da faixa ou
// divergente vira autorização pendente (bloqueio comercial) até alguém autorizar.
async function mockCreateSalesOrder(
  input: CreateAdminOrderInput,
  opts: { sellerId: string; sellerName: string; authorizedBy?: string },
): Promise<Order | OrderAuthorization> {
    const admin = { id: opts.sellerId, name: opts.sellerName };
    if (input.clientRequestId && !opts.authorizedBy) {
      const pending = listAuthorizations().find((a) => authorizationInputs()[a.id]?.clientRequestId === input.clientRequestId);
      if (pending) return pending;
    }
    const customer = findCustomerById(input.customerId);
    if (!customer) throw new Error("CUSTOMER_NOT_FOUND");
    if (customerPendingFields(customer).length) throw new Error("CUSTOMER_INCOMPLETE");
    const address = customer.addresses.find((a) => a.id === input.addressId);
    if (!address) throw new Error("ADDRESS_NOT_FOUND");
    if (!input.items.length) throw new Error("EMPTY_ORDER");
    const finance = receivablesSummary(
      listReceivablesStore().filter((r) => r.customerId === customer.id),
      todayInSaoPaulo(),
    );
    if (finance.blocked && !readSalesPricing().allowBlockedCustomerOrders) throw new Error("CUSTOMER_BLOCKED");
    // Status de retorno: confere todos os itens e devolve as divergências juntas (igual ao servidor).
    const issues: OrderIssue[] = [];
    const items: OrderItem[] = input.items.flatMap((line) => {
      const product = findProductById(line.productId);
      if (!product || product.status !== "active") {
        issues.push({ productId: line.productId, sku: product?.sku, name: product?.name ?? "Produto", code: "PRODUCT_NOT_FOUND", message: "Produto inativo ou fora de linha. Tire do pedido." });
        return [];
      }
      const sales = { listPrice: unitPriceOf(product), priceLimits: mockPriceLimits(product) };
      const range = salesPriceRange(sales);
      const listPrice = range.base;
      const unitPrice = lineNetPrice(sales, line);
      const issueBase = { productId: product.id, sku: product.sku, name: product.name, sentPrice: unitPrice, companyPrice: listPrice, minPrice: range.min, maxPrice: range.max };
      if (!opts.authorizedBy) {
        if (line.listPriceSeen != null && Math.abs(Math.round(line.listPriceSeen * 100) / 100 - listPrice) >= 0.01) {
          issues.push({ ...issueBase, code: "PRICE_CHANGED", message: `Preço divergente: na empresa está ${listPrice.toFixed(2).replace(".", ",")}, no pedido ${unitPrice.toFixed(2).replace(".", ",")}.` });
        } else if (unitPrice < range.min) {
          issues.push({ ...issueBase, code: "PRICE_BELOW_MIN", message: `Desconto acima do máximo. Preço mínimo ${range.min.toFixed(2).replace(".", ",")}.` });
        } else if (unitPrice > range.max) {
          issues.push({ ...issueBase, code: "PRICE_ABOVE_MAX", message: `Acréscimo acima do máximo. Preço máximo ${range.max.toFixed(2).replace(".", ",")}.` });
        }
      }
      const discountPercent = lineDiscountPercent(sales, line);
      const weight = product.isVariableWeight ? product.avgWeight ?? 1 : packSizeOf(product);
      return [
        {
          ...buildOrderItem(product, line.quantity),
          unitPrice,
          estimatedSubtotal: Math.round(unitPrice * weight * line.quantity * 100) / 100,
          listPrice,
          discountPercent: discountPercent || undefined,
        },
      ];
    });
    if (issues.some((i) => !COMMERCIAL_ISSUES.has(i.code))) {
      throw Object.assign(new Error(issues.length === 1 ? issues[0].code : "ORDER_ITEMS_REJECTED"), { details: { issues } });
    }
    const subtotal = items.reduce((sum, i) => sum + i.estimatedSubtotal, 0);
    const settings = getSettings();
    if (settings.minOrderValue && subtotal < settings.minOrderValue) throw new Error("BELOW_MIN_ORDER_VALUE");
    const totals = calculateOrderTotals(items, calculateShipping(customer, settings));
    if (issues.length) {
      const id = `auth-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const { draftId: _d, ...stored } = input;
      authorizationInputsSave(id, stored);
      const auth = saveAuthorization({
        kind: "authorization",
        id,
        status: "pending",
        customerId: customer.id,
        customerName: customerDisplayName(customer),
        sellerAdminId: admin.id,
        sellerName: admin.name,
        total: totals.total,
        issues,
        createdAt: new Date().toISOString(),
        paymentMethod: input.paymentMethod,
        installments: input.installments,
        orderNote: input.note,
        items: input.items.map((l) => {
          const p = findProductById(l.productId);
          return { productId: l.productId, sku: p?.sku, name: p?.name ?? "Produto", quantity: l.quantity, unitPrice: l.unitPrice, discountPercent: l.discountPercent };
        }),
      });
      if (input.draftId) deleteDraftStore(admin.id, input.draftId);
      return auth;
    }
    const now = new Date().toISOString();
    const salesState = initialOrderState({ origin: "painel", paymentMethod: input.paymentMethod, financialHold: finance.blocked, stockShort: stockShort(items) });
    const order = saveOrder({
      id: `order-${Date.now()}`,
      orderNumber: nextOrderNumber(),
      customerId: customer.id,
      items,
      shippingAddress: address,
      regionId: customer.regionId,
      paymentMethod: input.paymentMethod,
      installments: input.paymentMethod === "credit" ? input.installments : undefined,
      ...totals,
      ...salesState,
      statusHistory: [{ status: salesState.status, changedAt: now }],
      createdAt: now,
      origin: "painel",
      sellerName: admin.name,
      note: input.note,
      financialHold: finance.blocked || undefined,
      financialStatus: finance.blocked ? "pending" : undefined,
      commercialAuthorizedBy: opts.authorizedBy,
      ...mockSalesChain(customer.salesRepId),
    });
    if (input.draftId) deleteDraftStore(admin.id, input.draftId);
    return order;
}


const COMMERCIAL_ISSUES = new Set(["PRICE_CHANGED", "PRICE_BELOW_MIN", "PRICE_ABOVE_MAX"]);
const AUTH_KEY = "ecommerce.mock.orderAuthorizations";
const AUTH_INPUT_KEY = "ecommerce.mock.orderAuthorizationInputs";
const memAuth: { list: OrderAuthorization[]; inputs: Record<string, CreateAdminOrderInput> } = { list: [], inputs: {} };
function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
function listAuthorizations(): OrderAuthorization[] {
  return typeof window === "undefined" ? memAuth.list : readJson<OrderAuthorization[]>(AUTH_KEY, []);
}
function saveAuthorization(a: OrderAuthorization): OrderAuthorization {
  const list = [a, ...listAuthorizations().filter((x) => x.id !== a.id)].sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  if (typeof window === "undefined") memAuth.list = list;
  else localStorage.setItem(AUTH_KEY, JSON.stringify(list));
  return a;
}
function authorizationInputs(): Record<string, CreateAdminOrderInput> {
  return typeof window === "undefined" ? memAuth.inputs : readJson<Record<string, CreateAdminOrderInput>>(AUTH_INPUT_KEY, {});
}
function authorizationInputsSave(id: string, input: CreateAdminOrderInput) {
  const all = { ...authorizationInputs(), [id]: input };
  if (typeof window === "undefined") memAuth.inputs = all;
  else localStorage.setItem(AUTH_INPUT_KEY, JSON.stringify(all));
}

// Área de vendas (mock): mesma regra do servidor.
const SALES_TEAM_KEY = "ecommerce.mock.salesTeam";
let memSalesTeam: SalesPerson[] = [];
function listSalesTeam(): SalesPerson[] {
  return typeof window === "undefined" ? memSalesTeam : readJson<SalesPerson[]>(SALES_TEAM_KEY, []);
}
function saveSalesTeam(list: SalesPerson[]) {
  if (typeof window === "undefined") memSalesTeam = list;
  else localStorage.setItem(SALES_TEAM_KEY, JSON.stringify(list));
}
// Trava por aparelho (mock).
interface MockDevice {
  id: string;
  key: string;
  adminId: string;
  label?: string;
  activatedAt: string;
  lastSeenAt?: string;
  revokedAt?: string;
  revokedReason?: string;
}
interface MockLink {
  token: string;
  code: string;
  adminId: string;
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
  revokedAt?: string;
}
const DEVICES_KEY = "ecommerce.mock.sellerDevices";
const PRESENCE_KEY = "ecommerce.mock.sellerPresence";
function mockActiveLink(input: { token?: string; code?: string }): MockLink {
  const code = String(input.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const link = mockLinks().find((l) => (input.token ? l.token === input.token : l.code.replace("-", "") === code));
  if (!link) throw new Error("INVALID_ACTIVATION");
  if (link.usedAt || link.revokedAt || link.expiresAt < new Date().toISOString()) throw new Error("ACTIVATION_EXPIRED");
  return link;
}
function mockIdentity(link: MockLink): SellerIdentity {
  const p = listSalesTeam().find((x) => x.adminId === link.adminId);
  return { sellerCode: p ? p.erpCode || String(p.code).padStart(3, "0") : "", sellerName: p?.name ?? "" };
}
const LINKS_KEY = "ecommerce.mock.sellerLinks";
function mockDevices(): MockDevice[] {
  return typeof window === "undefined" ? [] : readJson<MockDevice[]>(DEVICES_KEY, []);
}
function mockLinks(): MockLink[] {
  return typeof window === "undefined" ? [] : readJson<MockLink[]>(LINKS_KEY, []);
}
function saveMock(key: string, list: unknown) {
  if (typeof window !== "undefined") localStorage.setItem(key, JSON.stringify(list));
}
// Unidades de venda por produto (mock). Produto sem lista salva usa as unidades equivalentes ao cadastro.
const SALE_UNITS_KEY = "ecommerce.mock.saleUnits";
let memSaleUnits: ProductSaleUnit[] = [];
function listSaleUnits(): ProductSaleUnit[] {
  return typeof window === "undefined" ? memSaleUnits : readJson<ProductSaleUnit[]>(SALE_UNITS_KEY, []);
}
function saveSaleUnitsStore(list: ProductSaleUnit[]) {
  if (typeof window === "undefined") memSaleUnits = list;
  else localStorage.setItem(SALE_UNITS_KEY, JSON.stringify(list));
}
function defaultSaleUnits(p: Product): ProductSaleUnit[] {
  const blank = { storeMode: "factor" as const, storeDiscountPercent: 0, sellerMode: "factor" as const, sellerDiscountPercent: 0, minQty: 1, step: 1, variableWeight: false, active: true, isDefault: false };
  const mk = (i: number, over: Partial<ProductSaleUnit>): ProductSaleUnit => ({ ...blank, id: `su-${p.id}-${i}`, productId: p.id, unit: "UN", factor: 1, sort: i, ...over });
  if (p.isVariableWeight) return [mk(0, { unit: "PC", factor: p.avgWeight && p.avgWeight > 0 ? p.avgWeight : 1, variableWeight: true, isDefault: true })];
  if (p.unitType === "cx") return [mk(0, { unit: "CX", isDefault: true })];
  const loose = { unit: p.unitType.toUpperCase(), step: p.unitType === "kg" ? 0.001 : 1 };
  const box = Number(p.boxQuantity ?? 0);
  if (box > 1) {
    const sigla = (p.masterUnit ?? "").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 4) || "CX";
    return [mk(0, { unit: sigla, factor: box, isDefault: true }), mk(1, { ...loose, active: false })];
  }
  return [mk(0, { ...loose, isDefault: true })];
}
// Metas do mês por vendedor (mock): uma linha por pessoa e mês; 0 = sem meta.
const SALES_GOALS_KEY = "ecommerce.mock.salesGoals";
let memSalesGoals: SalesGoal[] = [];
function listSalesGoals(): SalesGoal[] {
  return typeof window === "undefined" ? memSalesGoals : readJson<SalesGoal[]>(SALES_GOALS_KEY, []);
}
function saveSalesGoalsStore(list: SalesGoal[]) {
  if (typeof window === "undefined") memSalesGoals = list;
  else localStorage.setItem(SALES_GOALS_KEY, JSON.stringify(list));
}
function validateMockSalesPerson(role: SalesRole, input: Partial<SalesPersonInput>, all: SalesPerson[], selfId?: string) {
  if (!input.name?.trim()) throw new Error("NAME_REQUIRED");
  const parentRole = role === "vendedor" ? "supervisor" : role === "supervisor" ? "gerente" : null;
  if (parentRole && !all.some((p) => p.id === input.parentId && p.role === parentRole)) throw new Error("PARENT_REQUIRED");
  if (input.adminId && all.some((p) => p.adminId === input.adminId && p.id !== selfId)) throw new Error("LOGIN_IN_USE");
  const erp = input.erpCode?.trim();
  if (erp && all.some((p) => p.erpCode === erp && p.id !== selfId)) throw new Error("ERP_CODE_IN_USE");
}
/** Carteira pela Área de vendas: logins + vendedores abaixo de quem está logado (null = todos). */
function mockPortfolio(admin: { id: string; role: string; isManager?: boolean }): { admins: string[]; reps: string[] } | null {
  if (admin.role === "platformAdmin") return null;
  const all = listSalesTeam();
  const me = all.find((p) => p.adminId === admin.id);
  if (!me) return admin.isManager ? null : { admins: [admin.id], reps: [] };
  const below: SalesPerson[] = [me];
  let level = [me.id];
  for (let i = 0; i < 2; i++) {
    const next = all.filter((p) => p.parentId && level.includes(p.parentId));
    below.push(...next);
    level = next.map((p) => p.id);
  }
  return {
    admins: [admin.id, ...below.map((p) => p.adminId).filter((x): x is string => !!x)],
    reps: below.filter((p) => p.role === "vendedor").map((p) => p.id),
  };
}

// Pedido com item acima do estoque (unidade do produto: caixa × quant. master).
function stockShort(items: OrderItem[]): boolean {
  return items.some((i) => {
    const p = findProductById(i.productId);
    if (!p) return false;
    const qty = i.quantity * (p.isVariableWeight ? 1 : packSizeOf(p));
    return qty > p.stock;
  });
}
function withHistory(order: Order, next: { status: OrderStatus; blockReasons: OrderBlockReason[] }) {
  return {
    ...next,
    statusHistory: next.status !== order.status ? [...order.statusHistory, { status: next.status, changedAt: new Date().toISOString() }] : order.statusHistory,
  };
}

function mockSalesChain(repId?: string) {
  if (!repId) return {};
  const team = listSalesTeam();
  const rep = team.find((p) => p.id === repId);
  const sup = rep?.parentId ? team.find((p) => p.id === rep.parentId) : undefined;
  return { salesRepId: rep?.id, salesSupervisorId: sup?.id, salesManagerId: sup?.parentId };
}
