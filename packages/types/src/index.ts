export type DocumentType = "cpf" | "cnpj";

/** Hierarquia real de pagamento, nessa ordem de exibição: PIX, Débito, Crédito (à vista ou parcelado — ver StoreSettings), Dinheiro à vista. */
export type PaymentMethod = "pix" | "debit" | "credit" | "cash";

export type AdminRole = "platformAdmin" | "vendorAdmin" | "staff";

/** Chaves de seção usadas tanto no menu do admin quanto no array `permissions` de um staff. */
export type AdminPermissionKey =
  | "produtos"
  | "pedidos"
  | "clientes"
  | "financeiro"
  | "promocoes"
  | "departamentos"
  | "fornecedores"
  | "atividades";

/**
 * Permissões por ação (perfis de acesso). É o que o servidor confere em cada rota do admin; a lista antiga por aba
 * (AdminPermissionKey) sobrevive só por compatibilidade. Configurações e Empresas ficam de fora: são só do administrador.
 * Nomes e descrições para a tela: packages/api-client/src/permissions-catalog.ts.
 */
export type PermissionKey =
  | "acesso.adm"
  | "acesso.app"
  | "clientes.todos"
  | "pedidos.ver"
  | "pedidos.status"
  | "pedidos.cancelar"
  | "pedidos.ajustar"
  | "pedidos.criar"
  | "pedidos.alterar_plano"
  | "pedidos.autorizar"
  | "financeiro.titulos"
  | "financeiro.liberar"
  | "orcamentos.ver"
  | "orcamentos.responder"
  | "orcamentos.converter"
  | "perdidos.ver"
  | "promocoes.ver"
  | "promocoes.editar"
  | "atividades.acessar"
  | "produtos.ver"
  | "produtos.editar"
  | "clientes.ver"
  | "clientes.editar"
  | "departamentos.gerenciar"
  | "fornecedores.gerenciar"
  | "financeiro.ver";

/** Perfil de acesso da empresa (ex: Vendedor, Financeiro). O Administrador (isAdmin) tem sempre tudo e não pode ser editado nem excluído. */
export interface AccessProfile {
  id: string;
  name: string;
  description: string;
  permissions: PermissionKey[];
  isAdmin: boolean;
  /** Quantas pessoas da equipe usam este perfil hoje (perfil em uso não pode ser excluído). */
  memberCount: number;
}

/** Registro do histórico de mudanças de acesso (quem mudou o quê e quando). */
export interface AccessAuditEntry {
  id: string;
  actorName: string;
  /** profile.create | profile.update | profile.delete | member.create | member.profile | member.adjust | member.activate | member.deactivate */
  action: string;
  targetType: string;
  targetName: string;
  details: Record<string, unknown>;
  createdAt: string;
}

/** Setor/cargo (ex: "Financeiro", "Televendas") — cadastrado pelo platformAdmin em Configurações. Estrutural: governa quem vê o quê em Atividades (ver AdminUser.sectorId/isSupervisor). */
export interface StaffSector {
  id: string;
  name: string;
  /** true = qualquer pessoa desse setor enxerga Atividades de TODOS os setores (uso: Diretoria/visão executiva), não só o próprio. */
  seesAll: boolean;
  /** Perfil de acesso sugerido ao cadastrar uma pessoa nesse setor. Só sugere: quem cria a pessoa pode trocar. */
  defaultProfileId?: string;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  vendorId?: string; // presente só para vendorAdmin — escopa o que ele enxerga
  /** true só para o admin da empresa 1 (quem opera a plataforma) — só ele vê a tela Empresas e pode cadastrar novos clientes. */
  isPlatformOwner?: boolean;
  /** presente só para role "staff" — quais seções do admin essa pessoa pode acessar. platformAdmin sempre tem acesso total e ignora isso. */
  permissions?: AdminPermissionKey[];
  /** presente só para role "staff" — login desativado não consegue mais autenticar. */
  active?: boolean;
  /** presente só para role "staff" — setor/cargo da pessoa (ver StaffSector). Governa quem ela enxerga em Atividades, além do rótulo exibido na lista. */
  sectorId?: string;
  /** presente só para role "staff" — supervisor do próprio setor enxerga as Atividades de todo mundo do mesmo setor, não só as próprias. */
  isSupervisor?: boolean;
  /** presente só para role "staff" — gerente enxerga Atividades de TODOS os setores, igual a um setor "vê tudo" (ex: Diretoria), mas concedido pessoa a pessoa em vez de depender do setor. */
  isManager?: boolean;
  /** presente para role "staff" (e "platformAdmin", com tudo) — permissão efetiva: perfil + liberadas só pra pessoa - bloqueadas só pra pessoa. É o que a tela usa pra esconder o que a pessoa não pode. */
  effectivePermissions?: PermissionKey[];
  /** perfil de acesso da pessoa (role "staff"). Ausente enquanto ela ainda usa a lista antiga por aba. */
  profileId?: string;
  profileName?: string;
  /** ajustes só desta pessoa em relação ao perfil: o que foi liberado a mais e o que foi bloqueado. */
  permissionGrants?: PermissionKey[];
  permissionRevokes?: PermissionKey[];
}

/** "wholesale" = atacado B2B multi-fornecedor (modelo padrão, Praso-like). "televendas" = varejo B2C por telemarketing com crediário próprio. Ver .claude/skills/ecommerce/references/televendas.md. */
export type EcommerceType = "wholesale" | "televendas";

/** Resultado de publicar a loja e o admin de uma empresa na Cloudflare. */
export interface CompanyDeployResult {
  base: string;
  storeUrl: string;
  adminUrl: string;
  dispatched: boolean;
  reason?: string;
}

