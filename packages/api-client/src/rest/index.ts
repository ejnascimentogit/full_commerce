import type { FieldTeamMember, SellerAccess, SellerActivationLink, SellerDeviceState, SellerIdentity } from "@ecommerce/types";
import { getDeviceKey, setDeviceKey } from "../device-key";
import type { ProductSaleUnit, ProductSaleUnitInput } from "@ecommerce/types";
import type {
  AccessAuditEntry,
  AccessProfile,
  CreateAdminOrderInput,
  CustomerFinance,
  SalesSnapshot,
  Receivable,
  ReceivableInput,
  OrderDraft,
  OrderAuthorization,
  SalesPerson,
  SalesPersonInput,
  SalesGoal,
  SalesMe,
  SalesRole,
  FinancialHoldOrder,
  OrderDraftData,
  SalesOrder,
  SalesPricingSettings,
  SalesProduct,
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
  CompanyProfile,
  Customer,
  DeliveryRegion,
  EcommerceType,
  Order,
  OrderStatus,
  PermissionKey,
  Product,
  Promotion,
  Quote,
  StaffSector,
  StoreSettings,
  Vendor,
} from "@ecommerce/types";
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

const CUSTOMER_TOKEN_KEY = "ecommerce.rest.customerToken";
const ADMIN_TOKEN_KEY = "ecommerce.rest.adminToken";
// Só existe quando o login foi feito pelo app do vendedor (keepSignedIn): com ele o acesso vencido (1 hora) é renovado
// sozinho, sem pedir senha de novo — é o que permite mandar a fila de pedidos depois de horas sem sinal.
const ADMIN_REFRESH_KEY = "ecommerce.rest.adminRefresh";

