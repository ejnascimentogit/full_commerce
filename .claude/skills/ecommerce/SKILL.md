---
name: ecommerce
description: Regras de negócio, entidades de domínio, estrutura de pastas e contrato de API para este projeto de e-commerce full-commerce (loja web + app mobile do cliente + painel admin). Use esta skill sempre que for criar, alterar ou revisar qualquer parte deste projeto — páginas da loja, telas do app mobile, painel administrativo, componentes de produto/carrinho/pedido/pagamento/promoção, tipos compartilhados, ou o cliente de API — mesmo que o pedido não mencione "e-commerce" explicitamente (ex: "adiciona um campo no cadastro de produto", "cria a tela de checkout", "como fica o status do pedido quando sai pra entrega", "cria a tela de pedidos no app"). É a fonte de verdade sobre como o domínio deste projeto (cliente, produto, pedido, pagamento, promoção, entrega) deve ser modelado e nomeado, e sobre o contrato de API REST que o backend (construído separadamente pelo usuário) precisa implementar.
---

# E-commerce — regras do projeto

Este projeto é um **full-commerce B2B por atacado** (inspirado no modelo do [Praso](https://praso.com.br) — não precisa ficar igual, mas segue o mesmo modelo de negócio): loja web para o cliente final (storefront), **app mobile** que o cliente baixa para fazer pedidos, e painel administrativo interno (admin). O público é majoritariamente **empresas (CNPJ)** comprando em volume de **múltiplos fornecedores** dentro da mesma plataforma — não é uma loja de um vendedor só. O usuário constrói banco de dados e backend **separadamente** e conecta depois — por isso o contrato de API abaixo é a peça mais importante desta skill: é o que garante que loja, app e admin construídos agora encaixam sem retrabalho quando o backend chegar.

Características de negócio herdadas do modelo Praso (ver seções abaixo para detalhe): sem pedido mínimo, frete grátis para cliente CNPJ, entrega prometida em janela curta (ex: 24h) dentro de regiões de atendimento cadastradas, catálogo multi-fornecedor com vitrines por fornecedor, preço exibido por unidade/kg/caixa, vitrine de "Ofertas da Semana" em destaque na home.

## Stack e estrutura de pastas

Next.js + React (TypeScript) para storefront e admin. **React Native (Expo)** para o app mobile — mesma linguagem (TypeScript) e o mesmo formato de dados dos outros dois, então `types/` e `api-client/` são reaproveitados 100% sem reescrever nada; só a camada visual é nativa. Todos consumindo a mesma API REST. Monorepo com workspaces:

```
E-commerce/
├── apps/
│   ├── storefront/        # loja do cliente (web)
│   ├── mobile/              # app do cliente (React Native / Expo) — catálogo, carrinho, pedidos, rastreio
│   └── admin/              # painel administrativo (web)
├── packages/
│   ├── types/               # tipos TS compartilhados (Product, Order, Customer, Payment...)
│   ├── api-client/          # cliente HTTP tipado — ver "Camada de API" abaixo — usado pelos 3 apps
│   └── ui/                  # componentes visuais compartilhados — só entre storefront e admin (web/DOM)
└── docs/
    └── api-contract.md      # contrato REST completo (espelha references/api-contract.md desta skill)
```

Motivo do monorepo: produto, pedido, cliente etc. são os mesmos conceitos nos três apps — compartilhar `types/` e `api-client/` evita que storefront, mobile e admin divirjam sobre o formato dos dados ou dupliquem a lógica de chamada de API.

**Importante sobre `packages/ui`:** componentes React web (DOM/HTML) não rodam em React Native — `ui/` é compartilhado apenas entre `storefront` e `admin`. O app `mobile` tem seus próprios componentes visuais (View/Text/etc. do React Native), mas consome os mesmos `types/` e `api-client/`, então a lógica de negócio (cálculo de carrinho, formatação de status de pedido, validação de cupom) deve morar em funções puras dentro de `packages/api-client` ou um `packages/domain` novo — nunca dentro de um componente web — exatamente para poder ser chamada tanto do storefront quanto do app.

### Camada de API — mock agora, real depois

Como o backend ainda não existe, `packages/api-client` deve expor uma **interface** (ex: `getProducts()`, `createOrder()`, `getOrderStatus()`) com duas implementações:
- `mock/` — dados fake em memória/JSON, usada em desenvolvimento agora.
- `rest/` — chamadas HTTP reais ao contrato definido em `references/api-contract.md`.

A troca entre as duas é por variável de ambiente (`NEXT_PUBLIC_API_MODE=mock|rest`). Isso permite construir e demonstrar a loja inteira hoje, e no dia em que o usuário passar a conexão do backend, é só trocar a implementação — nenhum componente de UI deve saber se está falando com mock ou API real.

**Regra crítica do modo mock — páginas de dados precisam ser Client Components.** `mock/` persiste tudo em `localStorage`, que só existe no navegador. Uma página Next.js que é Server Component roda no processo Node durante o build/request e **não enxerga o `localStorage`** — ela sempre vê os dados de seed estáticos, nunca uma criação/edição feita pelo admin ou pelo próprio cliente (pedido criado no checkout, produto criado no admin, cor da marca alterada em Configurações). Por isso, toda página do storefront/admin que lê dados do `apiClient` em modo mock precisa ser `"use client"` e buscar no `useEffect` — é assim que `app/page.tsx`, `app/catalogo`, `app/produto/[id]`, `app/carrinho`, `app/checkout`, `app/conta*` e `app/pedido/[id]` estão implementadas hoje. Isso deixa de ser necessário quando o modo `rest` estiver ativo (o backend real é acessível tanto do Node quanto do navegador) — mas até lá, um novo Server Component que chama `apiClient` é bug garantido (dado que nunca atualiza). Note também que `apps/storefront` e `apps/admin` rodam em origens diferentes (portas diferentes em dev), então o `localStorage` de um nunca é visto pelo outro — cada app "seed" seus próprios dados iniciais; isso só se resolve de verdade com o backend compartilhado.

## Entidades de domínio

Definições em `packages/types`. Nomes de campos em `camelCase` (payload JSON), IDs como `string` (UUID).

- **Customer**: `id, name, email, documentType (cpf|cnpj), document, businessName?, phone, addresses[], regionId?, createdAt, status`. `document` guarda o CPF ou CNPJ conforme `documentType` (validado por dígito verificador real, não só contagem de caracteres) — `businessName` (razão social) só se aplica a `cnpj`. Um cliente pode ter vários `Address`, um marcado `isDefault`. `regionId` **não é escolhido no cadastro** — é resolvido automaticamente casando o `neighborhood` (bairro) do endereço contra as zonas cadastradas pelo admin (ver **Regiões de entrega / roteirização** abaixo); fica `undefined` se o bairro não estiver em nenhuma zona ainda.
- **Vendor** (fornecedor): `id, name, cnpj, logoUrl?, description?, active, isFeatured`. Cada fornecedor cadastrado na plataforma vende seus próprios produtos dentro da mesma loja — é o equivalente às vitrines "Produtos - Fornecedor X" do Praso. `isFeatured` controla se o fornecedor ganha uma seção própria em destaque na home.
- **Product**: `id, vendorId, name, description, sku, customerReferenceCode?, categoryId, brand, photos[], unitType (un|kg|cx), basePrice, salePrice?, boxQuantity?, isVariableWeight, avgWeight?, isSeasonal?, stock, variants[], status, weight, dimensions`. `sku` **nunca é digitado pelo admin** — ver **Código do produto (SKU)** abaixo. `customerReferenceCode` (opcional, texto livre) é o código que o próprio cliente já usa pra esse produto no ERP dele; não pode repetir dentro da empresa. `photos` é array ordenado de URLs com uma marcada como capa. `unitType` define como o preço é exibido (`R$/kg`, `R$/un`, `R$/cx`); quando `unitType = "cx"`, `boxQuantity` guarda quantas unidades tem a caixa. `isVariableWeight` marca itens tipo carnes/queijos vendidos por peça mas precificados por kg (`avgWeight` é o peso aproximado exibido, o preço final pode ser ajustado no fornecimento — ver **Preço variável por peso** abaixo). `isSeasonal` é curadoria manual do admin — alimenta a vitrine "Produtos Sazonais" da home (diferente de "mais vendidos", que é calculado dos pedidos, não marcado à mão). `variants[]` (ex: tamanho/cor) cada uma com seu próprio `sku`, `stock` e `priceOverride?` opcional.
- **StoreSettings**: `brandColor, logoUrl?, banners: Banner[], promotionsEnabled, siteCopy, footer, minOrderValue?, freeShippingForCnpj, shippingCost`. Configuração global da loja, editada em **Configurações** no admin — nada aqui é fixo no código, tudo pode ser ajustado pelo dono da loja sem deploy. `brandColor` é uma única cor hex (com atalhos de paleta pré-definida na UI) — os tons claro/hover são derivados automaticamente (`deriveBrandPalette`). `Banner` (`id, imageUrl, title?, linkUrl?, order, active`) alimenta o carrossel da home. `promotionsEnabled` é o freio geral de cupons. `siteCopy` (`storeName, heroTitle, featureBullets[]`) são os textos editáveis da home. `footer` (`legalText, supportEmail?, supportPhone?, paymentMethods: string[], helpLinks: FooterLink[], socialLinks: FooterLink[]`) — `FooterLink` é `{id, label, url}`, tudo listas livres (o admin cadastra quantas formas de pagamento/links/redes quiser, não é uma lista fixa). `minOrderValue` (undefined = sem mínimo) e `freeShippingForCnpj`/`shippingCost` **substituem** as regras antes fixas "sem pedido mínimo" e "frete grátis para CNPJ" do modelo Praso — viraram só o *valor padrão* dessas configurações, não uma regra hardcoded; `calculateShipping(customer, settings)` e a checagem de `minOrderValue` em `createOrder` sempre leem do `StoreSettings` atual.
- **Category** (departamento): `id, name, slug, icon?, parentCategoryId?` — hierárquica, para permitir subcategorias. CRUD só por `platformAdmin` (tela **Departamentos**) — é estrutura global do catálogo, não por fornecedor.
- **DeliveryRegion**: `id, name, active, cutoffTime, estimatedDeliveryHours, neighborhoods[]`. É a unidade de **roteirização**: o admin (`platformAdmin`) cadastra a zona e a lista de bairros que ela cobre (comparação case-insensitive); não existe seleção de região pelo cliente. `cutoffTime` é o horário limite do dia para o pedido entrar na janela de entrega seguinte.
- **PaymentTerm** (condição de pagamento): forma (`card | pix | boleto`), parcelamento (`installments: { count, hasInterest, interestRate? }[]`), desconto à vista.
- **Cart**: `id, customerId?` (nulo para visitante, usar `sessionId`), `items[]` (`productId, variantId?, quantity, unitPriceAtAdd`), `couponCode?`, `updatedAt`. Sem regra de valor mínimo — carrinho pode ser fechado com qualquer valor (ver **Sem pedido mínimo e frete** abaixo).
- **Order**: ver seção **Pedido e espelho do pedido** abaixo — é a entidade mais sensível do domínio.
- **Payment**: `id, orderId, method, status, amount, installments, gatewayTransactionId, paidAt?, pix?: { qrCode, copyPaste, expiresAt }`.
- **Promotion**: `id, type (percentage|fixed|freeShipping|coupon), rules { productIds?, categoryIds?, vendorId?, minOrderValue? }, isFeatured, startsAt, endsAt, couponCode?, maxUses?, currentUses`. `isFeatured` marca promoções que entram na vitrine "Ofertas da Semana" da home.

### Sem pedido mínimo e frete grátis para CNPJ

Duas regras de negócio explícitas herdadas do modelo Praso: (1) o checkout **nunca bloqueia por valor mínimo de carrinho**; (2) o frete é calculado como `0` sempre que `customer.documentType === "cnpj"` — clientes CPF podem ter frete cobrado normalmente. Essa lógica de frete deve morar como função pura em `packages/api-client` (ou `packages/domain`), não espalhada em componente de UI, porque é usada tanto no resumo do carrinho quanto na confirmação do checkout nos três apps.

### Preço variável por peso

Itens como carnes e queijos são vendidos "por peça" mas o preço de tabela é por kg (`isVariableWeight: true`). No carrinho e no checkout, o subtotal desse item é uma **estimativa** baseada em `avgWeight × pricePerKg`. Isso significa que, diferente do restante do pedido, o valor final desses itens pode ser ajustado pelo fornecedor após a separação (peso real pesado no fornecimento) — o espelho do pedido deve guardar tanto o `estimatedSubtotal` quanto, depois de ajustado, um `finalSubtotal?`. Trate isso como uma exceção documentada à regra geral de "preço do pedido nunca muda depois de criado" (seção seguinte).

### Código do produto (SKU) — sempre gerado pelo sistema

`Product.sku` **nunca é um campo digitável pelo admin**, nem na criação nem na edição — é gerado uma única vez pelo backend e fica fixo depois. A regra é `{número da empresa}{sequencial de 5 dígitos}`: a empresa 1 (fullcommerce) numera seus produtos `100001, 100002, 100003...`; a empresa 2 (o próximo cliente da plataforma) numera os dela `200001, 200002...`; e assim por diante. Cada `Company` tem um `companyNumber` (atribuído na criação da empresa, sequencial: 1, 2, 3...) e um contador próprio de produto — no backend real isso é a função `next_product_code(company_id)` em Postgres, que incrementa o contador da empresa e monta o código.

**Por quê**: antes o admin digitava o SKU livremente, e isso abria a possibilidade real de colar/digitar por engano o código de outro produto (o mesmo risco existia pro `customerReferenceCode`). Gerando pelo sistema, o SKU nunca colide — nem dentro da mesma empresa, nem entre empresas diferentes da plataforma. `customerReferenceCode` continua sendo digitado pelo admin (é o código que o *cliente* usa no ERP dele, não tem como o sistema adivinhar), mas tem uma constraint de unicidade por empresa — tentar salvar um código já usado por outro produto retorna `422 DUPLICATE_REFERENCE_CODE`.

Ao implementar cadastro/edição de produto em qualquer camada (mock, REST, UI), nunca aceitar `sku` como input editável — só exibir o valor já existente (ou "gerado automaticamente" antes de salvar, na criação).

### Gestão de Atividades — quadro de reengajamento de clientes

Módulo (`/atividades` no admin, tela restrita à permissão `atividades`) usado por vendedores/financeiro de cada empresa pra reengajar clientes que pararam de comprar e registrar contatos. Depende do sistema de permissões por usuário/aba (ver **Painel admin** abaixo) — não existe sem ele.

- **ActivityClient**: `id, customerId?, name, phone?, health (green|amber|red), healthReason?, nextContactAt?`. `customerId` é **opcional** — quando preenchido, é um cliente real (linkado à tabela `customers`); quando ausente, é um lead que ainda não comprou, cadastrado na hora pelo vendedor. `health` é o indicador RAG de saúde do relacionamento, editável manualmente.
- **Activity** (o card do kanban): `id, cardNumber, clientId, title, description?, column (urgent|todo|doing|done), priority, createdByAdminId, assignedToAdminId, outcomeId?, imageUrls[], completedAt?`. `cardNumber` é sequencial **por empresa** (mesmo padrão de `orderNumber`/`code` — RPC `next_activity_number`), pra permitir busca futura por número. Mover um card pra coluna `done` **exige** escolher um `outcomeId` antes — não é só uma checagem visual, o backend recusa (`422 OUTCOME_REQUIRED`) se faltar.
- **ActivityOutcome**: `id, name, sortOrder, active`. Lista configurável por empresa (Configurações → Status de conclusão de atividades) do que significa "concluído" — ex: "Convertido em venda", "Cobrança resolvida". Serve tanto vendedor quanto financeiro, sem categoria fixa.
- **Histórico do cliente é derivado, não uma tabela própria**: o painel de cada `ActivityClient` mostra as `Activity` com `column = "done"` e `clientId` igual, ordenadas por `completedAt` — nunca duplicar isso numa tabela de histórico separada.
- **Hierarquia de visibilidade** (quem vê o card de quem): todo `staff` tem um `sectorId` (setor — Financeiro, Televendas etc., cadastrado em Configurações → Equipe) e dois níveis independentes, `isSupervisor` e `isManager`. Regra, do mais restrito ao mais amplo: usuário comum só vê as próprias atividades; `isSupervisor` vê todas as do próprio setor; um `StaffSector.seesAll = true` (ex: Diretoria) ou `isManager = true` em qualquer pessoa (mesmo fora de um setor "vê tudo") faz ela enxergar atividades de **todos** os setores. `isManager` é concedido pessoa a pessoa, não depende de setor — por isso a checagem vem antes do `sectorId` no backend (`visibleAssigneeIds` em `supabase/functions/api/index.ts`). Enforcement é no backend (`GET /admin/activities`), não só escondido no frontend.
- **Painel de desempenho** (`/atividades/desempenho`) agrega, client-side, as atividades concluídas por `assignedToAdminId` e por `outcomeId` — mesmo padrão de agregação já usado em Financeiro (sem endpoint de agregação dedicado no backend).

### Pedido e espelho do pedido (regra crítica)

O **Order** nunca referencia `Product` ao vivo — ele guarda uma **cópia congelada** dos itens no momento da compra (`orderItems[]` com `productId, vendorId, name, sku, unitType, unitPrice, quantity, subtotal` copiados, não recalculados). Isso é o "espelho do pedido": preço e nome do produto podem mudar depois na tabela `Product`, mas o pedido histórico tem que continuar mostrando exatamente o que o cliente comprou e pagou. Qualquer tela ou endpoint de pedido usa esses dados congelados, nunca faz join/lookup no catálogo atual. `vendorId` fica no item (não no pedido) porque um único pedido pode reunir produtos de vários fornecedores — a plataforma centraliza a separação e entrega (assim como o Praso entrega tudo junto independente do fornecedor de origem), então isso não vira "sub-pedidos" separados, é só informação para o admin saber de quem repassar a comissão/pagamento.

```
Order {
  id, orderNumber, customerId,
  items: OrderItem[],          // espelho, imutável após criação (exceto ajuste de peso, ver acima)
  shippingAddress, regionId,
  paymentMethod, paymentTerm,
  subtotal, discount, shipping, total,   // shipping = 0 se customer.documentType === "cnpj"
  status: OrderStatus,
  statusHistory: { status, changedAt }[],
  tracking?: { code, carrier, url },
  createdAt
}
```

## Fluxo de status do pedido

Fluxo operacional (mesmo vocabulário do ERP), com Cancelado possível em qualquer ponto antes de Entregue:

```
BLOCKED (Bloqueado) → RELEASED (Liberado) → ASSEMBLED (Montado) → INVOICED (Faturado) → OUT_FOR_DELIVERY (Em entrega) → DELIVERED (Entregue)
                                                                                                   ↘ CANCELLED
```

- **Pagamento NÃO é status.** Fica em `paymentStatus` (`pending | confirmed | refunded`), atestado pelo financeiro (permissão `financeiro.titulos`, endpoint `POST /admin/orders/:id/payment-confirm`).
- `BLOCKED` sempre tem motivo(s) em `blockReasons`: `financeiro` (título vencido; libera em Financeiro → Liberação), `pagamento` (loja/app do cliente com PIX ou cartão até o pagamento ser confirmado), `estoque` (item acima do estoque; "estoque conferido" em `POST /admin/orders/:id/release-block`), `cadastro`. Sem motivo nenhum, vira `RELEASED` automaticamente (`releaseBlockReason` / `releaseOrderReason`).
- Situação inicial: `initialOrderState` (packages/api-client/src/domain.ts) = `orderInitialState` (servidor). Pedido do vendedor não bloqueia por pagamento.
- Avanço manual no painel: um passo por vez (`nextOrderStatus`); o servidor recusa pular passo ou avançar Bloqueado.
- `INVOICED` hoje é marcado à mão; emissão de NF (Sefaz/ERP) ainda vai ser definida.
- Cliente (loja/app) vê `customerOrderStatusLabel`: Bloqueado aparece como "Em análise" ou "Aguardando pagamento", sem expor motivo interno.
- Status antigos (`PENDING, AWAITING_PAYMENT, PAID, PREPARING, REFUNDED`) só existem na migração (`LEGACY_ORDER_STATUS`).

Toda mudança de status grava uma entrada em `statusHistory` — é isso que alimenta o **painel de pedidos para entrega** (visão interna), a **página de acompanhamento no storefront** e a **tela de acompanhamento no app mobile** (as duas últimas são a mesma visão externa, só em plataformas diferentes) — todas devem ler da mesma fonte, nunca duplicar lógica de status.

No app mobile, o avanço de status (principalmente `OUT_FOR_DELIVERY` e `DELIVERED`) deve disparar **push notification** para o cliente — é o principal motivo de alguém preferir o app à loja web para acompanhar o pedido. O envio da notificação é responsabilidade do backend (guarda o `pushToken` do dispositivo no `Customer` e dispara ao mudar o status), o app só precisa registrar o token no login e tratar a notificação recebida.

## Pagamento (cartão e PIX) — regra de segurança

Cartão e PIX são processados por um gateway/PSP conectado ao banco (ex: Mercado Pago, Pagar.me, Stripe, Cielo — o usuário define qual ao montar o backend). Regra não-negociável: **o frontend nunca fala direto com o gateway usando a chave secreta, e nunca guarda número de cartão**. O fluxo correto:

1. Storefront tokeniza o cartão no navegador com o SDK público do gateway (chave pública) **ou** simplesmente envia os dados ao backend do usuário, que por sua vez fala com o gateway usando a chave secreta.
2. O backend do usuário expõe `POST /api/payments` (ver contrato) — é esse endpoint que o storefront chama, nunca o gateway diretamente.
3. PIX: backend devolve `qrCode` + `copyPaste` + `expiresAt`; o frontend só exibe e faz polling/websocket em `GET /api/payments/:id` até status mudar para `approved`.
4. **Extrato de pagamento** é uma listagem read-only de `Payment` no admin, com filtro por período/status — não recalcula nada, só exibe o que o backend registrou.

## Promoções e alteração de preço

- Alterar `basePrice`/`salePrice` de um produto **não** deve alterar pedidos já feitos (ver espelho do pedido acima).
- Promoções (`Promotion`) são aplicadas no carrinho/checkout, não gravadas permanentemente no produto — o produto mantém seu preço "de tabela"; o desconto é calculado em tempo de carrinho.
- Cupom (`couponCode`) é validado contra `Promotion.rules` e `maxUses` no momento de aplicar no carrinho, e **revalidado no backend ao criar o `Order`** (nunca confia só no desconto calculado no cliente) — implementado como funções puras (`findPromotionByCoupon`, `calculatePromotionDiscount`, `isPromotionActive`) em `packages/api-client/domain.ts`, reutilizáveis pelo checkout do storefront/mobile e pelo backend real depois.
- Todo cupom passa primeiro pelo freio `StoreSettings.promotionsEnabled` — se desligado, `getPromotionByCoupon` sempre retorna `null` e `createOrder` ignora qualquer `couponCode` enviado, mesmo que a promoção em si esteja com vigência ativa.
- `Promotion.type === "freeShipping"` não gera desconto em R$ (não mexe em `subtotal`) — zera o `shipping` diretamente (`calculateOrderTotals(..., { freeShippingOverride: true })`).

## Painel admin — três papéis, mesma base de código

Por ser multi-fornecedor, `apps/admin` tem visões controladas por `role` no usuário logado (`platformAdmin` | `vendorAdmin` | `staff`), não apps separados — a maior parte da UI (lista de produtos, lista de pedidos) é a mesma tela, só filtrada/restrita conforme o papel:

- **Platform Admin** (a plataforma / você): enxerga tudo — **Fornecedores** (cadastro, ativação, destaque na home), **Roteirização** (cadastra as zonas de entrega e os bairros que cada uma cobre — é isso que resolve o `regionId` de cada cliente), **Departamentos** (CRUD de `Category`, único dono é a plataforma), **Pedidos** de todos os fornecedores, **Painel de Entregas** (view filtrada por `PREPARING`/`OUT_FOR_DELIVERY`, é quem executa a entrega física), **Promoções/Cupons** (globais — `vendorAdmin` também acessa essa tela, mas só cria/vê as com `rules.vendorId` igual ao próprio), **Clientes**, **Financeiro** (extrato de pagamentos e repasse por fornecedor), **Configurações** (cor de marca, logo, banners/carrossel da home, freio geral de promoções, textos editáveis da home, equipe, status de atividades), **Empresas** (se `isPlatformOwner`), **Atividades**.
- **Vendor Admin** (cada fornecedor): só vê o que é `vendorId === próprio` — **Produtos** (CRUD, upload de fotos, preço, estoque, variantes), **Pedidos** (só os itens que são dele, sem poder mudar status de entrega — isso é da plataforma), **Promoções** próprias.
- **Staff** (login de equipe — vendedor, financeiro etc., ver `AdminUser.permissions`): só acessa as abas explicitamente marcadas pelo `platformAdmin` da própria empresa, dentre `produtos, pedidos, clientes, financeiro, promocoes, departamentos, fornecedores, atividades`. **Empresas e Configurações nunca são concedíveis** a esse papel, sem exceção — nem via checkbox nem editando o array direto no banco, o backend (`requirePermission`) recusa. Criado em Configurações → Equipe, cada `staff` loga com a própria conta (não é nome digitado num campo) — é assim que o sistema sabe quem fez cada ação (ex: quem atendeu um card de **Atividades**).

Todo endpoint `admin/*` do contrato de API deve aceitar essa distinção — filtrar por `vendorId` do token quando o papel for `vendorAdmin`, e checar `requirePermission` quando o papel for `staff`, é responsabilidade do backend, não do frontend.

O dono da loja cria sua própria conta `platformAdmin` em `/criar-conta` no admin (autocadastro, igual ao cadastro do cliente na loja) — não depende das contas demo do seed. Num backend real isso deve virar convite/setup único (não autocadastro aberto para sempre), mas nesta fase de mock fica simples de propósito.

## Storefront e App Mobile — seções esperadas

`apps/storefront` e `apps/mobile` cobrem exatamente as mesmas telas voltadas ao cliente — só muda a forma (web vs. nativo): Cadastro (nome, documento com validação de dígito verificador, e-mail, senha, **endereço com autopreenchimento por CEP** — consulta um serviço de CEP público e preenche rua/bairro/cidade/estado, cliente só digita número/complemento; a região de entrega é resolvida depois, automaticamente, pelo bairro — não existe seletor de região), Home (com vitrine "Ofertas da Semana" a partir de `Promotion.isFeatured` e vitrines por fornecedor a partir de `Vendor.isFeatured`), Catálogo/busca, Página de produto, Carrinho, Checkout (endereço → forma de pagamento → condição de pagamento → confirmação), Minha Conta (dados cadastrais incluindo CPF/CNPJ, endereços, histórico de pedidos), Acompanhamento de Pedido (timeline lendo `statusHistory`). No app, soma ainda: onboarding/login simplificado (o app deve lembrar a sessão do cliente, sem pedir login toda hora), e permissão de push notification pedida logo após o primeiro login.

## Tipos de e-commerce (multi-tenant) — `wholesale` vs `televendas`

Tudo neste documento até aqui descreve o modelo **`wholesale`** (atacado B2B multi-fornecedor, inspirado no Praso) — é o padrão implícito de toda `Company` cadastrada até agora (fullcommerce, EGR ATACADISTA). A plataforma é multi-tenant: cada `Company` tem seus próprios produtos, clientes e configurações, totalmente isolados das outras (tela **Empresas**, só `platformOwner` vê).

Existe um segundo tipo, **`televendas`** — varejo B2C por telemarketing com crediário próprio (primeira empresa desse tipo: Almir Móveis e Eletro) — escolhido no campo `Company.ecommerceType` na criação da empresa. Esse campo liga/desliga telas do admin e troca o layout do storefront **sem alterar nada do comportamento `wholesale` já existente** — toda mudança é aditiva (campo novo com default `wholesale`, telas novas condicionadas ao tipo). Especificação completa em [references/televendas.md](references/televendas.md) — consulte antes de mexer em `Company`, `PaymentTerm`, `Cart` ou no menu do admin (`AdminShell.tsx`).

## Contrato de API REST

O contrato completo de endpoints (produtos, clientes, carrinho, pedidos, pagamentos, promoções) está em [references/api-contract.md](references/api-contract.md) — consulte antes de implementar qualquer chamada em `packages/api-client/rest`, e mantenha esse arquivo como a especificação que o usuário vai seguir ao construir o backend.

## Convenções de nomenclatura

- Rotas de URL (Next.js): `kebab-case` (`/minha-conta/pedidos`).
- Variáveis, funções, campos de payload JSON: `camelCase`.
- Componentes React: `PascalCase`.
- Enums de status (`OrderStatus`, `PaymentStatus`): `UPPER_SNAKE_CASE` como valor de string (ex: `"OUT_FOR_DELIVERY"`), para bater com o que a maioria dos backends (Node, Java, Python) usa por padrão em enums.
- IDs: sempre `string` (UUID), nunca assumir inteiro auto-incremento — o backend do usuário pode usar qualquer estratégia.
