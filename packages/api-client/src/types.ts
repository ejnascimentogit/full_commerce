import type { FieldTeamMember, SellerAccess, SellerActivationLink, SellerDeviceState, SellerHeartbeat, SellerIdentity } from "@ecommerce/types";
import type { ProductSaleUnit, ProductSaleUnitInput } from "@ecommerce/types";
import type {
  Activity,
  ActivityClient,
  ActivityColumn,
  ActivityHealth,
  ActivityOutcome,
  Address,
  AccessAuditEntry,
  AccessProfile,
  AdminPermissionKey,
  AdminUser,
  Cart,
  CartSyncInput,
  Category,
  Company,
  CompanyDeployResult,
  CompanyAdminLogin,
  CompanyProfile,
  CreateAdminOrderInput,
  CustomerFinance,
  SalesSnapshot,
  Receivable,
  ReceivableInput,
  Customer,
  DeliveryRegion,
  DocumentType,
  EcommerceType,
  Order,
  OrderDraft,
  OrderAuthorization,
  SalesPerson,
  SalesPersonInput,
  SalesGoal,
  SalesMe,
  SalesRole,
  FinancialHoldOrder,
  OrderDraftData,
  OrderStatus,
  PaymentMethod,
  Product,
  PermissionKey,
  Promotion,
  Quote,
  SalesOrder,
  SalesPricingSettings,
  SalesProduct,
  QuoteStatus,
  StaffSector,
  StoreSettings,
  Vendor,
} from "@ecommerce/types";

export interface CreateTeamMemberInput {
  name: string;
  email: string;
  password: string;
  /** Perfil de acesso (tela nova). */
  profileId?: string;
  /** Lista antiga por aba: só vale se não houver perfil (tela antiga). */
  permissions?: AdminPermissionKey[];
  sectorId?: string;
  isSupervisor?: boolean;
  isManager?: boolean;
}

export interface UpdateTeamMemberInput {
  name?: string;
  permissions?: AdminPermissionKey[];
  profileId?: string;
  /** Ajustes só desta pessoa em relação ao perfil: o servidor guarda só o que realmente difere do perfil. */
  permissionGrants?: PermissionKey[];
  permissionRevokes?: PermissionKey[];
  active?: boolean;
  sectorId?: string | null;
  isSupervisor?: boolean;
  isManager?: boolean;
}