/** Login de administrador de uma empresa (sem senha -- a senha nunca sai do servidor). */
export interface CompanyAdminLogin {
  id: string;
  name: string;
  email: string;
  active: boolean;
  /** true quando o login reaproveita uma conta que ja existia (a pessoa usa outros sistemas da familia Full): a senha nao e nossa. */
  sharedLogin?: boolean;
}

/** Dados cadastrais basicos de uma empresa (tela Empresas do admin, visivel so pra empresa 1). */
export interface CompanyProfile {
  legalName?: string;
  tradeName?: string;
  cnpj?: string;
  stateRegistration?: string;
  email?: string;
  phone?: string;
  responsibleName?: string;
  responsiblePhone?: string;
  /** E-mails de acesso (login) dos administradores desta empresa -- ver POST /admin/companies/:id/admins. */
  adminEmail?: string;
  supportAdminEmail?: string;
  address?: {
    zipCode?: string;
    street?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
  };
}

export interface Company {
  id: string;
  name: string;
  slug: string;
  /** Domínio da loja pública. Fica undefined até o cliente comprar/apontar um domínio de verdade. */
  domain?: string;
  /** Domínio do painel admin — loja e admin costumam ficar em subdomínios diferentes, por isso os dois campos. */
  adminDomain?: string;
  active: boolean;
  createdAt: string;
  /** Definido na criação da empresa, não editável depois — decide quais telas do admin e qual layout de storefront essa empresa usa. */
  ecommerceType: EcommerceType;
  /** Codigo da filial: 1 = Full-Commerce (operadora da plataforma); as demais seguem 2, 3, 4... na ordem de criacao. */
  branchCode: number;
  /** Dados cadastrais -- so o operador da plataforma (empresa 1) enxerga e edita. */
  profile?: CompanyProfile;
  /** Logo da loja (store_settings.logo_url) -- preenchida so na listagem de empresas do operador da plataforma. */
  logoUrl?: string;
  /** So na resposta de criar empresa: dispatched quando a publicacao dos sites foi disparada, ou o motivo de nao ter sido. */
  deployStatus?: string;
}

export interface Address {
  id: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  zipCode: string;
  /** Usado para roteirização e como padrão no checkout — o endereço para onde o pedido vai. */
  isDefault: boolean;
  /** Rótulo livre pra distinguir múltiplos endereços na lista (ex: "Entrega", "Endereço"). */
  label?: string;
}

export interface Customer {
  id: string;
  name: string;
  email: string;
  documentType: DocumentType;
  document: string;
  businessName?: string;
  phone: string;
  addresses: Address[];
  /** Resolvido automaticamente pelo bairro do endereço (ver DeliveryRegion.neighborhoods) — nunca escolhido pelo cliente. Ausente = fora de toda zona cadastrada, aguardando roteirização do admin. */
  regionId?: string;
  /** Código interno da loja para este cliente (gerado automaticamente no cadastro, ex: "CLI-1001"). */
  code?: string;
  /** Código que o próprio cliente usa para nos identificar no sistema dele — texto livre, opcional. */
  referenceCode?: string;
  /** Definida pelo admin (ex: cliente que já vem com condição fixada no ERP da empresa) — pré-seleciona a aba no checkout, mas continua editável pelo cliente lá. */
  preferredPaymentMethod?: PaymentMethod;
  /** Vendedor/atendente (AdminUser role "staff") vinculado a este cliente -- usado pelo modo de atribuicao "vendedor_vinculado" das Atividades Automaticas (ver StoreSettings.atividadeAutoModoAtribuicao). Ausente = sem vendedor vinculado, cai pro comportamento manual pra esse cliente especifico. */
  assignedStaffId?: string;
  /** Vendedor da Área de vendas. Supervisor e gerente vêm da hierarquia dele. */
  salesRepId?: string;
  /** Nome fantasia (o nome da loja/fachada). `businessName` é a razão social e `name` é o contato. */
  tradeName?: string;
  /** Inscrição estadual. */
  stateRegistration?: string;
  /** Só na carteira do vendedor (GET /admin/sales/customers): tem título vencido sem baixa. */
  financeBlocked?: boolean;
  createdAt: string;
  /** Por onde o cadastro nasceu: "loja" (o próprio cliente se cadastrou) ou "painel" (alguém da equipe cadastrou pela tela de Clientes). Ausente = loja. */
  createdVia?: "loja" | "painel";
  /** Nome de quem cadastrou pelo painel (a pessoa logada na tela de Clientes naquele momento). Só existe quando createdVia = "painel"; cadastros feitos antes deste registro ficam sem nome. */
  createdByName?: string;
  status: "active" | "inactive";
}

export interface DeliveryRegion {
  id: string;
  name: string;
  active: boolean;
  cutoffTime: string; // "19:00"
  estimatedDeliveryHours: number;
  /** Roteirização: bairros cobertos por esta zona (comparação case-insensitive). Um endereço cujo bairro não conste em nenhuma zona fica sem regionId até o admin ajustar. */
  neighborhoods: string[];
}

export interface Vendor {
  id: string;
  name: string;
  cnpj: string;
  logoUrl?: string;
  description?: string;
  active: boolean;
  isFeatured: boolean;
  /** Código interno da loja para este fornecedor — digitado pelo admin, opcional. */
  code?: string;
  /** Código que o próprio fornecedor usa para se identificar no sistema dele — texto livre, opcional. */
  referenceCode?: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  icon?: string;
  parentCategoryId?: string;
}

export type UnitType = "un" | "kg" | "cx";

export interface ProductVariant {
  id: string;
  sku: string;
  name: string;
  stock: number;
  priceOverride?: number;
}