// Implementa a mesma interface ApiClient do mock/, chamando o backend real
// (Supabase Edge Function) documentado em references/api-contract.md.
// Autenticação por token: login/registro retornam {token, ...}; guardamos esse
// token em localStorage e mandamos "Authorization: Bearer <token>" nas chamadas
// autenticadas — não usamos cookies porque loja/admin/função ficam em domínios
// diferentes (cross-site cookies exigiriam SameSite=None e trariam mais atrito).
function createRestApiClient(baseUrl: string): ApiClient {
  function getToken(key: string): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(key);
  }
  function setToken(key: string, token: string): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(key, token);
  }
  function clearToken(key: string): void {
    if (typeof window === "undefined") return;
    localStorage.removeItem(key);
  }

  // Uma renovação por vez, mesmo com várias chamadas recebendo 401 juntas.
  let refreshing: Promise<boolean> | null = null;
  function refreshAdminToken(): Promise<boolean> {
    const refreshToken = getToken(ADMIN_REFRESH_KEY);
    if (!refreshToken) return Promise.resolve(false);
    refreshing ??= fetch(`${baseUrl}/api/admin/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    })
      .then(async (res) => {
        if (!res.ok) {
          // Renovação recusada (senha trocada, sessão revogada): só aí o vendedor precisa entrar de novo.
          if (res.status === 401) clearToken(ADMIN_REFRESH_KEY);
          return false;
        }
        const body = (await res.json()) as { token: string; refreshToken: string };
        setToken(ADMIN_TOKEN_KEY, body.token);
        setToken(ADMIN_REFRESH_KEY, body.refreshToken);
        return true;
      })
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  function clientChannel(): "app" | "adm" {
    return typeof window !== "undefined" && window.location.pathname.startsWith("/vendedor") ? "app" : "adm";
  }

  async function request<T>(path: string, init?: RequestInit & { tokenKey?: string }, retried = false): Promise<T> {
    const { tokenKey, ...rest } = init ?? {};
    const token = tokenKey ? getToken(tokenKey) : null;
    const res = await fetch(`${baseUrl}${path}`, {
      ...rest,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        // Canal (painel ou app do vendedor): o servidor só deixa entrar quem tem acesso.adm / acesso.app.
        ...(path.startsWith("/api/admin") ? { "X-Client-Channel": clientChannel() } : {}),
        // Trava por aparelho: o app manda a chave do celular ativado (o painel não manda).
        ...((path.startsWith("/api/admin") && clientChannel() === "app") || path.startsWith("/api/seller-app") ? (getDeviceKey() ? { "X-Device-Key": getDeviceKey()! } : {}) : {}),
        ...rest.headers,
      },
    });
    if (res.status === 401) {
      if (tokenKey === ADMIN_TOKEN_KEY && !retried && (await refreshAdminToken())) return request<T>(path, init, true);
      return null as T;
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      // Aparelho não ativado/desligado: o app mostra a tela de ativação.
      if (typeof window !== "undefined" && String(body?.error?.code ?? "").startsWith("DEVICE_")) {
        window.dispatchEvent(new CustomEvent("vendedor:device", { detail: body.error.code }));
      }
      // details: dados estruturados do erro (ex.: divergências item a item do pedido recusado — status de retorno).
      throw Object.assign(new Error(body?.error?.code ?? `API error ${res.status} on ${path}`), { details: body?.error?.details });
    }
    if (res.status === 204) return undefined as T;
    return res.json() as Promise<T>;
  }

  async function upload<T>(path: string, file: File, tokenKey: string): Promise<T> {
    const form = new FormData();
    form.append("file", file);
    const token = getToken(tokenKey);
    const res = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      body: form,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error?.code ?? `API error ${res.status} on ${path}`);
    }
    return res.json() as Promise<T>;
  }

  return {
    getRegions: (params) => request<DeliveryRegion[]>(`/api/regions${params?.includeInactive ? "?includeInactive=true" : ""}`),
    getCategories: () => request<Category[]>("/api/categories"),
    getVendors: (params) => {
      const qs = new URLSearchParams();
      if (params?.featured) qs.set("featured", "true");
      if (params?.includeInactive) qs.set("includeInactive", "true");
      const query = qs.toString();
      return request<Vendor[]>(`/api/vendors${query ? `?${query}` : ""}`);
    },
    getProducts: (params: ProductQuery = {}) => {
      const qs = new URLSearchParams();
      if (params.categoryId) qs.set("categoryId", params.categoryId);
      if (params.vendorId) qs.set("vendorId", params.vendorId);
      if (params.q) qs.set("q", params.q);
      if (params.page) qs.set("page", String(params.page));
      if (params.pageSize) qs.set("pageSize", String(params.pageSize));
      const query = qs.toString();
      return request<Paginated<Product>>(`/api/products${query ? `?${query}` : ""}`);
    },
    getProduct: (id: string) => request<Product>(`/api/products/${id}`),
    getFeaturedPromotions: () => request<Promotion[]>("/api/promotions/active?featured=true"),
    getBestSellingProducts: (limit = 12) => request<Product[]>(`/api/products/best-sellers?limit=${limit}`),
    getStoreSettings: () => request<StoreSettings>("/api/settings"),
    getPromotionByCoupon: (code: string) => request<Promotion | null>(`/api/promotions/coupon/${encodeURIComponent(code)}`),

    register: async (input: RegisterInput) => {
      const { token, customer } = await request<{ token: string; customer: Customer }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify(input),
      });
      setToken(CUSTOMER_TOKEN_KEY, token);
      return customer;
    },
    login: async (email: string, password: string) => {
      const result = await request<{ token: string; customer: Customer } | null>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      if (!result) throw new Error("INVALID_CREDENTIALS");
      setToken(CUSTOMER_TOKEN_KEY, result.token);
      return result.customer;
    },
    checkFirstAccess: async (email: string) => {
      const { pending } = await request<{ pending: boolean }>("/api/auth/first-access/check", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      return pending;
    },
    completeFirstAccess: async (input: { email: string; document: string; password: string }) => {
      const { token, customer } = await request<{ token: string; customer: Customer }>("/api/auth/first-access", {
        method: "POST",
        body: JSON.stringify(input),
      });
      setToken(CUSTOMER_TOKEN_KEY, token);
      return customer;
    },
    resetPassword: (email: string) =>
      request<void>("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }),
    logout: async () => {
      await request<void>("/api/auth/logout", { method: "POST", tokenKey: CUSTOMER_TOKEN_KEY });
      clearToken(CUSTOMER_TOKEN_KEY);
    },
    getCurrentCustomer: () => request<Customer | null>("/api/customers/me", { tokenKey: CUSTOMER_TOKEN_KEY }),
    createOrder: (input: CreateOrderInput) =>
      request<Order>("/api/orders", { method: "POST", body: JSON.stringify(input), tokenKey: CUSTOMER_TOKEN_KEY }),
    getOrder: (id: string) => request<Order>(`/api/orders/${id}`, { tokenKey: CUSTOMER_TOKEN_KEY }),
    getCustomerOrders: () => request<Order[]>("/api/orders", { tokenKey: CUSTOMER_TOKEN_KEY }),
    advanceOrderStatus: (id: string, status: OrderStatus) =>
      request<Order>(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }), tokenKey: ADMIN_TOKEN_KEY }),
    updateOrderItems: (id: string, adjustments: { productId: string; finalQuantity: number }[]) =>
      request<Order>(`/api/admin/orders/${id}/items`, { method: "PATCH", body: JSON.stringify({ items: adjustments }), tokenKey: ADMIN_TOKEN_KEY }),

    createQuote: (input: CreateQuoteInput) =>
      request<Quote>("/api/quotes", { method: "POST", body: JSON.stringify(input), tokenKey: CUSTOMER_TOKEN_KEY }),
    getQuotes: () => request<Quote[]>("/api/quotes", { tokenKey: CUSTOMER_TOKEN_KEY }),
    confirmQuoteAddress: (id: string, input) =>
      request<Quote>(`/api/quotes/${id}/address`, { method: "POST", body: JSON.stringify(input), tokenKey: CUSTOMER_TOKEN_KEY }),
    convertQuoteToOrder: (id: string, input) =>
      request<Order>(`/api/quotes/${id}/convert`, { method: "POST", body: JSON.stringify(input), tokenKey: CUSTOMER_TOKEN_KEY }),

    getCarts: () => request<Cart[]>("/api/carts", { tokenKey: CUSTOMER_TOKEN_KEY }),
    syncCarts: (carts: CartSyncInput[]) =>
      request<Cart[]>("/api/carts", { method: "PUT", body: JSON.stringify({ carts }), tokenKey: CUSTOMER_TOKEN_KEY }),

    registerAdmin: async (input: { name: string; email: string; password: string }) => {
      const { token, adminUser } = await request<{ token: string; adminUser: AdminUser }>("/api/admin/auth/register", {
        method: "POST",
        body: JSON.stringify(input),
      });
      setToken(ADMIN_TOKEN_KEY, token);
      return adminUser;
    },
    adminLogin: async (email: string, password: string, options?: { keepSignedIn?: boolean }) => {
      const result = await request<{ token: string; refreshToken?: string; adminUser: AdminUser } | null>("/api/admin/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      if (!result) throw new Error("INVALID_CREDENTIALS");
      setToken(ADMIN_TOKEN_KEY, result.token);
      if (options?.keepSignedIn && result.refreshToken) setToken(ADMIN_REFRESH_KEY, result.refreshToken);
      else clearToken(ADMIN_REFRESH_KEY);
      return result.adminUser;
    },
    resetAdminPassword: (email: string) =>
      request<void>("/api/admin/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }),
    adminLogout: async () => {
      await request<void>("/api/admin/auth/logout", { method: "POST", tokenKey: ADMIN_TOKEN_KEY });
      clearToken(ADMIN_TOKEN_KEY);
      clearToken(ADMIN_REFRESH_KEY);
    },
    getCurrentAdminUser: () => request<AdminUser | null>("/api/admin/auth/me", { tokenKey: ADMIN_TOKEN_KEY }),
    createProduct: (input: CreateProductInput) =>
      request<Product>("/api/products", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    getAdminProducts: () => request<Product[]>("/api/admin/products", { tokenKey: ADMIN_TOKEN_KEY }),
    getAdminProduct: (id) => request<Product>(`/api/admin/products/${id}`, { tokenKey: ADMIN_TOKEN_KEY }),
    getProductSaleUnits: (id) => request<ProductSaleUnit[]>(`/api/admin/products/${id}/sale-units`, { tokenKey: ADMIN_TOKEN_KEY }),
    saveProductSaleUnits: (id, units) =>
      request<ProductSaleUnit[]>(`/api/admin/products/${id}/sale-units`, { method: "PUT", body: JSON.stringify({ units }), tokenKey: ADMIN_TOKEN_KEY }),
    updateProduct: (id: string, patch: UpdateProductInput) =>
      request<Product>(`/api/products/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    uploadProductPhoto: async (productId: string | null, file: File) => {
      if (!productId) throw new Error("Salve o produto antes de enviar fotos.");
      const data = await upload<{ url: string }>(`/api/products/${productId}/photos`, file, ADMIN_TOKEN_KEY);
      return data.url;
    },
    getAdminOrders: (params) => {
      const qs = new URLSearchParams();
      if (params?.status) qs.set("status", params.status);
      if (params?.vendorId) qs.set("vendorId", params.vendorId);
      const query = qs.toString();
      return request<Order[]>(`/api/admin/orders${query ? `?${query}` : ""}`, { tokenKey: ADMIN_TOKEN_KEY });
    },
    getAdminOrder: (id) => {
      return request<Order>(`/api/admin/orders/${id}`, { tokenKey: ADMIN_TOKEN_KEY });
    },
    getAdminQuotes: () => request<Quote[]>("/api/admin/quotes", { tokenKey: ADMIN_TOKEN_KEY }),
    respondAdminQuote: (id, patch) =>
      request<Quote>(`/api/admin/quotes/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    convertAdminQuoteToOrder: (id, input) =>
      request<Order>(`/api/admin/quotes/${id}/convert`, { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    getSalesCustomers: () => request<Customer[]>("/api/admin/sales/customers", { tokenKey: ADMIN_TOKEN_KEY }),
    getSalesOrders: () => request<SalesOrder[]>("/api/admin/sales/orders", { tokenKey: ADMIN_TOKEN_KEY }),
    getSalesSync: () => request<SalesSnapshot>("/api/admin/sales/sync", { tokenKey: ADMIN_TOKEN_KEY }),
    getSalesCustomerFinance: (customerId: string) =>
      request<CustomerFinance>(`/api/admin/sales/customers/${customerId}/finance`, { tokenKey: ADMIN_TOKEN_KEY }),
    getReceivables: (query?: { customerId?: string; status?: string }) => {
      const params = new URLSearchParams();
      if (query?.customerId) params.set("customerId", query.customerId);
      params.set("status", query?.status ?? "open");
      return request<Receivable[]>(`/api/admin/receivables?${params}`, { tokenKey: ADMIN_TOKEN_KEY });
    },
    createReceivable: (input: ReceivableInput) =>
      request<Receivable>("/api/admin/receivables", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateReceivable: (id: string, patch: Partial<Omit<ReceivableInput, "customerId">>) =>
      request<Receivable>(`/api/admin/receivables/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    payReceivable: (id: string, input: { paidAmount: number; paidAt: string; paymentMethod?: string }) =>
      request<Receivable>(`/api/admin/receivables/${id}/pay`, { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    unpayReceivable: (id: string) =>
      request<Receivable>(`/api/admin/receivables/${id}/unpay`, { method: "POST", tokenKey: ADMIN_TOKEN_KEY }),
    deleteReceivable: async (id: string) => {
      await request<{ ok: boolean }>(`/api/admin/receivables/${id}`, { method: "DELETE", tokenKey: ADMIN_TOKEN_KEY });
    },
    releaseOrder: (id: string, note?: string) =>
      request<Order>(`/api/admin/orders/${id}/release`, { method: "POST", body: JSON.stringify({ note }), tokenKey: ADMIN_TOKEN_KEY }),
    confirmOrderPayment: (id: string) => request<Order>(`/api/admin/orders/${id}/payment-confirm`, { method: "POST", tokenKey: ADMIN_TOKEN_KEY }),
    releaseOrderBlock: (id: string, reason: "estoque" | "cadastro") =>
      request<Order>(`/api/admin/orders/${id}/release-block`, { method: "POST", body: JSON.stringify({ reason }), tokenKey: ADMIN_TOKEN_KEY }),
    rejectFinancialOrder: (id: string, note: string) =>
      request<Order>(`/api/admin/orders/${id}/financial-reject`, { method: "POST", body: JSON.stringify({ note }), tokenKey: ADMIN_TOKEN_KEY }),
    getFinancialHolds: (status = "pending") =>
      request<FinancialHoldOrder[]>(`/api/admin/financial-holds?status=${status}`, { tokenKey: ADMIN_TOKEN_KEY }),
    getOrderAuthorizations: (status = "pending") =>
      request<OrderAuthorization[]>(`/api/admin/order-authorizations?status=${status}`, { tokenKey: ADMIN_TOKEN_KEY }),
    approveOrderAuthorization: (id: string, note?: string) =>
      request<{ authorization: OrderAuthorization; order: Order }>(`/api/admin/order-authorizations/${id}/approve`, {
        method: "POST",
        body: JSON.stringify({ note }),
        tokenKey: ADMIN_TOKEN_KEY,
      }),
    rejectOrderAuthorization: (id: string, note: string) =>
      request<{ authorization: OrderAuthorization }>(`/api/admin/order-authorizations/${id}/reject`, {
        method: "POST",
        body: JSON.stringify({ note }),
        tokenKey: ADMIN_TOKEN_KEY,
      }),
    getSalesTeam: () => request<SalesPerson[]>("/api/admin/sales-team", { tokenKey: ADMIN_TOKEN_KEY }),
    createSalesPerson: (role: SalesRole, input: SalesPersonInput) =>
      request<SalesPerson>("/api/admin/sales-team", { method: "POST", body: JSON.stringify({ ...input, role }), tokenKey: ADMIN_TOKEN_KEY }),
    updateSalesPerson: (id: string, patch: Partial<SalesPersonInput>) =>
      request<SalesPerson>(`/api/admin/sales-team/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    getSalesGoals: (month: string) => request<SalesGoal[]>(`/api/admin/sales-goals?month=${encodeURIComponent(month)}`, { tokenKey: ADMIN_TOKEN_KEY }),
    saveSalesGoals: (month: string, goals: Array<Omit<SalesGoal, "month">>) =>
      request<SalesGoal[]>("/api/admin/sales-goals", { method: "PUT", body: JSON.stringify({ month, goals }), tokenKey: ADMIN_TOKEN_KEY }),
    getSalesGoal: () => request<SalesGoal | null>("/api/admin/sales/goal", { tokenKey: ADMIN_TOKEN_KEY }),
    getSalesMe: () => request<SalesMe | null>("/api/admin/sales/me", { tokenKey: ADMIN_TOKEN_KEY }),
    getSellerDeviceState: () => request<SellerDeviceState>("/api/admin/sales/device", { tokenKey: ADMIN_TOKEN_KEY }),
    previewSellerActivation: (input) => request<SellerIdentity>("/api/seller-app/activation/preview", { method: "POST", body: JSON.stringify(input) }),
    activateSellerDevice: async (input) => {
      const r = await request<{ deviceKey: string; token: string; refreshToken: string; adminUser: AdminUser; identity: SellerIdentity }>("/api/seller-app/activate", {
        method: "POST",
        body: JSON.stringify(input),
      });
      if (!r) throw new Error("INVALID_ACTIVATION");
      setDeviceKey(r.deviceKey);
      setToken(ADMIN_TOKEN_KEY, r.token);
      setToken(ADMIN_REFRESH_KEY, r.refreshToken);
      return { adminUser: r.adminUser, identity: r.identity };
    },
    sellerDeviceLogin: async () => {
      const r = await request<{ token: string; refreshToken: string; adminUser: AdminUser } | null>("/api/seller-app/device-login", { method: "POST" });
      if (!r) throw new Error("DEVICE_NOT_ACTIVATED");
      setToken(ADMIN_TOKEN_KEY, r.token);
      setToken(ADMIN_REFRESH_KEY, r.refreshToken);
      return r.adminUser;
    },
    sendSellerHeartbeat: async (input) => {
      await request<null>("/api/admin/sales/heartbeat", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY });
    },
    getFieldTeam: () => request<FieldTeamMember[]>("/api/admin/sales/field-team", { tokenKey: ADMIN_TOKEN_KEY }),
    getSellerAccess: (id) => request<SellerAccess>(`/api/admin/sales-team/${id}/access`, { tokenKey: ADMIN_TOKEN_KEY }),
    createSellerActivationLink: (id) =>
      request<SellerActivationLink>(`/api/admin/sales-team/${id}/activation-link`, { method: "POST", tokenKey: ADMIN_TOKEN_KEY }),
    revokeSellerDevice: async (id) => {
      await request<null>(`/api/admin/sales-team/${id}/device/revoke`, { method: "POST", tokenKey: ADMIN_TOKEN_KEY });
    },
    getSalesAuthorizations: () => request<OrderAuthorization[]>("/api/admin/sales/authorizations", { tokenKey: ADMIN_TOKEN_KEY }),
    getSalesCustomerOrders: (customerId: string) =>
      request<Order[]>(`/api/admin/sales/customers/${customerId}/orders`, { tokenKey: ADMIN_TOKEN_KEY }),
    getSalesProducts: () => request<SalesProduct[]>("/api/admin/sales/products", { tokenKey: ADMIN_TOKEN_KEY }),
    getSalesPricing: () => request<SalesPricingSettings>("/api/admin/sales/pricing", { tokenKey: ADMIN_TOKEN_KEY }),
    updateSalesPricing: (patch: Partial<SalesPricingSettings>) =>
      request<SalesPricingSettings>("/api/admin/sales/pricing", { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    // 202 { authorization }: caiu no bloqueio comercial (preço) e aguarda o supervisor; senão, o pedido gravado.
    createAdminOrder: async (input: CreateAdminOrderInput) => {
      const body = await request<Order | { authorization: OrderAuthorization }>("/api/admin/orders", {
        method: "POST",
        body: JSON.stringify(input),
        tokenKey: ADMIN_TOKEN_KEY,
      });
      return body && "authorization" in body ? body.authorization : (body as Order);
    },
    getOrderDrafts: () => request<OrderDraft[]>("/api/admin/order-drafts", { tokenKey: ADMIN_TOKEN_KEY }),
    saveOrderDraft: (id: string, input: { customerId: string; data: OrderDraftData }) =>
      request<OrderDraft>(`/api/admin/order-drafts/${id}`, { method: "PUT", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    deleteOrderDraft: async (id: string) => {
      await request<{ ok: boolean }>(`/api/admin/order-drafts/${id}`, { method: "DELETE", tokenKey: ADMIN_TOKEN_KEY });
    },
    getAdminCarts: () => request<Cart[]>("/api/admin/carts", { tokenKey: ADMIN_TOKEN_KEY }),
    getAdminCustomers: () => request<Customer[]>("/api/admin/customers", { tokenKey: ADMIN_TOKEN_KEY }),
    createAdminCustomer: (input: AdminCreateCustomerInput) =>
      request<Customer>("/api/admin/customers", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateCustomer: (id, patch) =>
      request<Customer>(`/api/admin/customers/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    createCustomerAddress: (customerId: string, input: Omit<Address, "id">) =>
      request<Address>(`/api/admin/customers/${customerId}/addresses`, { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateCustomerAddress: (addressId: string, patch: Partial<Omit<Address, "id">>) =>
      request<Address>(`/api/admin/addresses/${addressId}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    createVendor: (input: Omit<Vendor, "id">) =>
      request<Vendor>("/api/vendors", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateVendor: (id: string, patch: Partial<Omit<Vendor, "id">>) =>
      request<Vendor>(`/api/vendors/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    createRegion: (input: Omit<DeliveryRegion, "id">) =>
      request<DeliveryRegion>("/api/regions", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateRegion: (id: string, patch: Partial<Omit<DeliveryRegion, "id">>) =>
      request<DeliveryRegion>(`/api/regions/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    deleteRegion: (id: string) => request<void>(`/api/regions/${id}`, { method: "DELETE", tokenKey: ADMIN_TOKEN_KEY }),
    updateStoreSettings: (patch: Partial<StoreSettings>) =>
      request<StoreSettings>("/api/settings", { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    getCompanies: () => request<Company[]>("/api/admin/companies", { tokenKey: ADMIN_TOKEN_KEY }),
    createCompany: (input: { name: string; slug: string; ecommerceType?: EcommerceType; profile?: CompanyProfile }) =>
      request<Company>("/api/admin/companies", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateCompany: (id: string, patch: { name?: string; domain?: string; adminDomain?: string; active?: boolean; profile?: CompanyProfile }) =>
      request<Company>(`/api/admin/companies/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
      deleteCompany: (id: string) =>
        request<void>(`/api/admin/companies/${id}`, { method: "DELETE", tokenKey: ADMIN_TOKEN_KEY }),
    getTeamMembers: () => request<AdminUser[]>("/api/admin/team-members", { tokenKey: ADMIN_TOKEN_KEY }),
    createTeamMember: (input: CreateTeamMemberInput) =>
      request<AdminUser>("/api/admin/team-members", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateTeamMember: (id: string, patch: UpdateTeamMemberInput) =>
      request<AdminUser>(`/api/admin/team-members/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    getStaffSectors: () => request<StaffSector[]>("/api/admin/staff-sectors", { tokenKey: ADMIN_TOKEN_KEY }),
    createStaffSector: (name: string) =>
      request<StaffSector>("/api/admin/staff-sectors", { method: "POST", body: JSON.stringify({ name }), tokenKey: ADMIN_TOKEN_KEY }),
    updateStaffSector: (id, patch) =>
      request<StaffSector>(`/api/admin/staff-sectors/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    deleteStaffSector: (id: string) =>
      request<void>(`/api/admin/staff-sectors/${id}`, { method: "DELETE", tokenKey: ADMIN_TOKEN_KEY }),
    getAccessProfiles: () => request<AccessProfile[]>("/api/admin/access-profiles", { tokenKey: ADMIN_TOKEN_KEY }),
    createAccessProfile: (input: { name: string; description?: string; permissions?: PermissionKey[]; copyFromId?: string }) =>
      request<AccessProfile>("/api/admin/access-profiles", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateAccessProfile: (id: string, patch: { name?: string; description?: string; permissions?: PermissionKey[] }) =>
      request<AccessProfile>(`/api/admin/access-profiles/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    deleteAccessProfile: (id: string) =>
      request<void>(`/api/admin/access-profiles/${id}`, { method: "DELETE", tokenKey: ADMIN_TOKEN_KEY }),
    getAccessAudit: () => request<AccessAuditEntry[]>("/api/admin/access-audit", { tokenKey: ADMIN_TOKEN_KEY }),

    getActivityClients: () => request<ActivityClient[]>("/api/admin/activity-clients", { tokenKey: ADMIN_TOKEN_KEY }),
    createActivityClient: (input) =>
      request<ActivityClient>("/api/admin/activity-clients", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateActivityClient: (id, patch) =>
      request<ActivityClient>(`/api/admin/activity-clients/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),

    getActivityOutcomes: () => request<ActivityOutcome[]>("/api/admin/activity-outcomes", { tokenKey: ADMIN_TOKEN_KEY }),
    createActivityOutcome: (name: string) =>
      request<ActivityOutcome>("/api/admin/activity-outcomes", { method: "POST", body: JSON.stringify({ name }), tokenKey: ADMIN_TOKEN_KEY }),
    updateActivityOutcome: (id, patch) =>
      request<ActivityOutcome>(`/api/admin/activity-outcomes/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),

    getActivities: (params) => {
      const qs = new URLSearchParams();
      if (params?.column) qs.set("column", params.column);
      if (params?.assignedToAdminId) qs.set("assignedToAdminId", params.assignedToAdminId);
      if (params?.clientId) qs.set("clientId", params.clientId);
      if (params?.cardNumber) qs.set("cardNumber", String(params.cardNumber));
      const query = qs.toString();
      return request<Activity[]>(`/api/admin/activities${query ? `?${query}` : ""}`, { tokenKey: ADMIN_TOKEN_KEY });
    },
    createActivity: (input) =>
      request<Activity>("/api/admin/activities", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateActivity: (id, patch) =>
      request<Activity>(`/api/admin/activities/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    uploadActivityImage: async (file: File) => {
      const data = await upload<{ url: string }>("/api/admin/activities/photos", file, ADMIN_TOKEN_KEY);
      return data.url;
    },
    uploadCompanyLogo: async (id: string, file: File) => {
      const data = await upload<{ url: string }>(`/api/admin/companies/${id}/logo`, file, ADMIN_TOKEN_KEY);
      return data.url;
    },
    getCompanyAdmins: (id: string) =>
      request<CompanyAdminLogin[]>(`/api/admin/companies/${id}/admins`, { tokenKey: ADMIN_TOKEN_KEY }),
    createCompanyAdmin: (id: string, input: { kind: "company" | "support"; email: string }) =>
      request<CompanyAdminLogin>(`/api/admin/companies/${id}/admins`, { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    resetCompanyAdminPassword: (id: string, adminId: string) =>
      request<void>(`/api/admin/companies/${id}/admins/${adminId}/reset-password`, { method: "POST", tokenKey: ADMIN_TOKEN_KEY }),
    deployCompany: (id: string) =>
      request<CompanyDeployResult>(`/api/admin/companies/${id}/deploy`, { method: "POST", tokenKey: ADMIN_TOKEN_KEY }),
    uploadLogo: async (file: File) => {
      const data = await upload<{ url: string }>("/api/settings/logo", file, ADMIN_TOKEN_KEY);
      return data.url;
    },
    uploadVendorLogo: async (file: File) => {
      const data = await upload<{ url: string }>("/api/vendors/logo", file, ADMIN_TOKEN_KEY);
      return data.url;
    },
    getAdminPromotions: (params) =>
      request<Promotion[]>(`/api/admin/promotions${params?.vendorId ? `?vendorId=${params.vendorId}` : ""}`, { tokenKey: ADMIN_TOKEN_KEY }),
    createPromotion: (input: CreatePromotionInput) =>
      request<Promotion>("/api/admin/promotions", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updatePromotion: (id: string, patch: UpdatePromotionInput) =>
      request<Promotion>(`/api/admin/promotions/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    createCategory: (input: Omit<Category, "id">) =>
      request<Category>("/api/categories", { method: "POST", body: JSON.stringify(input), tokenKey: ADMIN_TOKEN_KEY }),
    updateCategory: (id: string, patch: Partial<Omit<Category, "id">>) =>
      request<Category>(`/api/categories/${id}`, { method: "PATCH", body: JSON.stringify(patch), tokenKey: ADMIN_TOKEN_KEY }),
    deleteCategory: (id: string) => request<void>(`/api/categories/${id}`, { method: "DELETE", tokenKey: ADMIN_TOKEN_KEY }),
  };
}

export { createRestApiClient };