export interface RegisterAddressInput {
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  zipCode: string;
  label?: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ProductQuery {
  categoryId?: string;
  vendorId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface CreateOrderItemInput {
  productId: string;
  quantity: number;
}

export interface CreateOrderInput {
  customerId: string;
  items: CreateOrderItemInput[];
  addressId: string;
  paymentMethod: PaymentMethod;
  installments?: number;
  /** Revalidado no backend (defesa em profundidade) — o desconto exibido no checkout é só uma prévia. */
  couponCode?: string;
}

export interface CreateQuoteInput {
  items: { productId: string; quantity: number }[];
  note?: string;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  documentType: DocumentType;
  document: string;
  businessName?: string;
  phone: string;
  /** Vira o primeiro endereço (padrão) do cliente. regionId é resolvido automaticamente pelo bairro — não é escolhido no cadastro. */
  address: RegisterAddressInput;
  /** Endereço próprio do cliente (cadastral), quando diferente do endereço de entrega. Opcional. */
  businessAddress?: RegisterAddressInput;
  /** Código que o próprio cliente usa para nos identificar no sistema dele — opcional, digitado por ele no cadastro. */
  referenceCode?: string;
}

/** Cadastro de cliente feito pelo admin (sem senha: o cliente define a dele em "Esqueci minha senha"). */
export interface AdminCreateCustomerInput {
  name: string;
  email: string;
  documentType: DocumentType;
  document: string;
  businessName?: string;
  phone: string;
  /** Primeiro endereço (padrão, de entrega). A região é resolvida pelo bairro. */
  address: RegisterAddressInput;
  /** Endereço comercial, quando diferente do de entrega. Opcional. */
  businessAddress?: RegisterAddressInput;
  referenceCode?: string;
  preferredPaymentMethod?: PaymentMethod;
  assignedStaffId?: string;
  salesRepId?: string;
  tradeName?: string;
  stateRegistration?: string;
}

// "sku" fora dos dois — é gerado pelo backend na criação ({número da empresa} +
// sequencial) e nunca muda depois, pra não ter risco de alguém digitar o código
// de outro produto por engano.
export type CreateProductInput = Omit<Product, "id" | "sku">;
export type UpdateProductInput = Partial<Omit<Product, "id" | "sku">>;
export type CreatePromotionInput = Omit<Promotion, "id" | "currentUses">;
export type UpdatePromotionInput = Partial<Omit<Promotion, "id">>;

// Mirrors references/api-contract.md in the ecommerce skill.
// UI components depend only on this interface, never on mock/ or rest/ directly —
// that's what lets NEXT_PUBLIC_API_MODE swap implementations with zero UI changes.
export interface ApiClient {
  getRegions(params?: { includeInactive?: boolean }): Promise<DeliveryRegion[]>;
  getCategories(): Promise<Category[]>;
  getVendors(params?: { featured?: boolean; includeInactive?: boolean }): Promise<Vendor[]>;
  getProducts(params?: ProductQuery): Promise<Paginated<Product>>;
  getProduct(id: string): Promise<Product>;
  getFeaturedPromotions(): Promise<Promotion[]>;
  getBestSellingProducts(limit?: number): Promise<Product[]>;
  getStoreSettings(): Promise<StoreSettings>;
  /** null se não existe, expirou, esgotou usos, ou StoreSettings.promotionsEnabled é false. */
  getPromotionByCoupon(code: string): Promise<Promotion | null>;

  // Cliente (loja)
  register(input: RegisterInput): Promise<Customer>;
  login(email: string, password: string): Promise<Customer>;
  /** true se o e-mail é de um cliente cadastrado pelo painel que ainda não criou a senha (tela de primeiro acesso). */
  checkFirstAccess(email: string): Promise<boolean>;
  /** Primeiro acesso: confere e-mail + CPF/CNPJ do cadastro, grava a senha escolhida e já deixa o cliente logado. Só funciona uma vez. */
  completeFirstAccess(input: { email: string; document: string; password: string }): Promise<Customer>;
  /** Manda um e-mail com link de redefinição — a troca de senha em si acontece na página que o link abre (fora do ApiClient, é direto com o Supabase Auth). Mock não envia e-mail de verdade, só simula sucesso. */
  resetPassword(email: string): Promise<void>;
  logout(): Promise<void>;
  getCurrentCustomer(): Promise<Customer | null>;
  createOrder(input: CreateOrderInput): Promise<Order>;
  getOrder(id: string): Promise<Order>;
  getCustomerOrders(customerId: string): Promise<Order[]>;
  /** Só existe em mock por enquanto — no backend real isso é o painel de entregas do admin (PATCH /api/orders/:id/status). */
  advanceOrderStatus(id: string, status: OrderStatus): Promise<Order>;
  /** Ajuste feito na separação (peso variável, falta de estoque): grava a quantidade realmente enviada por item e recalcula subtotal/total do pedido. estimatedSubtotal original fica preservado pra comparação. */
  updateOrderItems(id: string, adjustments: { productId: string; finalQuantity: number }[]): Promise<Order>;

  // ---------- Orçamentos (cliente) ----------
  /** Pede um orçamento sem compromisso — mesma lista de itens do carrinho, sem endereço/forma de pagamento ainda (ver .claude/skills/ecommerce/references/orcamento-implementacao.md). */
  createQuote(input: CreateQuoteInput): Promise<Quote>;
  /** Lista os próprios orçamentos do cliente logado. */
  getQuotes(): Promise<Quote[]>;
  /** Confirma/anexa o endereço de entrega pra um orçamento já aceito (status "accepted") — addressId de um endereço já cadastrado OU address com os dados de um endereço novo, criado na hora. Só depois disso convertQuoteToOrder funciona. */
  confirmQuoteAddress(id: string, input: { addressId: string } | { address: Omit<Address, "id"> }): Promise<Quote>;
  /** Converte o orçamento em Order de verdade — exige endereço já confirmado (ou addressId informado aqui) e a forma de pagamento. Recusa se o orçamento não estiver "accepted" ou já tiver sido convertido. */
  convertQuoteToOrder(id: string, input: { addressId?: string; paymentMethod: PaymentMethod; installments?: number }): Promise<Order>;

  // ---------- Carrinhos persistidos (cliente) ----------
  // Todos os carrinhos do cliente (o ativo + os deixados pra tras) ficam no servidor, pra equipe de vendas
  // conseguir recuperar quem abandonou. Ver .claude/skills/ecommerce/references/carrinho-persistido-implementacao.md.
  /** Carrinhos abertos do cliente logado (inclusive vazios -- a loja usa pra saber o que ja esta no servidor). */
  getCarts(): Promise<Cart[]>;
  /** Envia o estado dos carrinhos locais; o servidor guarda o mais recente de cada um e devolve a lista atual. */
  syncCarts(carts: CartSyncInput[]): Promise<Cart[]>;

  // Admin (painel) — platformAdmin enxerga tudo, vendorAdmin só o próprio vendorId
  /** Autocadastro do dono da loja como platformAdmin — separado das contas demo do seed. */
  registerAdmin(input: { name: string; email: string; password: string }): Promise<AdminUser>;
  /** keepSignedIn: guarda a renovação automática do acesso (só o app do vendedor usa — trabalha horas sem sinal). */
  adminLogin(email: string, password: string, options?: { keepSignedIn?: boolean }): Promise<AdminUser>;
  /** Mesmo fluxo de resetPassword, mas pro admin. */
  resetAdminPassword(email: string): Promise<void>;
  adminLogout(): Promise<void>;
  getCurrentAdminUser(): Promise<AdminUser | null>;
  /** Só retorna algo pra quem é isPlatformOwner — backend rejeita os outros com 403. */
  getCompanies(): Promise<Company[]>;
  createCompany(input: { name: string; slug: string; ecommerceType?: EcommerceType; profile?: CompanyProfile }): Promise<Company>;
  updateCompany(id: string, patch: { name?: string; domain?: string; adminDomain?: string; active?: boolean; profile?: CompanyProfile }): Promise<Company>;
  deleteCompany(id: string): Promise<void>;
  uploadCompanyLogo(id: string, file: File): Promise<string>;
  getCompanyAdmins(id: string): Promise<CompanyAdminLogin[]>;
  createCompanyAdmin(id: string, input: { kind: "company" | "support"; email: string }): Promise<CompanyAdminLogin>;
  resetCompanyAdminPassword(id: string, adminId: string): Promise<void>;
  deployCompany(id: string): Promise<CompanyDeployResult>;
  /** Equipe (login "staff", acesso restrito por aba) — só platformAdmin pode chamar, backend rejeita os outros com 403. */
  getTeamMembers(): Promise<AdminUser[]>;
  /** Área de vendas (gerentes, supervisores, vendedores). */
  getSalesTeam(): Promise<SalesPerson[]>;
  createSalesPerson(role: SalesRole, input: SalesPersonInput): Promise<SalesPerson>;
  updateSalesPerson(id: string, patch: Partial<SalesPersonInput>): Promise<SalesPerson>;
  /** Metas do mês ("AAAA-MM") de toda a Área de vendas. Quem não tem meta cadastrada não aparece (vale 0). */
  getSalesGoals(month: string): Promise<SalesGoal[]>;
  /** Grava as metas do mês (só platformAdmin). Valor 0 = sem meta. */
  saveSalesGoals(month: string, goals: Array<Omit<SalesGoal, "month">>): Promise<SalesGoal[]>;
  createTeamMember(input: CreateTeamMemberInput): Promise<AdminUser>;
  updateTeamMember(id: string, patch: UpdateTeamMemberInput): Promise<AdminUser>;
  getStaffSectors(): Promise<StaffSector[]>;
  createStaffSector(name: string): Promise<StaffSector>;
  updateStaffSector(id: string, patch: Partial<{ name: string; seesAll: boolean; defaultProfileId: string | null }>): Promise<StaffSector>;
  deleteStaffSector(id: string): Promise<void>;
  /** Perfis de acesso e histórico de mudanças — só platformAdmin (Configurações); o backend recusa os outros com 403. */
  getAccessProfiles(): Promise<AccessProfile[]>;
  createAccessProfile(input: { name: string; description?: string; permissions?: PermissionKey[]; copyFromId?: string }): Promise<AccessProfile>;
  updateAccessProfile(id: string, patch: { name?: string; description?: string; permissions?: PermissionKey[] }): Promise<AccessProfile>;
  deleteAccessProfile(id: string): Promise<void>;
  getAccessAudit(): Promise<AccessAuditEntry[]>;

  // ---------- Gestão de Atividades ----------
  getActivityClients(): Promise<ActivityClient[]>;
  createActivityClient(input: { customerId?: string; name: string; phone?: string }): Promise<ActivityClient>;
  updateActivityClient(
    id: string,
    patch: Partial<{ health: ActivityHealth; healthReason: string; nextContactAt: string | null; name: string; phone: string }>,
  ): Promise<ActivityClient>;

  getActivityOutcomes(): Promise<ActivityOutcome[]>;
  createActivityOutcome(name: string): Promise<ActivityOutcome>;
  updateActivityOutcome(id: string, patch: Partial<{ name: string; sortOrder: number; active: boolean }>): Promise<ActivityOutcome>;

  getActivities(params?: { column?: ActivityColumn; assignedToAdminId?: string; clientId?: string; cardNumber?: number }): Promise<Activity[]>;
  createActivity(input: {
    clientId: string;
    title: string;
    description?: string;
    assignedToAdminId: string;
    priority?: Activity["priority"];
    expectedResolutionAt?: string;
  }): Promise<Activity>;
  updateActivity(
    id: string,
    patch: Partial<{
      column: ActivityColumn;
      title: string;
      description: string;
      assignedToAdminId: string;
      priority: Activity["priority"];
      outcomeId: string;
      imageUrls: string[];
      expectedResolutionAt: string | null;
    }>,
  ): Promise<Activity>;
  uploadActivityImage(file: File): Promise<string>;
  createProduct(input: CreateProductInput): Promise<Product>;
  updateProduct(id: string, patch: UpdateProductInput): Promise<Product>;
  /** Todos os produtos (qualquer status), pro admin gerenciar — diferente de getProducts, que só traz "active" pro catálogo público. Escopo (platformAdmin: todos · vendorAdmin: só o próprio) é resolvido pelo backend a partir do token, não por parâmetro. */
  getAdminProducts(): Promise<Product[]>;
  /** Produto pra edição no admin — diferente de getProduct, não mistura o preço com Promoções de campanha (o admin precisa ver/editar o valor real gravado). */
  getAdminProduct(id: string): Promise<Product>;
  /** Unidades de venda do produto (UN, PC, CX...) com fator e preço por canal. */
  getProductSaleUnits(productId: string): Promise<ProductSaleUnit[]>;
  /** Troca a lista inteira de unidades do produto. */
  saveProductSaleUnits(productId: string, units: ProductSaleUnitInput[]): Promise<ProductSaleUnit[]>;
  /** Mock: resize/encode do lado do cliente. Real: POST /api/products/:id/photos (multipart) — precisa do produto já existir. */
  uploadProductPhoto(productId: string | null, file: File): Promise<string>;
  getAdminOrders(params?: { status?: OrderStatus; vendorId?: string }): Promise<Order[]>;
  /** Detalhe de um pedido pelo admin — diferente de getOrder, que é escopado ao cliente logado na loja. */
  getAdminOrder(id: string): Promise<Order>;

  // ---------- Orçamentos (admin) ----------
  /** Todos os orçamentos da empresa (qualquer status) — só platformAdmin. */
  getAdminQuotes(): Promise<Quote[]>;
  /** Responde (status "quoted" + quotedTotal + responseNote?) ou recusa (status "rejected") um orçamento. */
  respondAdminQuote(id: string, patch: Partial<{ status: QuoteStatus; quotedTotal: number; responseNote: string }>): Promise<Quote>;
  /** Mesma conversão de convertQuoteToOrder, disparada pelo vendedor em nome do cliente (ex: fechou a venda por telefone) — não exige ser o dono do orçamento. */
  convertAdminQuoteToOrder(id: string, input: { addressId?: string; paymentMethod: PaymentMethod; installments?: number }): Promise<Order>;
  // ---------- Força de vendas (Novo pedido digitado pelo vendedor) — tudo exige pedidos.criar ----------
  /** Carteira de quem está logado: vendedor vê só os clientes vinculados a ele; supervisor, o setor; administrador/gerente, todos. */
  getSalesCustomers(): Promise<Customer[]>;
  /** App do vendedor, aba Pedidos: pedidos dos clientes da carteira + os que ele digitou, últimos 90 dias. */
  getSalesOrders(): Promise<SalesOrder[]>;
  /** App do vendedor: meta do mês atual de quem está logado (null = sem cadastro ou sem meta). */
  getSalesGoal(): Promise<SalesGoal | null>;
  /** App do vendedor: cadastro de quem está logado na Área de vendas (cargo), ou null. */
  getSalesMe(): Promise<SalesMe | null>;
  /** App: a trava por aparelho está ligada e este aparelho está liberado? */
  getSellerDeviceState(): Promise<SellerDeviceState>;
  /** De quem é o link/código de ativação, antes de ativar. */
  previewSellerActivation(input: { token?: string; code?: string }): Promise<SellerIdentity>;
  /** Ativa este celular com o link ou o código e já entra (sem e-mail e senha). Guarda a chave do aparelho. */
  activateSellerDevice(input: { token?: string; code?: string; label?: string }): Promise<{ adminUser: AdminUser; identity: SellerIdentity }>;
  /** Entra de novo no celular já ativado (a chave do aparelho basta). */
  sellerDeviceLogin(): Promise<AdminUser>;
  /** Sinal do app: versão, última sincronização e, se a empresa ligou, a localização. */
  sendSellerHeartbeat(input: SellerHeartbeat): Promise<void>;
  /** Portal de vendas -> Equipe em campo. */
  getFieldTeam(): Promise<FieldTeamMember[]>;
  /** Cadastro do vendedor -> Acesso ao app (só o administrador). */
  getSellerAccess(salesPersonId: string): Promise<SellerAccess>;
  createSellerActivationLink(salesPersonId: string): Promise<SellerActivationLink>;
  revokeSellerDevice(salesPersonId: string): Promise<void>;
  /** Sincronização completa do app do vendedor (carteira, produtos, pedidos, financeiro e histórico de cada cliente). */
  getSalesSync(): Promise<SalesSnapshot>;
  /** Aba Financeiro da ficha: títulos do cliente, resumo (em aberto/vencido/bloqueado) e a regra de cliente bloqueado. */
  getSalesCustomerFinance(customerId: string): Promise<CustomerFinance>;
  // ---------- Contas a receber (Financeiro -> Contas a receber) ----------
  getReceivables(query?: { customerId?: string; status?: "open" | "overdue" | "paid" | "all" }): Promise<Receivable[]>;
  createReceivable(input: ReceivableInput): Promise<Receivable>;
  updateReceivable(id: string, patch: Partial<Omit<ReceivableInput, "customerId">>): Promise<Receivable>;
  /** Baixa: valor pago e data do pagamento. */
  payReceivable(id: string, input: { paidAmount: number; paidAt: string; paymentMethod?: string }): Promise<Receivable>;
  /** Estorna a baixa (volta a ficar em aberto). */
  unpayReceivable(id: string): Promise<Receivable>;
  deleteReceivable(id: string): Promise<void>;
  /** Libera o pedido retido de cliente bloqueado (permissão financeiro.liberar). */
  releaseOrder(id: string, note?: string): Promise<Order>;
  /** Financeiro atesta o pagamento (PIX, cartão, à vista): pagamento confirmado; tira o bloqueio "aguardando pagamento". */
  confirmOrderPayment(id: string): Promise<Order>;
  /** Tira um bloqueio resolvido na empresa (estoque conferido, cadastro corrigido). */
  releaseOrderBlock(id: string, reason: "estoque" | "cadastro"): Promise<Order>;
  /** Financeiro não libera: pedido fica parado, com a observação para o vendedor. */
  rejectFinancialOrder(id: string, note: string): Promise<Order>;
  /** Financeiro -> Liberação de pedidos. */
  getFinancialHolds(status?: "pending" | "rejected" | "all" | "payment"): Promise<FinancialHoldOrder[]>;
  /** Pedidos -> Autorizações (bloqueio comercial; permissão pedidos.autorizar). */
  getOrderAuthorizations(status?: "pending" | "approved" | "rejected" | "all"): Promise<OrderAuthorization[]>;
  approveOrderAuthorization(id: string, note?: string): Promise<{ authorization: OrderAuthorization; order: Order }>;
  rejectOrderAuthorization(id: string, note: string): Promise<{ authorization: OrderAuthorization }>;
  /** App do vendedor: as autorizações dele (aguardando / autorizadas / não autorizadas). */
  getSalesAuthorizations(): Promise<OrderAuthorization[]>;
  /** Últimos pedidos do cliente (aba Histórico da ficha) — só de cliente da carteira. */
  getSalesCustomerOrders(customerId: string): Promise<Order[]>;
  /** Produtos ativos com preço de tabela, promoção automática, estoque e faixa de preço (aba Produtos do pedido). */
  getSalesProducts(): Promise<SalesProduct[]>;
  /** Padrão da empresa para a faixa de preço (desconto e acréscimo máximos) — só o administrador. */
  getSalesPricing(): Promise<SalesPricingSettings>;
  updateSalesPricing(patch: Partial<SalesPricingSettings>): Promise<SalesPricingSettings>;
  /** Envia o pedido em nome do cliente. O servidor confere carteira, plano de pagamento, faixa de preço e pedido mínimo. */
  createAdminOrder(input: CreateAdminOrderInput): Promise<Order | OrderAuthorization>;
  /** Rascunhos de pedido de quem está logado (ficam no servidor, abrem de qualquer aparelho). */
  getOrderDrafts(): Promise<OrderDraft[]>;
  saveOrderDraft(id: string, input: { customerId: string; data: OrderDraftData }): Promise<OrderDraft>;
  deleteOrderDraft(id: string): Promise<void>;
  /** Todos os carrinhos ativos da empresa com pelo menos 1 item (tela Perdidos). */
  getAdminCarts(): Promise<Cart[]>;
  /** Lista todos os clientes cadastrados — só platformAdmin. */
  getAdminCustomers(): Promise<Customer[]>;
  /** Cadastra um cliente novo pelo painel — exige a permissão clientes.editar. */
  createAdminCustomer(input: AdminCreateCustomerInput): Promise<Customer>;
  /** Editar cadastro de cliente (nome, telefone, região, cód. de referência, status) — só platformAdmin. */
  updateCustomer(
    id: string,
    patch: Partial<Pick<Customer, "name" | "phone" | "businessName" | "tradeName" | "stateRegistration" | "document" | "documentType" | "email" | "regionId" | "referenceCode" | "preferredPaymentMethod" | "status" | "assignedStaffId" | "salesRepId">>,
  ): Promise<Customer>;
  /** Cria um endereço pro cliente (ex: cadastro veio sem endereço) — só platformAdmin. */
  createCustomerAddress(customerId: string, input: Omit<Address, "id">): Promise<Address>;
  /** Corrige um endereço já existente do cliente — só platformAdmin. Se for o endereço padrão e o bairro mudar, a região do cliente é recalculada no próximo carregamento. */
  updateCustomerAddress(addressId: string, patch: Partial<Omit<Address, "id">>): Promise<Address>;
  createVendor(input: Omit<Vendor, "id">): Promise<Vendor>;
  updateVendor(id: string, patch: Partial<Omit<Vendor, "id">>): Promise<Vendor>;
  /** Roteirização: cria/edita uma zona de entrega e os bairros que ela cobre. */
  createRegion(input: Omit<DeliveryRegion, "id">): Promise<DeliveryRegion>;
  updateRegion(id: string, patch: Partial<Omit<DeliveryRegion, "id">>): Promise<DeliveryRegion>;
  deleteRegion(id: string): Promise<void>;
  /** Cor de marca, logo, carrossel de banners da home. */
  updateStoreSettings(patch: Partial<StoreSettings>): Promise<StoreSettings>;
  /** Mock: mesmo resize/encode do upload de foto de produto. Real: POST /api/settings/logo (multipart). */
  uploadLogo(file: File): Promise<string>;
  /** Logo de um fornecedor (marca): exige a permissão de fornecedores; o logo da loja (uploadLogo) é só do administrador. */
  uploadVendorLogo(file: File): Promise<string>;
  /** platformAdmin: todas · vendorAdmin: só as com rules.vendorId === o próprio. */
  getAdminPromotions(params?: { vendorId?: string }): Promise<Promotion[]>;
  createPromotion(input: CreatePromotionInput): Promise<Promotion>;
  updatePromotion(id: string, patch: UpdatePromotionInput): Promise<Promotion>;
  /** Departamentos — só platformAdmin, é estrutura global do catálogo. */
  createCategory(input: Omit<Category, "id">): Promise<Category>;
  updateCategory(id: string, patch: Partial<Omit<Category, "id">>): Promise<Category>;
  deleteCategory(id: string): Promise<void>;
}