export interface Product {
  id: string;
  vendorId: string;
  name: string;
  description: string;
  sku: string;
  /** Código que o cliente já usa para esse produto no sistema dele — texto livre, opcional. */
  customerReferenceCode?: string;
  /** Embalagem do produto, texto livre para exibição — ex.: "CX 12KG", "FD 6X1L", "PCT 1KG". Opcional. */
  packaging?: string;
  categoryId: string;
  brand?: string;
  photos: string[];
  unitType: UnitType;
  basePrice: number;
  salePrice?: number;
  /** true = salePrice veio de uma Promoção ativa (Promoções no admin); false/ausente = preço promocional digitado direto no cadastro do produto. Só pra diferenciar visualmente no catálogo. */
  promotionActive?: boolean;
  /** Unidade master: sigla da embalagem de venda (ex.: "CX", "FD", "PCT"). Aparece como "2 CX (40 kg)". */
  masterUnit?: string;
  /** Quant. master: quantidade da embalagem (ex.: 20 numa "CX 20KG"). Em produto padrão (un/kg, sem peso variável) com valor > 1, a quantidade
   * do carrinho/pedido é em embalagens e o valor é quantidade × boxQuantity × preço unitário (ver packSizeOf). Em produto "cx"
   * (preço já por caixa) é só informativo. */
  boxQuantity?: number;
  isVariableWeight: boolean;
  avgWeight?: number;
  /** Vitrine "Produtos Sazonais" na home — curadoria manual do admin, não calculado. */
  isSeasonal?: boolean;
  /** Preço base do canal força de vendas (app do vendedor). Vazio = o mesmo da loja. */
  sellerPrice?: number | null;
  stock: number;
  variants: ProductVariant[];
  status: "active" | "inactive" | "draft";
  weight?: number;
  /** Força de vendas (só nas rotas do admin, nunca no catálogo público): desconto máximo (%) que o vendedor pode dar neste
   * produto no Novo pedido. Ausente/null = usa o padrão da empresa (SalesPricingSettings); null no update limpa. */
  maxDiscountPercent?: number | null;
  /** Idem, acréscimo máximo (%) acima do preço de tabela. Ausente/null = padrão da empresa. */
  maxSurchargePercent?: number | null;
}

// Carrinho persistido no servidor a partir do momento em que o cliente
// adiciona o primeiro item -- ver .claude/skills/ecommerce/references/carrinho-persistido-implementacao.md.
// Sem preco: o valor de cada item e sempre resolvido ao vivo a partir do
// Product correspondente (basePrice/salePrice), nunca congelado -- diferente
// de QuoteItem.referenceUnitPrice, que e um preco de tabela travado no
// momento da criacao do orcamento. Um cliente pode ter varios carrinhos (o ativo + os deixados pra tras); todos
// ficam no servidor pra equipe de vendas recuperar quem abandonou. A loja identifica
// cada um pelo proprio id local (localId) -- ver apps/storefront/lib/cart-context.tsx.
export interface CartItem {
  productId: string;
  quantity: number;
}

export interface Cart {
  id: string;
  customerId: string;
  /** Id que a loja usa localmente pra esse carrinho -- chave de sincronizacao. */
  localId: string;
  /** Carrinho em uso agora (os outros sao os deixados pra tras). */
  isActive: boolean;
  /** "discarded" = o cliente apagou o carrinho; some da lista de abandonados. */
  status: "open" | "discarded";
  items: CartItem[];
  /** Ultima vez que o cliente mexeu nesse carrinho. */
  updatedAt: string;
}

/** Estado de um carrinho local enviado pro servidor (PUT /carts). */
export interface CartSyncInput {
  localId: string;
  items: CartItem[];
  isActive: boolean;
  updatedAt: string;
  discarded?: boolean;
}

/**
 * Situação do pedido (fluxo operacional, como no ERP): Bloqueado -> Liberado -> Montado -> Faturado -> Em entrega ->
 * Entregue, ou Cancelado. Pagamento NÃO é status: fica em `paymentStatus` (financeiro).
 * - BLOCKED: tem pelo menos um motivo em `blockReasons` (financeiro, pagamento, estoque, cadastro).
 * - RELEASED: preço, cliente e estoque ok; pode ir para a logística.
 * - ASSEMBLED: montado/separado pela logística. INVOICED: nota fiscal emitida.
 */
export type OrderStatus = "BLOCKED" | "RELEASED" | "ASSEMBLED" | "INVOICED" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";

/** Por que o pedido está bloqueado. Cada motivo sai quando alguém resolve (financeiro libera, pagamento confirmado…). */
export type OrderBlockReason = "financeiro" | "pagamento" | "estoque" | "cadastro";

/** Pagamento é informação do financeiro, separada do fluxo do pedido. */
export type OrderPaymentStatus = "pending" | "confirmed" | "refunded";

export interface OrderItem {
  productId: string;
  vendorId: string;
  name: string;
  sku: string;
  unitType: UnitType;
  unitPrice: number;
  /** Em embalagens quando packSize > 1 (ex.: 2 = 2 CX); senão na unidade do produto. */
  quantity: number;
  estimatedSubtotal: number;
  finalSubtotal?: number;
  /** Quantidade da embalagem congelada na venda (espelho do pedido). Subtotal = unitPrice × quantity × packSize. Ausente/1 = sem multiplicar. */
  packSize?: number;
  /** Unidade master congelada na venda, ex.: "CX" (só exibição). */
  packUnit?: string;
  /** Embalagem congelada na venda, ex.: "CX 20KG" (só exibição). */
  packaging?: string;
  /** Pedido digitado pelo vendedor: preço de tabela (com promoção automática) antes do desconto do vendedor. unitPrice é o líquido. */
  listPrice?: number;
  /** Pedido digitado pelo vendedor: desconto (%) dado no item; negativo = acréscimo. Ausente = preço de tabela. */
  discountPercent?: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string;
  items: OrderItem[];
  shippingAddress: Address;
  regionId?: string;
  paymentMethod: PaymentMethod;
  /** Só relevante pra paymentMethod "credit" — quantas parcelas o cliente escolheu no checkout. */
  installments?: number;
  subtotal: number;
  discount: number;
  shipping: number;
  total: number;
  status: OrderStatus;
  statusHistory: { status: OrderStatus; changedAt: string }[];
  tracking?: { code: string; carrier: string; url: string };
  createdAt: string;
  /** Registro em Supabase de cada ajuste feito na separação — quem mudou, quando, valor antes/depois. Complementa OrderItem.finalSubtotal (que só guarda o resultado atual). */
  itemAdjustments?: OrderItemAdjustment[];
  /** De onde veio: "loja" (o cliente comprou) ou "painel" (o vendedor digitou no Novo pedido). Pedidos antigos = "loja". */
  origin?: "loja" | "painel";
  /** Nome de quem digitou, quando origin = "painel" (gravado na hora, não muda se a pessoa for renomeada). */
  sellerName?: string;
  /** Observação do vendedor no pedido. */
  note?: string;
  /** Pedido de cliente bloqueado (título vencido) enviado com a configuração que permite: fica aguardando liberação do
   * financeiro e não avança para separação até ser liberado. */
  financialHold?: boolean;
  /** Motivos do bloqueio (vazio = liberado). */
  blockReasons?: OrderBlockReason[];
  /** Pagamento: pendente, confirmado pelo financeiro ou estornado. */
  paymentStatus?: OrderPaymentStatus;
  paymentConfirmedAt?: string;
  paymentConfirmedBy?: string;
  financialReleasedAt?: string;
  financialReleasedBy?: string;
  /** Liberação financeira: aguardando, liberado ou não liberado (pedido parado, com observação para o vendedor). */
  financialStatus?: "pending" | "released" | "rejected";
  /** Observação do financeiro (motivo de não liberar), que aparece para o vendedor. */
  financialNote?: string;
  /** Quem autorizou o preço (pedido que passou pelo bloqueio comercial). */
  commercialAuthorizedBy?: string;
  /** Área de vendas no momento do pedido (vendedor do cliente, supervisor e gerente). */
  salesRepId?: string;
  /** Pré-numeração do app do vendedor. */
  preNumber?: string;
  salesSupervisorId?: string;
  salesManagerId?: string;
}

// ---------- Força de vendas (Novo pedido digitado pelo vendedor) ----------

/** Produto na tabela do vendedor: listPrice = preço de tabela; promoPrice = preço com promoção automática, quando houver. */
export interface SalesProduct extends Product {
  listPrice: number;
  promoPrice?: number;
  /** Faixa de preço já resolvida pelo servidor (limite do produto ou, sem ele, o padrão da empresa). */
  priceLimits: SalesPriceLimits;
}

/** Faixa de preço do Novo pedido, em % sobre o preço de tabela (proteção de markup). 0/0 = preço travado. */
export interface SalesPriceLimits {
  maxDiscountPercent: number;
  maxSurchargePercent: number;
}

/** Configurações da força de vendas (Configurações -> Força de vendas). Só o administrador lê e altera. */
export interface SalesPricingSettings extends SalesPriceLimits {
  /** Cliente bloqueado (título vencido sem baixa): true = o vendedor envia e o pedido fica aguardando liberação do
   * financeiro; false = nem inicia o pedido ("Cliente bloqueado, favor contatar o financeiro"). */
  allowBlockedCustomerOrders: boolean;
}

// ---------- Contas a receber (títulos do cliente) ----------

/** Título a receber (boleto, duplicata, parcela) lançado no Full Commerce pelo financeiro. */
export interface Receivable {
  id: string;
  customerId: string;
  customerName?: string;
  orderId?: string;
  /** Nº do título/boleto/duplicata. */
  documentNumber: string;
  issueDate: string; // AAAA-MM-DD
  dueDate: string; // AAAA-MM-DD
  amount: number;
  /** Já teve baixa (pago)? */
  paid: boolean;
  paidAmount?: number;
  paidAt?: string; // AAAA-MM-DD
  paymentMethod?: string;
  note?: string;
  createdByName?: string;
  paidByName?: string;
  createdAt: string;
}

export interface ReceivableInput {
  customerId: string;
  documentNumber: string;
  issueDate?: string;
  dueDate: string;
  amount: number;
  orderId?: string;
  note?: string;
}

export interface ReceivablesSummary {
  /** Soma dos títulos sem baixa (vencidos ou não). */
  openTotal: number;
  openCount: number;
  /** Soma dos títulos sem baixa com vencimento antes de hoje. */
  overdueTotal: number;
  overdueCount: number;
  /** Dias de atraso do título vencido mais antigo (0 se nenhum). */
  maxDaysOverdue: number;
  /** Tem título vencido sem baixa = cliente bloqueado. */
  blocked: boolean;
}

/** Botão Sincronizar do app do vendedor: tudo da carteira numa chamada, pra guardar no aparelho e trabalhar sem sinal. */
export interface SalesSnapshot {
  syncedAt: string;
  customers: Customer[];
  products: SalesProduct[];
  orders: SalesOrder[];
  drafts: OrderDraft[];
  /** Pedidos deste vendedor que passaram pelo bloqueio comercial (aguardando, autorizados, não autorizados). */
  authorizations?: OrderAuthorization[];
  /** Por id do cliente. */
  finance: Record<string, CustomerFinance>;
  /** Últimos pedidos de cada cliente (aba Histórico da ficha), por id do cliente. */
  customerOrders: Record<string, Order[]>;
  /** Meta do mês de quem está logado (null = sem cadastro na Área de vendas ou sem meta). */
  goal?: SalesGoal | null;
  /** Cadastro de quem está logado na Área de vendas (cargo), pra o app montar as abas do modo supervisor/gerente. */
  me?: SalesMe | null;
}

/** Aba Financeiro da ficha do cliente (Novo pedido / app do vendedor). */
export interface CustomerFinance {
  receivables: Receivable[];
  summary: ReceivablesSummary;
  allowBlockedCustomerOrders: boolean;
}

export interface SalesOrderLine {
  productId: string;
  quantity: number;
  /** Desconto do vendedor no item, em % (negativo = acréscimo), dentro da faixa do produto (o servidor confere). */
  discountPercent: number;
  /** Preço unitário digitado pelo vendedor. Quando presente, vale ele (o % é só reflexo); precisa ficar dentro da faixa do produto. */
  unitPrice?: number;
  /** Preço de tabela que o vendedor via ao digitar (da última sincronização). Se a empresa mudou o preço, o pedido volta
   * com "preço divergente" pra ele rever, em vez de passar com preço desatualizado. */
  listPriceSeen?: number;
}

/** Status de retorno: uma divergência de item que fez o servidor recusar o pedido. */
export interface OrderIssue {
  productId: string;
  sku?: string;
  name: string;
  /** PRICE_CHANGED (preço da empresa mudou), PRICE_BELOW_MIN, PRICE_ABOVE_MAX, PRODUCT_NOT_FOUND, INVALID_QUANTITY, INVALID_PRICE. */
  code: string;
  /** Preço que o vendedor passou. */
  sentPrice?: number;
  /** Preço de tabela na empresa agora. */
  companyPrice?: number;
  minPrice?: number;
  maxPrice?: number;
  message: string;
}

/** Pedido na aba Pedidos do app do vendedor: o pedido com o nome do cliente (razão social, se houver). */
export interface SalesOrder extends Order {
  customerName?: string;
}

/** Conteúdo de um rascunho: tudo que o vendedor já preencheu, pra continuar depois de qualquer aparelho. */
export interface OrderDraftData {
  addressId?: string;
  paymentMethod?: PaymentMethod;
  installments?: number;
  note?: string;
  items: SalesOrderLine[];
  /** Pedido que voltou recusado (status de retorno): as divergências a corrigir antes de transmitir de novo. */
  returnIssues?: OrderIssue[];
  /** Pré-numeração dada ao Iniciar pedido (segue até virar pedido). */
  preNumber?: string;
  /** Motivo geral da recusa, quando não é de item (ex.: cliente bloqueado, pedido mínimo). */
  returnMessage?: string;
}

/** Bloqueio comercial: pedido do vendedor com preço fora da faixa ou divergente, aguardando o supervisor/gerente/diretor.
 * Ainda NÃO é pedido; autorizado vira pedido, não autorizado volta ao vendedor (rascunho com a observação). */
export interface OrderAuthorization {
  kind: "authorization";
  id: string;
  status: "pending" | "approved" | "rejected";
  customerId: string;
  customerName?: string;
  sellerAdminId: string;
  sellerName?: string;
  total: number;
  issues: OrderIssue[];
  /** Observação de quem decidiu (obrigatória quando não autoriza). */
  note?: string;
  decidedBy?: string;
  decidedAt?: string;
  /** Pedido criado ao autorizar. */
  orderId?: string;
  createdAt: string;
  paymentMethod?: PaymentMethod;
  installments?: number;
  orderNote?: string;
  items: { productId: string; sku?: string; name: string; quantity: number; unitPrice?: number; discountPercent?: number }[];
}

/** Tela Financeiro -> Liberação de pedidos: pedido retido com a situação financeira do cliente. */
export interface FinancialHoldOrder extends Order {
  customerName?: string;
  finance: Partial<CustomerFinance["summary"]>;
}

/** Área de vendas: gerente -> supervisor -> vendedor. Código sequencial por cargo, gerado pelo sistema. */
export type SalesRole = "vendedor" | "supervisor" | "gerente";

export interface SalesPerson {
  id: string;
  role: SalesRole;
  code: number;
  name: string;
  /** Superior: supervisor do vendedor, gerente do supervisor. */
  parentId?: string;
  /** Login da Equipe vinculado (opcional). */
  adminId?: string;
  /** Código no ERP (ex.: CODUSUR do WinThor), para integração. Opcional, não repete na empresa. */
  erpCode?: string;
  active: boolean;
  createdAt: string;
}

export interface SalesPersonInput {
  name: string;
  parentId?: string;
  adminId?: string | null;
  erpCode?: string | null;
  active?: boolean;
}

export interface OrderDraft {
  id: string;
  customerId: string;
  data: OrderDraftData;
  updatedAt: string;
}

export interface CreateAdminOrderInput {
  customerId: string;
  addressId: string;
  paymentMethod: PaymentMethod;
  installments?: number;
  note?: string;
  items: SalesOrderLine[];
  /** Rascunho que virou pedido: o servidor apaga. */
  draftId?: string;
  /** UUID gerado no aparelho (app do vendedor): reenviar o mesmo pedido não duplica — o servidor devolve o já gravado. */
  clientRequestId?: string;
  /** Pré-numeração do aparelho (dada ao Iniciar pedido). */
  preNumber?: string;
}

export interface OrderItemAdjustment {
  productId: string;
  productName: string;
  previousSubtotal: number;
  newSubtotal: number;
  adminName: string;
  changedAt: string;
}

// ---------- Orçamentos ----------
// Reaproveita a mesma noção de "pedido ainda não fechado" em vez de ser uma
// entidade totalmente separada — ver .claude/skills/ecommerce/references/orcamento-implementacao.md.
// Máquina de estados: requested -> quoted (vendedor respondeu com quotedTotal)
// -> accepted (cliente aceitou o preço) -> [confirma endereço, addressId
// preenchido] -> converted (convertedOrderId preenchido). rejected/expired são
// terminais alternativos, alcançáveis a partir de requested/quoted.
export type QuoteStatus = "requested" | "quoted" | "accepted" | "rejected" | "expired" | "converted";

export interface QuoteItem {
  productId: string;
  vendorId: string;
  name: string;
  sku: string;
  unitType: UnitType;
  /** Em embalagens quando packSize > 1. */
  quantity: number;
  /** Quantidade da embalagem congelada quando o orçamento foi criado (ver OrderItem.packSize). */
  packSize?: number;
  packUnit?: string;
  packaging?: string;
  /** Preço de tabela do produto no momento em que o orçamento foi criado — congelado, não muda se o preço do produto mudar depois. Ausente só deveria acontecer por dado legado. */
  referenceUnitPrice?: number;
}

export interface Quote {
  id: string;
  quoteNumber: string;
  customerId: string;
  status: QuoteStatus;
  /** Texto livre do cliente ao pedir o orçamento (ex: "preciso pra sexta-feira"). */
  note?: string;
  /** Preenchido pelo vendedor em PATCH /admin/quotes/:id — é o valor acordado com o cliente, vira o subtotal do pedido na conversão (ver convertQuoteToOrderInternal no backend), mesmo que diferente da soma dos referenceUnitPrice. */
  quotedTotal?: number;
  quotedAt?: string;
  /** Texto livre do vendedor ao responder (ex: motivo da recusa, condição do orçamento). */
  responseNote?: string;
  /** Endereço de entrega confirmado pelo cliente (POST /quotes/:id/address) — só preenchido a partir do status "accepted". */
  addressId?: string;
  /** Pedido gerado pela conversão (POST /quotes/:id/convert ou POST /admin/quotes/:id/convert) — presente só quando status === "converted"; também serve de trava contra conversão duplicada. */
  convertedOrderId?: string;
  createdAt: string;
  items: QuoteItem[];
}

export type PaymentStatus = "pending" | "approved" | "refused" | "refunded";

export interface Payment {
  id: string;
  orderId: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: number;
  installments: number;
  gatewayTransactionId?: string;
  paidAt?: string;
  pix?: { qrCode: string; copyPaste: string; expiresAt: string };
}

export type PromotionType = "percentage" | "fixed" | "freeShipping" | "coupon";

export interface Promotion {
  id: string;
  type: PromotionType;
  rules: {
    productIds?: string[];
    categoryIds?: string[];
    vendorId?: string;
    minOrderValue?: number;
  };
  value: number;
  isFeatured: boolean;
  startsAt: string;
  endsAt: string;
  couponCode?: string;
  maxUses?: number;
  currentUses: number;
}

export interface Banner {
  id: string;
  imageUrl: string;
  title?: string;
  linkUrl?: string;
  order: number;
  active: boolean;
}

export interface SiteFeatureBullet {
  icon: string;
  title: string;
  text: string;
}

export interface SiteCopy {
  /** Nome exibido no header quando não há logo, e no <title> das páginas. */
  storeName: string;
  heroTitle: string;
  /** Os 3 selos abaixo do título da home (ex: "Sem pedido mínimo"). */
  featureBullets: SiteFeatureBullet[];
}

export interface FooterLink {
  id: string;
  label: string;
  url: string;
}

export interface FooterSettings {
  /** Linha de rodapé com razão social/CNPJ/endereço — texto livre, o admin escreve como quiser. */
  legalText: string;
  supportEmail?: string;
  supportPhone?: string;
  /** Lista livre — o admin cadastra quantas formas de pagamento quiser (ex: "Cartão de crédito", "PIX", "Boleto"). */
  paymentMethods: string[];
  /** Coluna "Ajuda" do rodapé (ex: Política de Entrega → /politica-de-entrega). */
  helpLinks: FooterLink[];
  /** Uma rede social por linha — não fica preso a uma lista fixa de plataformas. */
  socialLinks: FooterLink[];
}

export interface StoreSettings {
  /** Cor base da marca (hex, ex: "#1d4ed8") — o front deriva os demais tons (50/100/500/700) a partir dela. */
  brandColor: string;
  logoUrl?: string;
  /** Carrossel de banners da home, em ordem. */
  banners: Banner[];
  /** Interruptor geral: se false, nenhum cupom/promoção aplica desconto no checkout, mesmo que a Promotion esteja ativa. */
  promotionsEnabled: boolean;
  /** Textos editáveis da home — dá autonomia pro admin trocar nome/frases sem depender de deploy. */
  siteCopy: SiteCopy;
  footer: FooterSettings;
  /** undefined/0 = sem pedido mínimo (regra padrão herdada do modelo Praso). Se definido, checkout bloqueia carrinho abaixo do valor. */
  minOrderValue?: number;
  /** Regra padrão herdada do Praso é `true`. Desligado, todo cliente paga `shippingCost`, CNPJ ou não. */
  freeShippingForCnpj: boolean;
  /** Frete cobrado quando não é grátis (CPF, ou CNPJ com freeShippingForCnpj desligado). */
  shippingCost: number;

  /** Chave Pix da loja (cpf/cnpj/email/telefone/aleatória) — gera o QR estático no checkout. Sem isso, PIX no checkout não mostra QR. */
  pixKey?: string;
  /** Nome do recebedor exibido no QR (máx. 25 caracteres pela especificação do Bacen — truncado se maior). */
  pixReceiverName?: string;
  /** Cidade do recebedor exibida no QR (máx. 15 caracteres). */
  pixReceiverCity?: string;

  /** Máximo de parcelas oferecidas no crédito. */
  maxInstallments: number;
  /** Parcelas com valor abaixo disso somem da lista de opções (evita "12x de R$ 0,80"). */
  minInstallmentValue: number;
  /** Até quantas parcelas saem sem juros — acima disso aplica monthlyInterestRate. 1x sempre disponível (é o "crédito rotativo"/à vista). */
  interestFreeInstallments: number;
  /** Taxa de juros ao mês (%) aplicada acima de interestFreeInstallments, via Tabela Price. */
  monthlyInterestRate: number;

  /** Filtro do admin: quais formas de pagamento aparecem pro consumidor escolher no checkout. Vazio/ausente = nenhuma (trava o checkout), então a UI sempre garante pelo menos uma marcada. */
  enabledPaymentMethods: PaymentMethod[];

  /** Desligado (padrão): depois que o pedido sai para entrega ou é entregue, a mercadoria já deixou o estoque e a nota fiscal já foi emitida — não dá mais pra ajustar quantidade. Ligar aqui libera o ajuste mesmo nesses status. */
  allowAdjustmentsAfterDispatch: boolean;
  /** Textos de mensagem de WhatsApp do admin (pedidos, orcamentos, perdidos). Vazio = usa o texto padrao. */
  whatsappTemplates?: Partial<Record<"pedidos" | "orcamentos" | "perdidos", string>>;

  // ---------- Atividades Automaticas ----------
  // Ver .claude/skills/ecommerce/references/atividades-automaticas-implementacao.md.
  // Gerado 1x/dia por ecommerce.gerar_atividades_automaticas() (pg_cron), nao por
  // uma Edge Function -- estes campos so configuram o que a funcao SQL le.

  /** Kill switch -- comeca desligado de proposito (nasce false ate a empresa configurar os prazos/atribuicao e ligar). */
  atividadeAutoAtivo: boolean;
  /** Dias sem pedido novo (a partir do ultimo pedido) pra considerar um cliente "inativo" (gatilho 2). */
  atividadeAutoClienteInativoDias: number;
  /** Dias desde o cadastro, sem nenhum pedido, pra considerar "cadastrado sem compra" (gatilho 3). */
  atividadeAutoCadastroSemCompraDias: number;
  /** Horario (HH:MM, Brasilia) em que a geracao automatica roda nos dias marcados. */
  atividadeAutoHorario: string;
  /** Dias da semana em que gera (1 = segunda ... 7 = domingo). */
  atividadeAutoDiasSemana: number[];
  /** Como resolver o responsavel (assignedToAdminId) de uma Activity criada automaticamente -- vale igualmente pros 3 gatilhos. */
  atividadeAutoModoAtribuicao: "manual" | "vendedor_vinculado" | "round_robin_todos" | "round_robin_subconjunto";
  /** Lista de AdminUser.id elegiveis pro rodizio quando o modo e "round_robin_subconjunto". Ignorado nos outros modos. */
  atividadeAutoSubconjuntoIds?: string[];

  /** App do vendedor: recursos que nascem desligados e cada empresa liga em Configurações -> App de vendas. */
  sellerApp: SellerAppFeatures;
  /** Versão mínima do app do vendedor: abaixo dela o app pede para atualizar ao abrir. Vazio = sem exigência. */
  sellerAppMinVersion?: string;
  /** De onde vem o saldo de estoque (Configurações -> Estoque). Padrão: controlado no próprio Full Commerce. */
  stockSource: StockSourceSettings;
}

/** Origem do saldo: controlado no Full (entrada, ajuste, venda), vindo do ERP por integração, ou de planilha enviada pelo cliente. */
export type StockSource = "full" | "erp" | "spreadsheet";
/** Sistemas de ERP previstos para a integração de estoque. "api" = API própria do cliente; "other" = outro (nome em erpName). */
export type StockErpSystem = "winthor" | "sankhya" | "protheus" | "omie" | "bling" | "api" | "other";

export interface StockSourceSettings {
  source: StockSource;
  erpSystem?: StockErpSystem;
  /** Nome do sistema quando erpSystem = "other". */
  erpName?: string;
  /** De quanto em quanto tempo o saldo é atualizado do ERP (minutos). */
  syncMinutes?: number;
}

/** Chaves do app do vendedor. Desligado = o card/atalho some do app. */
export interface SellerAppFeatures {
  /** Meta do mês (valor e positivação) cadastrada na Área de vendas. */
  goals: boolean;
  /** Comissão prevista (regra ainda a definir). */
  commission: boolean;
  /** Saldo de conta corrente / flex do vendedor (regra ainda a definir). */
  currentAccount: boolean;
  /** Mensagens da empresa para a equipe (regra ainda a definir). */
  messages: boolean;
  /** Modo supervisor no app: quem é supervisor na Área de vendas ganha a aba Autorizar (e Equipe, quando existir). */
  supervisorMode: boolean;
  /** Modo gerente no app: o mesmo do supervisor para quem é gerente. */
  managerMode: boolean;
  /** Supervisor/gerente que também vende pode alternar entre "minha equipe" e "minhas vendas" (próxima entrega). */
  leaderSellView: boolean;
  /** Supervisor/gerente pode digitar pedido no nome do vendedor do cliente (próxima entrega). */
  orderOnBehalf: boolean;
  /** Trava por aparelho: o app só acessa o servidor no celular ativado pelo link do cadastro do vendedor. */
  deviceLock: boolean;
  /** Localização da equipe: o app registra a posição ao abrir, sincronizar, enviar pedido e a cada 5 min aberto. */
  locationTracking: boolean;
}

/** De quem é o link/código de ativação (ex.: "1025 · Edimilson Nascimento"). */
export interface SellerIdentity {
  sellerCode: string;
  sellerName: string;
  companyName?: string;
}

/** Sinal do app (a cada abertura, sincronização, pedido e 5 min aberto). */
export interface SellerHeartbeat {
  appVersion: string;
  lastSyncAt?: string;
  deviceLabel?: string;
  lat?: number;
  lng?: number;
  accuracy?: number;
}

/** Portal de vendas -> Equipe em campo: uma linha por pessoa da equipe abaixo de quem vê. */
export interface FieldTeamMember {
  salesPersonId: string;
  role: "vendedor" | "supervisor" | "gerente";
  code: number;
  erpCode?: string;
  name: string;
  hasLogin: boolean;
  lastSeenAt?: string;
  lastSyncAt?: string;
  appVersion?: string;
  deviceLabel?: string;
  lat?: number;
  lng?: number;
  accuracy?: number;
  locatedAt?: string;
  todayOrders: number;
  todayTotal: number;
}

/** Situação deste aparelho no app do vendedor. not_needed = trava desligada (ou dono da empresa). */
export interface SellerDeviceState {
  lockOn: boolean;
  status: "ok" | "not_activated" | "revoked" | "not_needed";
}

export interface SellerDevice {
  id: string;
  label?: string;
  activatedAt: string;
  lastSeenAt?: string;
  revokedAt?: string;
  revokedReason?: string;
}

/** Cadastro do vendedor -> Acesso ao app. */
export interface SellerAccess {
  lockOn: boolean;
  device: SellerDevice | null;
  link: { createdAt: string; expiresAt: string } | null;
  history: SellerDevice[];
}

export interface SellerActivationLink {
  url: string;
  code: string;
  expiresAt: string;
}

/** Quem está logado no app, pela Área de vendas (null = sem cadastro lá). */
export interface SalesMe {
  salesPersonId: string;
  role: "vendedor" | "supervisor" | "gerente";
  name: string;
}

/** Meta do mês de um vendedor (Área de vendas -> Metas). Nasce zerada: 0 = sem meta. */
export interface SalesGoal {
  salesPersonId: string;
  /** "AAAA-MM". */
  month: string;
  /** Valor a vender no mês (R$). */
  targetValue: number;
  /** Clientes a positivar (com pelo menos 1 pedido) no mês. */
  targetPositivation: number;
}

// ---------- Gestão de Atividades ----------
// Quadro de reengajamento de clientes usado por vendedores/financeiro (login
// "staff", ver AdminPermissionKey "atividades") — cada empresa tem o próprio
// quadro, isolado das demais.

export type ActivityHealth = "green" | "amber" | "red";

/** Cliente do quadro de atividades — pode ser um cliente real (customerId preenchido) ou um lead que ainda não comprou (customerId ausente). */
export interface ActivityClient {
  id: string;
  customerId?: string;
  name: string;
  phone?: string;
  health: ActivityHealth;
  healthReason?: string;
  nextContactAt?: string;
  createdAt: string;
}

/** Lista configurável (Configurações) do que significa "concluído" num card — ex: "Convertido em venda", "Cobrança resolvida". */
export interface ActivityOutcome {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

export type ActivityColumn = "urgent" | "todo" | "doing" | "done";
export type ActivityPriority = "none" | "red" | "amber" | "blue";

/** Um card do quadro de atividades. cardNumber é sequencial por empresa, pra busca futura por número. */
export interface Activity {
  id: string;
  cardNumber: number;
  clientId: string;
  title: string;
  description?: string;
  column: ActivityColumn;
  priority: ActivityPriority;
  /** Ausente em cards gerados pela automacao (ver sourceType) -- sempre presente em cards criados manualmente pelo formulario. */
  createdByAdminId?: string;
  /** Ausente quando o modo de atribuicao da automacao e "manual" (ou "vendedor_vinculado" sem vendedor vinculado ao cliente) -- o card nasce sem responsavel e alguem da equipe assume depois. */
  assignedToAdminId?: string;
  /** Preenchido só quando column === "done" — exigido antes de mover pra Concluído. */
  outcomeId?: string;
  /** Data prevista pra resolver (opcional) — útil pra SAC/reclamações, onde o cliente quer saber se tem prazo. */
  expectedResolutionAt?: string;
  imageUrls: string[];
  createdAt: string;
  completedAt?: string;
  /** Presente so em cards criados por ecommerce.gerar_atividades_automaticas() (pg_cron) -- identifica qual dos 3 gatilhos gerou o card. Ausente = card criado manualmente. */
  sourceType?: "quote_stalled" | "customer_inactive" | "no_purchase";
  /** Junto com sourceType, aponta pra origem exata (quotes.id ou customers.id) -- usado pela propria funcao de geracao pra nao duplicar um card aberto pra mesma origem. */
  sourceRefId?: string;
}

/** Como sai o preço de uma unidade de venda num canal: fator × preço base, fator × base − %, ou preço próprio. */
export type SaleUnitPriceMode = "factor" | "discount" | "fixed";

/** Unidade de venda do produto (Produtos → Unidades e preços). O fator é quanto ela vale na unidade base do produto. */
export interface ProductSaleUnit {
  id: string;
  productId: string;
  /** Sigla: UN, PC, CX, FD, KG... */
  unit: string;
  factor: number;
  variableWeight: boolean;
  minQty: number;
  step: number;
  storeMode: SaleUnitPriceMode;
  storeDiscountPercent: number;
  storePrice?: number;
  sellerMode: SaleUnitPriceMode;
  sellerDiscountPercent: number;
  sellerPrice?: number;
  isDefault: boolean;
  active: boolean;
  sort: number;
}

export type ProductSaleUnitInput = Omit<ProductSaleUnit, "id" | "productId">;

