# Full-Commerce — Documentação do Projeto

E-commerce B2B por atacado (inspirado no modelo do [Praso](https://praso.com.br)), multi-fornecedor, com loja, painel administrativo e o modelo pronto para app mobile depois. Este documento resume tudo que foi construído até agora, como rodar, e o que ainda falta.

> Para as regras de negócio detalhadas e o contrato de API que o backend real deve seguir, veja [`.claude/skills/ecommerce/SKILL.md`](.claude/skills/ecommerce/SKILL.md) e [`references/api-contract.md`](.claude/skills/ecommerce/references/api-contract.md) — esses arquivos são a fonte de verdade técnica; este documento é a visão geral para humanos.

## Estado atual (importante)

**Os apps publicados (loja e admin) já rodam com o backend real** — banco de dados de verdade, não mais mock. `NEXT_PUBLIC_API_MODE=rest` está configurado nas duas Workers do Cloudflare.

- **Autenticação**: Supabase Auth (senha com hash de verdade) para clientes e admins
- **Banco**: Postgres, schema `ecommerce` do projeto Supabase `admfullcontrolefinanceiro` (separado do schema `public`, que é do financeiro)
- **Arquivos**: Supabase Storage para fotos de produto e logo
- **API**: Supabase Edge Function (`supabase/functions/api/index.ts`) implementando o contrato de [`api-contract.md`](.claude/skills/ecommerce/references/api-contract.md) — catálogo, autenticação, pedidos, orçamentos, gestão do admin
- **URL da API**: `https://ijruithwgvxdqhatgwqd.supabase.co/functions/v1`

Testado de ponta a ponta na interface real (cadastro de cliente, login automático, persistência no banco) em 2026-08-23.

**Catálogo vazio por enquanto**: como o banco real começou do zero, não há produtos/categorias/fornecedores cadastrados ainda — os que apareciam antes eram só dados de exemplo do modo mock (que continua existindo em `packages/api-client/src/mock`, usado só em desenvolvimento local se `NEXT_PUBLIC_API_MODE` não estiver definido). Cadastre produtos pelo admin para a loja mostrar algo.

**Modo mock (para desenvolvimento local)**: rodando localmente sem definir `NEXT_PUBLIC_API_MODE=rest`, os apps voltam a usar `localStorage` — útil para testar sem depender de internet/Supabase. Nesse modo, cada navegador/dispositivo tem seu próprio `localStorage` isolado (uma conta criada no celular não aparece no computador).

## Estrutura do repositório

```
E-commerce/
├── apps/
│   ├── storefront/     # loja do cliente (Next.js) — porta 3000
│   └── admin/           # painel administrativo (Next.js) — porta 3001
├── packages/
│   ├── types/            # tipos TypeScript compartilhados (Product, Order, Customer, StoreSettings...)
│   └── api-client/        # regras de negócio + camada de dados (mock hoje, REST depois)
├── .claude/skills/ecommerce/   # regras de negócio e contrato de API para quem for programar aqui
└── DOCUMENTACAO.md              # este arquivo
```

## Como rodar localmente

```bash
npm install
npm run dev:storefront   # loja em http://localhost:3000
npm run dev:admin        # admin em http://localhost:3001
```

## Deploy

Loja e admin publicados no **Cloudflare Workers** via adapter OpenNext (`wrangler.jsonc` + scripts `cf:build`/`cf:deploy` em cada app), ambos com deploy automático a cada push no branch `main` do repositório `full_commerce`:

- Loja: https://fullcommerce-storefront.ejnascimento1.workers.dev
- Admin: https://fullcommerce-admin.ejnascimento1.workers.dev

Observability (Logs + Traces) ativado nos dois Workers para acompanhar erros em produção.

## Testes e CI

O projeto tem testes unitários (**Vitest**) para as regras de negócio puras de `packages/api-client` — frete (`calculateShipping`, `calculateOrderTotals`, roteirização por bairro), cupom/promoção (`isPromotionActive`, `findPromotionByCoupon`, `calculatePromotionDiscount`), CEP (`formatCep`, `lookupCep`) e validação de CPF/CNPJ (`isValidCPF`, `isValidCNPJ`, formatação) — em `packages/api-client/src/*.test.ts`.

```bash
npm run test   # roda a suíte inteira (raiz do monorepo)
```

Um workflow de **GitHub Actions** (`.github/workflows/ci.yml`) roda automaticamente em todo `push` e `pull request` para a branch `main`: instala as dependências (`npm ci`), roda os testes (`npm run test`), o typecheck (`tsc --noEmit`) de `apps/admin` e `apps/storefront`, e o `next build` dos dois apps (funciona sem nenhum segredo real porque, sem `NEXT_PUBLIC_API_MODE=rest` definido, os apps usam o modo mock — ver "Estado atual" acima).

**Regra a manter**: toda nova função de regra de negócio pura (validação, cálculo, etc.) adicionada em `packages/api-client` deve vir acompanhada do teste unitário correspondente. O CI precisa estar verde antes de mergear na `main`.

## Contas de acesso

**Nos sites publicados** (backend real) — não existem contas prontas: crie a sua em **"Criar conta de administrador"** (admin) ou **"Criar uma conta"** (loja). Os dados ficam salvos de verdade no Supabase, acessíveis de qualquer navegador/dispositivo.

**Rodando local em modo mock** (sem `NEXT_PUBLIC_API_MODE=rest`) — contas demo disponíveis:

| App | E-mail | Senha |
|---|---|---|
| Admin — Plataforma | `admin@plataforma.com` | `admin123` |
| Admin — Fornecedor (Seara) | `fornecedor@seara.com` | `vendor123` |
| Admin — Fornecedor (Brilux) | `fornecedor@brilux.com` | `vendor123` |
| Loja | `compras@saborecia.com.br` | `demo123` |

## O que já está pronto

### Loja (storefront)
- Home: vitrine "Ofertas da Semana", **🔥 Mais Vendidos** (calculado dos pedidos reais), **🎁 Produtos Sazonais** (curadoria do admin), vitrines por fornecedor, carrossel de banners
- Catálogo com filtro por departamento e fornecedor, busca
- Página de produto, carrinho, checkout (endereço → pagamento → cupom → confirmação)
- Cadastro com **CEP autopreenchido** (ViaCEP) e validação real de CPF/CNPJ (dígito verificador)
- **Cadastro de empresa com CNPJ autopreenchido** (admin → Empresas): ao digitar um CNPJ válido, `lookupCnpj` (`packages/api-client/src/cnpj.ts`) consulta os dados abertos da Receita pela BrasilAPI (gratuita, sem chave, direto do navegador) e preenche razão social, nome fantasia, e-mail, telefone e endereço, só nos campos ainda vazios. Mostra a situação cadastral (avisa se não for ATIVA). A inscrição estadual não vem da consulta (não é dado aberto da Receita).
- **Cadastro de cliente com CNPJ autopreenchido**: o mesmo `lookupCnpj` vale no novo cliente do admin (preenche razão social, nome fantasia, e-mail, telefone e o endereço comercial) e na criação de conta da loja (razão social, telefone e endereço de entrega). Só preenche campos vazios. Quando a Receita não traz o CEP, `findCepByAddress` (busca reversa do ViaCEP por UF, cidade e rua) procura o CEP e a tela pede para conferir; se não achar, avisa para preencher à mão.
- **Nome fantasia de reserva:** a BrasilAPI às vezes devolve `nome_fantasia` vazio (base desatualizada). Nesse caso `lookupCnpj` tenta a CNPJ.ws (pública, com limite de poucas consultas por minuto); se também vier vazio ou falhar, o campo fica em branco. Sem nome fantasia, o nome da empresa usa a razão social sem o número do CNPJ (`cleanCompanyName`), e o e-mail de suporte não é sugerido pela consulta.
- **Login de administrador que já existe em outro sistema:** o banco é compartilhado com o financeiro, então a mesma pessoa pode já ter conta. Ao criar o login de uma empresa, se o e-mail já existe no Supabase Auth, `decideAdminLogin` (`supabase/functions/api/admin-login.ts`) reaproveita a conta sem mexer na senha e marca `admin_users.shared_login = true` (migração `20261206_login_compartilhado.sql`). Nessas contas o "Redefinir senha" (que voltaria para 123456) fica bloqueado, para não trocar a senha dela nos outros sistemas; a pessoa usa "Esqueci minha senha". Regra atual: um login administra uma empresa só (o login procura o admin pela conta).
- **Endereços de acesso no cadastro da empresa:** ao abrir uma empresa para editar (admin → Empresas → Dados), a seção "Endereços de acesso" mostra o link da loja e o do admin (a partir dos domínios cadastrados), com Abrir em nova aba e Copiar.
- **Versão do painel legível:** o número mostrado no menu do admin agora é `v.AAAA.MM.DD.N`, em que N é a ordem da publicação do dia (1, 2, 3...), e volta a 1 no dia seguinte (ex.: `v.2026.12.06.3`, depois `v.2026.12.07.1`). Cada merge na `main` conta como uma publicação (só os commits da linha principal, sem os internos de cada pull request). O cálculo (em `apps/admin/next.config.ts`) usa o git do build e, se o histórico for raso, a API pública do GitHub; se nenhum dos dois funcionar, mostra só a data. A hora usada é a de Brasília.
- Login/logout, histórico de pedidos, acompanhamento de pedido com timeline de status
- **Roteirização automática**: a região de entrega do cliente é resolvida pelo bairro do endereço, não escolhida manualmente
- Cupom de desconto real no checkout (%, R$ fixo, frete grátis), com pedido mínimo e frete configuráveis
- Rodapé com formas de pagamento, links de ajuda, redes sociais e dados legais — tudo editável no admin
- Cor de marca, logo e textos da home também editáveis no admin, sem precisar de deploy

### Painel Admin
Dois papéis (`platformAdmin` vê tudo; `vendorAdmin` só o próprio fornecedor):
- **Dashboard** com números de produtos/pedidos/faturamento
- **Produtos**: CRUD completo, upload de fotos (resize automático), preço variável por peso, flag de sazonal
- **Pedidos**: lista + detalhe (espelho do pedido), avanço de status de entrega (só plataforma)
- **Clientes** (2026-10-26): lista com busca e filtro por condição de pagamento, edição, e botão **+ Novo cliente** (só quem tem `clientes.editar`): CNPJ ou CPF (validado), nome, razão social, e-mail, telefone, código de referência, condição de pagamento, vendedor vinculado endereço de entrega e endereço comercial opcional (os dois com busca de CEP); a região vem do bairro e o código CLI-xxxx é gerado sozinho. Rota `POST /admin/customers` (`createAdminCustomer` no api-client, mock e REST). O admin **não define senha**: a conta nasce com senha aleatória e a marca `app_metadata.first_access_pending` (e-mail repetido é recusado, `EMAIL_IN_USE`). **Primeiro acesso:** na tela Entrar da loja, ao sair do campo e-mail a loja chama `POST /auth/first-access/check`; se a conta está pendente, troca o campo de senha pela tela "Primeiro acesso" (CPF/CNPJ do cadastro + criar e repetir a senha, mínimo 6). `POST /auth/first-access` confere e-mail **e** documento (só saber o e-mail não basta), grava a senha, apaga a marca (vale uma vez) e já entra logado. Erros: `FIRST_ACCESS_INVALID`, `WEAK_PASSWORD`. No api-client: `checkFirstAccess` e `completeFirstAccess` (mock e REST). Sem limite de tentativas ainda (pendência). "Esqueci minha senha" continua valendo.
- **Código e razão social do cliente nas telas (2026-10-27):** o número do cliente aparece **sem o prefixo "CLI-"** (só `1001`) na lista de Clientes, em Pedidos, em Orçamentos (coluna nova) e na lista do Financeiro, pela função `customerNumber` do api-client (com teste). A razão social aparece em letra pequena abaixo do nome nessas mesmas telas. O código completo `CLI-1001` continua gravado no banco; só a exibição mudou. O código nasce na sequência `ecommerce.customer_code_seq`: a conta `service_role` precisa de `USAGE` nela (foi concedido em 2026-10-27; sem isso o servidor gravava o cliente sem código, porque não checava o erro).
- **Lista de Clientes enxuta e endereço comercial primeiro (2026-11-03):** a lista agora tem as colunas **Código · Razão social · Nome · E-mail · Telefone · Status** (saíram Documento, Região, Cód. referência e Pagamento da lista; continuam no cadastro, na edição e na busca, e o filtro por condição de pagamento segue valendo). No modal **+ Novo cliente** o bloco **Endereço comercial** (opcional) vem **antes** do **Endereço de entrega**, e o bloco de entrega ganhou o botão **⧉ Copiar do endereço comercial**: abre um aviso de confirmação ("Sim, copiar" / "Cancelar") e, se a entrega já tinha algo digitado, o aviso diz que será substituído. O botão fica desabilitado enquanto o comercial estiver vazio. Se for diferente, a pessoa digita a entrega à mão.
- **CNPJ, CPF e telefone sempre no formato padrão (2026-11-03):** não importa como a pessoa digite ou cole, o campo se ajusta sozinho: CNPJ `00.000.000/0000-00`, CPF `000.000.000-00`, telefone fixo `(81) 3441-2087` e celular `(81) 98845-3645` (função `formatPhone` do api-client, com testes; tira letras, símbolos e o `+55`; o `55` só é cortado quando sobra mais de 11 dígitos, para não confundir com o DDD 55). Vale no **Novo cliente** e na **edição de cliente** (admin), no **cadastro da loja**, em **Empresas** (CNPJ e os dois telefones), em **Fornecedores** (CNPJ) e no telefone do lead em **Atividades**. Dados antigos gravados fora do padrão aparecem formatados na lista e na edição. **Fora de propósito:** "Telefone de suporte" do rodapé (Configurações), porque aceita números como 0800. A formatação é feita na tela; o servidor ainda grava o que recebe.
- **Data de cadastro e quem cadastrou o cliente (2026-11-03):** na edição de cliente (admin) a caixa de dados no topo mostra **Cadastrado em** (data e hora) e **Cadastrado por**: cadastro feito **pela loja** = "Cliente (cadastro pela loja)"; cadastro feito **pela tela de Clientes** = o **nome da pessoa que estava logada no painel naquele momento** (não o administrador do sistema em geral) seguido de "(painel)". Banco: colunas `customers.created_via` (`loja` padrão ou `painel`) e `customers.created_by_name` (nome gravado na hora, para não mudar se a pessoa for renomeada ou removida); a rota `POST /admin/customers` grava os dois. **Clientes antigos:** os que nasceram pela loja ficam como "loja"; Joaquim (CLI-1003), Francisco (CLI-1004) e Batista (CLI-1005) foram identificados como feitos pelo painel (pela marca de primeiro acesso da conta), mas **sem nome**, porque o painel ainda não registrava quem cadastrava: aparecem como "Painel (usuário não registrado)".
- **Aviso de CNPJ/CPF já cadastrado (2026-11-03):** no **+ Novo cliente** (admin), assim que o CNPJ/CPF digitado é válido e já existe nesta empresa, aparece um aviso vermelho com **quem já tem o cadastro e o código** ("Este CNPJ já está cadastrado: Frevomat Ltda (código 1002)") e o botão **Cadastrar cliente** fica travado; vale mesmo que a pontuação seja diferente (compara só os números, função `findByDocument` do api-client, com testes). O **servidor também recusa** (`POST /admin/customers` e `POST /auth/register` respondem `DOCUMENT_IN_USE`, helper `documentInUse`, compara o documento puro e o formatado dentro da mesma empresa), então o cadastro pela loja mostra "Este CNPJ/CPF já tem cadastro. Entre com o seu e-mail ou use Esqueci minha senha". Duas empresas diferentes podem ter o mesmo CNPJ como cliente. **Limite:** cadastros antigos gravados fora do padrão (nem puro nem com a máscara padrão) podem escapar da checagem do servidor; a da tela olha tudo pelos números.
- **Promoções**: CRUD de cupons/descontos, com vigência, valor mínimo, restrição por categoria
- **Fornecedores**, **Roteirização** (zonas de entrega por bairro), **Departamentos** (categorias) — só plataforma
- **Configurações**: cor de marca (com paleta pronta), logo, carrossel de banners, textos da home, rodapé, pedido mínimo e regra de frete grátis, interruptor geral de promoções

- **Contas a receber e cliente bloqueado (2026-11-28):** títulos do cliente lançados no próprio Full Commerce (tabela `receivables`; migração `20261128_contas_a_receber.sql`).
  - **Financeiro → Contas a receber** (`/financeiro/titulos`): lista com Cliente, Nº título, Emissão, Vencimento, Valor, **Pago (Sim/Não)**, **Valor pago**, **Data pagamento** e Situação (A vencer / Vencido Nd / Pago); filtros Em aberto, Vencidos, Pagos, Todos; **Novo título**, **Dar baixa** (valor pago, data, forma), **Estornar** baixa, Editar/Excluir (só sem baixa). Permissões novas: `financeiro.titulos` (lançar/baixar) e `financeiro.liberar` (liberar pedido retido).
  - **Cliente bloqueado** = título **sem baixa vencido antes de hoje** (fuso de São Paulo). Título em aberto que ainda não venceu não bloqueia. Regra em `packages/api-client/src/receivables.ts` (com testes) e no servidor (`summarizeReceivables`).
  - **Ficha do cliente (Novo pedido / app do vendedor):** aba **Financeiro** (situação, em aberto, vencido e a lista de títulos com pago/valor pago/data); selo "Bloqueado" na carteira e na ficha. Funciona sem internet com a cópia guardada.
  - **Configurações → Força de vendas:** "Enviar pedido de cliente bloqueado?" (`store_settings.allow_blocked_customer_orders`, padrão **Não**). **Não**: ao tocar em Iniciar pedido aparece "Cliente bloqueado — favor contatar o financeiro da empresa" e o pedido não começa; o servidor também recusa (`CUSTOMER_BLOCKED`). **Sim**: o vendedor envia, recebe "Pedido enviado — aguardando liberação do financeiro", e o pedido fica com `orders.financial_hold`: aparece "Aguardando financeiro" nas listas, o servidor recusa avançar para separação/entrega (`FINANCIAL_HOLD`) e o detalhe do pedido tem **Liberar pedido** (`POST /admin/orders/:id/release`, grava quem e quando).
- **App do vendedor (2026-11-28, `/vendedor`):** versão enxuta do painel para o celular do vendedor, instalável **pelo link** (PWA, sem loja de apps; Android mostra o botão "Instalar", iPhone pelo Safari → Compartilhar → Adicionar à Tela de Início). Manifesto próprio (`app/vendedor/manifest.webmanifest/route.ts`, id/escopo `/vendedor/`, abre em `/vendedor/inicio`), então instala como um app separado ("Vendas") do painel. Login próprio em `/vendedor/entrar` (mesma conta do painel; o `AdminAuthProvider` manda quem não está logado em `/vendedor/*` pra lá). Exige a permissão `pedidos.criar`.
  - **Abas (barra embaixo):** **Pedidos** (resumo de hoje e do mês, busca, filtro por situação, detalhe ao tocar e "Novo pedido p/ cliente"; rota `GET /admin/sales/orders` = pedidos dos clientes da carteira + os que o vendedor digitou, 90 dias) · **Clientes** (o mesmo fluxo do Novo pedido do painel — `components/forca-vendas/NovoPedidoFlow.tsx` —, em tela cheia na ficha e no pedido) · **Produtos** (consulta de preço, embalagem, promoção e estoque).
  - No painel, Comercial → Vendas → Pedidos tem o atalho "📱 App do vendedor".
  - **Sem internet (2026-11-28):** o app abre e funciona sem sinal.
    - **Telas:** service worker próprio `public/vendedor-sw.js` (escopo `/vendedor/`, registrado no `VendedorShell`) guarda as páginas do app e os `/_next/static` que elas usam (rede primeiro; sem rede, a última versão). O `/sw.js` do painel continua sem cache.
    - **Dados e fila:** `packages/api-client/src/offline-sales.ts` (com testes) embrulha as chamadas da força de vendas: leitura com rede grava uma cópia no aparelho (IndexedDB, `lib/idb-store.ts`) e sem rede devolve a cópia; **Enviar pedido** sem rede põe o pedido numa **fila** e devolve "salvo no aparelho"; rascunho salvo sem rede fica no aparelho. A fila sobe sozinha ao abrir o app, quando o sinal volta (evento `online`) e a cada minuto, ou pelo botão "Enviar agora". Cada vendedor tem a própria fila/cópia (namespace = id do usuário).
    - **Sem duplicar:** cada pedido leva um `clientRequestId` (UUID do aparelho); `POST /admin/orders` devolve o pedido já gravado se o mesmo id chegar de novo (coluna `orders.client_request_id`, índice único por empresa — migração `20261128_vendedor_offline.sql`).
    - **Recusado no envio** (preço fora da faixa, pedido mínimo, cliente inativo…): fica na aba Pedidos como "Recusado" com o motivo e o botão **Abrir como rascunho** (volta tudo que foi digitado pra corrigir e reenviar) ou **Descartar**. O servidor continua sendo a última palavra: preço/estoque podem ter mudado desde a cópia.
    - **Acesso:** o login do app guarda um `refreshToken` (`POST /admin/auth/refresh`) e renova o token de 1 hora sozinho, pra fila subir mesmo depois de horas sem sinal; o último usuário fica guardado pra abrir sem sinal. Só o app do vendedor faz isso — o login do painel não guarda refreshToken. Se a renovação for recusada (senha trocada), o app avisa "Seu acesso venceu" e a fila continua guardada.
    - **Botão Sincronizar (2026-11-28):** faixa no topo do app com "Última sincronização: hoje às hh:mm". Primeiro **envia** a fila (pedidos e rascunhos), depois **baixa tudo** numa chamada (`GET /admin/sales/sync`): carteira com endereços e bloqueio, produtos (preço, promoção, faixa, embalagem, estoque — **sem fotos embutidas**, pra não pesar), pedidos de 180 dias, e o **financeiro e o histórico de cada cliente**. Grava no banco do aparelho (IndexedDB — banco nativo do navegador, sem instalar nada, guarda objetos e aguenta dezenas de MB). Roda sozinha ao entrar e quando a última tem mais de 30 min; pelo botão, as telas recarregam com os dados novos. Sem nunca ter sincronizado, a faixa pede pra sincronizar antes de sair pra rota.
    - Limites: fora a sincronização completa, a cópia de cada tela é da última vez que ela abriu com sinal; fotos de produto não ficam guardadas.
- **Embalagem e venda por embalagem (2026-11-24):** no cadastro do produto, **Embalagem** (texto livre, ex.: `CX 20KG`, `products.packaging`), **Unidade master** (sigla, ex.: `CX`, `products.master_unit`) e **Quant. master** (quantidade da embalagem, ex.: 20 — é a coluna `box_quantity`, antes "Unidades por caixa/fardo").
  - **Regra (`packSizeOf`, em `packages/api-client/src/domain.ts` e portada no servidor):** produto padrão (unidade `un` ou `kg`, **sem** peso variável) com quant. master > 1 é **vendido por embalagem** — a quantidade digitada (loja, carrinho, checkout, orçamento e Novo pedido) é em embalagens, e o valor é **quantidade × quant. master × preço unitário** (2 CX de 20 kg a R$ 15/kg = 40 kg = R$ 600). O preço de tabela é sempre **por unidade/kg**. Produto `cx` (preço já da caixa) e peso variável **não** multiplicam.
  - **Espelho:** `order_items` e `quote_items` congelam `pack_size`, `pack_unit` e `packaging`; itens antigos ficam com `pack_size = 1`. Exibição "2 CX (40 kg)" (`formatItemQuantity`). O ajuste da separação continua na unidade do produto (kg/un), sem multiplicar de novo.
  - **Estoque** continua na unidade do produto; o alerta do Novo pedido compara quantidade × quant. master.
  - **Migração** `20261124_produto_embalagem.sql`: colunas novas e conversão dos 3 produtos da empresa demo que estavam como `cx` com preço da caixa (preço ÷ quant. master, unidade `un`, unidade master `CX`).
- **Força de vendas — Novo pedido digitado pelo vendedor (2026-11-23, Fase 1):** em **Comercial → Vendas → Pedidos**, o botão **+ Novo pedido** (só para quem tem a permissão nova **"Digitar pedido (força de vendas)"**, `pedidos.criar`) abre a tela `/comercial/vendas/novo-pedido`, feita primeiro para o celular e inspirada no fluxo do maxPedido (Máxima) e do ION Vendas:
  1. **Carteira:** o vendedor vê só os clientes **vinculados a ele** (`customers.assigned_staff_id`/`assigned_admin_id`); supervisor vê o setor; administrador, gerente e setor "vê tudo" veem todos (mesma hierarquia de Atividades, `visibleAssigneeIds`). Busca por nome, razão social, código ou CNPJ/CPF. Os **rascunhos** aparecem no topo.
  2. **Ficha do cliente (só conferência):** abas **Cadastro · Plano de pagamento · Endereço de entrega · Histórico** (últimos 10 pedidos, último pedido há X dias, ticket médio) e o botão **Iniciar pedido** (travado para cliente inativo ou sem endereço).
  3. **Pedido em abas:** **Cabeçalho** (plano de pagamento, parcelas, endereço, observação) · **Produtos** (busca; preço de tabela, promoção automática e estoque) · **Promoções** (produtos com promoção automática ativa) · **Itens** · **Totais** (itens, desconto do vendedor, frete, total) · **Alertas** (Erro impede enviar; Atenção e Informação só avisam). Barra de baixo com total, **Salvar** (rascunho) e **Enviar pedido**.
  - **Plano de pagamento** vem do cadastro do cliente (`preferredPaymentMethod`); trocar exige a permissão **"Trocar o plano de pagamento do pedido"** (`pedidos.alterar_plano`). Cliente sem plano: o vendedor escolhe entre as formas ligadas na loja.
  - **Tela do item** (toca no produto): digita a **quantidade** e o **preço unitário**; o **%** acompanha o preço e vice-versa (positivo = desconto, negativo = acréscimo; vale o que foi mexido por último). Enter adiciona. Preço digitado vai em `items[].unitPrice`; o servidor grava o % equivalente.
  - **Faixa de preço (proteção de markup):** dois parâmetros em % sobre o preço de tabela (já com promoção automática): **Desconto máximo** e **Acréscimo máximo**. Padrão da empresa em **Configurações → Força de vendas** (`store_settings.sales_max_discount_percent` / `sales_max_surcharge_percent`, rotas `GET/PATCH /admin/sales/pricing`, só administrador); cada produto pode ter **limite próprio** no cadastro (`products.max_discount_percent` / `max_surcharge_percent`; em branco = usa o da empresa; fornecedor não altera). Padrão 0% e 0% = preço travado na tabela. Fora da faixa a tela bloqueia e o servidor recusa (`PRICE_BELOW_MIN`, `PRICE_ABOVE_MAX`). Os limites **não aparecem no catálogo público** (só nas rotas do admin, `mapAdminProduct`). Não há limite por perfil de vendedor (decisão de 2026-11-23).
  - **Espelho do pedido:** o item guarda `list_price` (preço de tabela com promoção) e `discount_percent`; `unit_price` continua sendo o líquido, então totais, separação e ajuste de peso não mudaram. O pedido guarda `origin` (`loja`/`painel`), `seller_admin_id`, `seller_name` e `note`; a lista de pedidos e o detalhe mostram quem digitou.
  - **Servidor:** `GET /admin/sales/customers`, `GET /admin/sales/customers/:id/orders`, `GET /admin/sales/products`, `POST /admin/orders`, `GET|PUT|DELETE /admin/order-drafts[/:id]` — todas exigem `pedidos.criar`; carteira, plano, faixa de preço, parcelas e pedido mínimo são conferidos de novo no servidor. Regras puras da tela em `packages/api-client/src/sales.ts` (com testes). Rascunhos ficam no servidor (tabela `order_drafts`), por vendedor, e abrem de qualquer aparelho.
  - **Banco:** migração `supabase/migrations/20261123_forca_de_vendas_novo_pedido.sql` (só acrescenta colunas com valor padrão/nulas e a tabela `order_drafts`).
  - **Fase 2 (pendente):** política de desconto por departamento/fornecedor/faixa de quantidade, conta corrente/saldo flex do vendedor, aprovação do supervisor fora da faixa, regras para trocar o plano.

## Regras de negócio importantes

- **Espelho do pedido**: o pedido guarda uma cópia congelada dos itens no momento da compra — mudar preço de um produto depois não altera pedidos já feitos.
- **Preço variável por peso**: produtos como carnes/queijos têm preço estimado no pedido, ajustável depois pelo peso real.
- **Multi-fornecedor**: cada produto pertence a um fornecedor (`Vendor`), mas a entrega é centralizada pela plataforma — não vira "pedidos separados" por fornecedor.
- **Tudo configurável, nada fixo no código**: pedido mínimo, frete grátis para CNPJ, cor, logo, textos, rodapé — todos têm um valor padrão sensato, mas o admin pode mudar qualquer um deles em Configurações.
- **SKU (código do produto) é gerado pelo sistema, nunca digitado**: cada empresa tem um número sequencial (fullcommerce = 1, próxima empresa = 2...), e cada produto ganha `{número da empresa}{sequencial de 5 dígitos}` — empresa 1 → `100001`, `100002`...; empresa 2 → `200001`, `200002`... Gerado uma vez na criação (`next_product_code` no banco) e nunca editável depois, pra eliminar o risco de o admin digitar por engano o código de outro produto. O "Código de referência do cliente" (campo opcional, separado do SKU) também não pode repetir dentro da mesma empresa — o sistema recusa o cadastro/edição se o código já estiver em uso por outro produto.
- **Login de equipe com permissão por aba**: além de `platformAdmin` (acesso total) e `vendorAdmin` (fornecedor, só os próprios produtos/pedidos), existe o papel `staff` — logins de vendedor, financeiro etc. criados pelo próprio `platformAdmin` da empresa em Configurações → Equipe. Cada `staff` só acessa as abas marcadas na criação (Produtos, Pedidos, Clientes, Financeiro, Promoções, Departamentos, Fornecedores, Atividades) — Empresas e Configurações nunca são concedíveis a esse papel. O acesso é checado tanto no menu do admin quanto no backend (`requirePermission`), não só escondido visualmente. Tem também um cadastro livre de "Cargo/Setor" (ex: Vendedor, Financeiro, Televendas) só pra identificar a pessoa na lista, sem afetar permissão.

## Multi-tenant: tipos de e-commerce

Cada `Company` cadastrada em **Empresas** roda isolada (produtos, clientes, configurações próprias). Até aqui, tudo neste documento descreve o tipo `wholesale` (atacado B2B, fullcommerce e EGR ATACADISTA). Está sendo desenhado um segundo tipo, `televendas` — varejo B2C por telemarketing com crediário próprio, primeira empresa: **Almir Móveis e Eletro** — que ativa telas diferentes no admin (Central de Vendas, Carrinhos Abandonados, Potencial de Recompra) e um layout de storefront diferente, sem alterar o comportamento de nenhuma empresa `wholesale` já existente. Especificação completa em [`.claude/skills/ecommerce/references/televendas.md`](.claude/skills/ecommerce/references/televendas.md).

### Empresas cadastradas (2026-10-28)

| Nº | Empresa | Endereços | Observação |
|---|---|---|---|
| 1 | Full-Commerce (demo) | sem domínio próprio (cai aqui por padrão) | ambiente de demonstração e conta do dono da plataforma |
| 2 | **EGR ATACADISTA** (Lagoa do Carro-PE) | `egr-storefront.ejnascimento1.workers.dev` e `egr-admin.ejnascimento1.workers.dev` | **substituiu a Odoya** (pedido do dono do projeto: não vamos mais fazer nada com a Odoya). A empresa 2 estava vazia (0 clientes, produtos e pedidos), então foi **renomeada no lugar**, mantendo o número 2 (prefixo `2xxxxx` dos produtos) e os 4 perfis de acesso. Cor de marca preta (`#1d1d1d`). |
| 3 | Almir Móveis e Eletro | `almir-storefront...` e `almir-admin...` | |

- **Logins da EGR:** suporte Full-Commerce `adm_egr@fullcommerce.com.br` (nome "Suporte Full-Commerce — EGR ATACADISTA", padrão da Almir, senha inicial `123456`) criado em **Empresas → EGR ATACADISTA → Criar login**; o administrador do cliente (**Diego**) será criado no mesmo lugar quando o e-mail dele for informado.
- **Odoya:** removidos do repositório os arquivos `wrangler.odoya.jsonc` e os scripts `cf:deploy:odoya`. Os sites antigos `odoya-storefront` e `odoya-admin` continuam no ar no Cloudflare até serem **apagados à mão** (Cloudflare → Workers); enquanto existirem, mostram a loja de demonstração (empresa 1), porque o endereço deles já não pertence a nenhuma empresa. As duas linhas `odoya-*` da lista `ALLOWED_ORIGINS` da Edge Function `api` e os comentários que citam a Odoya saem na próxima publicação da função.
- **Publicação:** os sites da EGR foram publicados pelo fluxo automático (`deploy-company.yml`, nome base `egr`).

## Pendências conhecidas

- [x] Migrar o código para o repositório `full_commerce`
- [x] Deploy do painel admin no Cloudflare
- [x] Criar o schema `ecommerce` no Supabase do projeto `admfullcontrolefinanceiro` (separado do schema `public` do financeiro) — tabelas espelhando `packages/types`, RLS ativado sem políticas (só a Edge Function, via service_role, acessa)
- [x] Construir o backend real (Supabase Edge Function, testado: cadastro, login, catálogo, pedidos)
- [x] Ativar o modo `rest` nos apps publicados — loja e admin já falam com o banco real em produção
- [x] Cadastrar produtos/categorias/fornecedores reais pelo admin (catálogo com produtos reais, fornecedores e zonas de entrega cadastrados)
- [ ] Telas de orçamento ("peça um orçamento sem compromisso") na loja e no admin — backend já pronto (`/api/quotes`, `/api/admin/quotes`), falta só a interface
- [ ] Carrossel de rolagem para a vitrine "Ofertas da Semana" (hoje é grid)
- [ ] App mobile (React Native) — o domínio (`packages/types`, `packages/api-client`) já foi desenhado para ser reaproveitado
- [ ] Extrato de pagamento e integração real com gateway (cartão/PIX) — o fluxo de checkout já está pronto para plugar
- [ ] Implementar o tipo de e-commerce `televendas` (campo `Company.ecommerceType`, entidade `Installment`, telas Central de Vendas/Carrinhos Abandonados/Potencial de Recompra) — especificação pronta em `televendas.md`, código ainda não iniciado
- [ ] Domínio próprio (o pendente combinado antes era usar DuckDNS) apontando para os Workers, em vez do `*.workers.dev`
- [ ] Geracao automatica de Atividades para orcamentos parados e clientes inativos, com atribuicao configuravel - spec revisada em `.claude/skills/ecommerce/references/atividades-automaticas.md`, plano de implementacao das telas de orcamento em `.claude/skills/ecommerce/references/orcamento-implementacao.md`
- [ ] Produtos relacionados na loja: quando o cliente escolher um produto, mostrar tambem os produtos semelhantes, os derivados e os que formam combo/kit (hoje a pagina do produto nao sugere nada). Falta definir como cadastrar essa relacao no admin (produtos relacionados e combos) e onde exibir (pagina do produto e carrinho).
- [ ] Carrinhos abandonados (aba Perdidos) — recuperação ativa: (1) enviar ao cliente do carrinho abandonado um **e-mail** com os itens do carrinho + a **oferta da semana**; (2) enviar a mesma mensagem por **WhatsApp** (já existem os modelos de mensagem do WhatsApp em Configurações); (3) o envio pode sair **junto com a criação da atividade** para o vendedor (a atividade já nasce com a mensagem enviada ou pronta para enviar) **ou** o próprio vendedor dispara o envio de dentro da atividade. Falta definir: provedor de e-mail (hoje só há e-mail de recuperação de senha do Supabase), qual é a "oferta da semana" que entra na mensagem (as promoções em destaque?), texto-padrão editavel, e registrar na atividade quem enviou, por qual canal e quando. Pedido do dono do projeto em 2026-10-08; liga com a geração automática de Atividades (`atividades-automaticas.md`).


## Versão mobile e app instalável (2026-10-28)

Pedido para apresentar a loja e o painel a um cliente no celular. É o **mesmo código** (sem app separado): as telas se adaptam a tela pequena (até 767 px) e as duas apps podem ser **instaladas na tela inicial** (PWA).

- **Painel (admin):** no celular o menu lateral vira uma **gaveta** aberta pelo botão ☰ na barra do topo (fecha ao trocar de tela ou tocar fora); a tela usa a altura real do aparelho (`h-dvh`) e respeita as áreas seguras do iPhone. Tabelas rolam para o lado dentro do próprio cartão; cabeçalhos com título + filtros quebram de linha; campos de busca ocupam a largura toda; campos com 16 px (abaixo disso o iPhone dá zoom ao tocar). A regra geral está no fim de `apps/admin/app/globals.css` (bloco `@media (max-width: 767px)`); Financeiro, Atividades e Ajuda tiveram ajuste próprio.
- **Loja (storefront):** o cabeçalho passa a ter logo + conta + carrinho na primeira linha e a **busca na linha de baixo**, com fundo branco; a lista lateral de departamentos some no celular (os departamentos continuam na faixa rolável do cabeçalho); mesma regra geral de campos e tabelas em `apps/storefront/app/globals.css`.
- **Instalar como app:** `manifest.ts` em cada app (nome "Full-Commerce" na loja e "Full-Commerce Admin" no painel; o nome e a logo de cada empresa continuam aparecendo dentro do app), ícones em `public/` (quadrado "FC" provisório: trocar quando houver logo), `public/sw.js` (service worker mínimo, **sem cache**: toda requisição vai à rede, então nunca mostra versão velha) e `PwaRegister.tsx`. No Android (Chrome): menu ⋮ → "Instalar app"; no iPhone (Safari): Compartilhar → "Adicionar à Tela de Início".
- **Atividades (quadro) no celular (2026-10-28, após teste no aparelho):** as 4 colunas ficavam espremidas e o texto dos cartões quebrava palavra por palavra. No celular cada coluna ocupa ~82% da largura e o quadro desliza para o lado (a próxima coluna aparece de lado); no computador continua em 4 colunas. Arrastar cartão não funciona com o dedo: use a caixa de seleção do próprio cartão para mover de coluna.
- **Carrossel de banners no celular (2026-10-28, pedido após ver a loja no aparelho):** o carrossel da página inicial estava escondido abaixo da largura de tablet (`hidden md:block`, desde o desenho original). Agora aparece também no celular, **no topo da página, antes do título**, e dá para **deslizar o dedo** para trocar de banner; no computador continua ao lado do texto. Sem banner cadastrado, no celular não aparece espaço vazio (o bloco cinza de reserva só existe no computador).
- **Como foi verificado:** capturas em tela de 390×844 no modo de demonstração (antes e depois) e medição automática de estouro de largura em 8 telas da loja e 13 do painel, nenhuma estoura. **Não testado em celular de verdade** nem com o banco real; telas de checkout e pedido da loja (exigem login e carrinho) não foram percorridas.
- **Limites conhecidos:** tabelas largas (ex.: Pedidos) rolam para o lado em vez de virar cartões; notificação push e funcionamento sem internet não existem (o app precisa de conexão).

## Aparência: modo escuro e intensidade das linhas

Cada pessoa pode escurecer as linhas e contornos (bordas de cards, tabelas, divisórias e campos) com uma barra **Suave ↔ Forte**, pra ficar mais legível. É uma preferência **pessoal**, guardada só no navegador de quem mexeu (localStorage, chave `ecommerce.lineStrength`): não vai pro banco e não muda o que os outros veem. 0 = padrão (o visual de sempre); 100 = linhas bem escuras. O botão "↺ Padrão" volta pra 0.

- **Onde fica:** admin → menu lateral, bloco "Aparência" (acima do nome do usuário); loja → rodapé, linha "Aparência · linhas".
- **Como funciona:** a variável `--line-strength` (0–100) fica no `<html>`. Em `apps/*/app/globals.css` as bordas e divisórias `slate-100/200/300` são misturadas (`color-mix`) com `#0f172a` em até 65%; com 0 a cor é idêntica à original. O `layout.tsx` de cada app aplica o valor salvo no `<head>`, antes da primeira pintura (sem piscar), junto do script da paleta da marca.
- **Arquivos:** `components/AppearanceControl.tsx` (idêntico nos dois apps), `app/globals.css`, `app/layout.tsx`, `components/AdminShell.tsx` (admin) e `components/Footer.tsx` (loja).
- **O que não escurece:** destaques com cor (ex.: `hover:border-brand-500` no card de produto) e bordas que não usam `slate-100/200/300`. Pra um componente novo participar, use essas classes de borda.
- **Ajustar o máximo:** `--line-mix: calc(var(--line-strength) * 0.65%)` em `globals.css` (0.65 = 65% de mistura no 100); `#0f172a` é o tom escuro da mistura.
- **Origem:** a ideia vem do menu "Aparência" do RS CRM (Intelipulse): barra Suave/Forte com botão "Padrão". Um controle assim já existiu num projeto nosso e a documentação dele pode ter se perdido na migração do desktop pro Git; este registro existe pra isso não se repetir.
- **Modo escuro:** interruptor no mesmo bloco "Aparência" (admin: menu lateral; loja: rodapé). Preferencia pessoal, chave `ecommerce.themeMode` (`dark`/`light`); padrão claro. A classe `dark` vai no `<html>` (aplicada pelo `layout.tsx` antes da primeira pintura, junto das linhas). O tema é só CSS em `apps/*/app/globals.css`: reescreve as classes neutras do Tailwind (`bg-white`, `bg-slate-50/100/200/300`, `text-slate-400..900`, `border-slate-100/200/300`, `divide-slate-100/200`) dentro de `@layer utilities`, com `:where(html.dark)` para ter a mesma especificidade de uma classe (ganha das utilities pela ordem, perde para variantes como `:hover`). Campos de formulário (`input/select/textarea`) ganham fundo escuro direto. Com o modo escuro ligado, a barra de linhas CLAREIA as linhas (alvo `--line-target`, `#e2e8f0`; no claro é `#0f172a`).
- **O que o modo escuro não muda de propósito:** azul da marca, menu lateral escuro do admin (usa `bg-slate-900/800`), rodapé da loja, overlays (`bg-black/..`) e o fundo branco das fotos de produto (`.aspect-square.bg-white`). Cor nova fora da escala `slate`/`white` precisa de regra própria em `globals.css`, senão fica igual nos dois modos.
- **Fora do escopo (pendente):** guardar as preferências na conta da pessoa (hoje é por navegador), seguir o modo do sistema operacional e revisar tela a tela do admin (o tema foi validado na loja e na tela de login).


## Permissões do admin (servidor)

Quem pode o quê no admin é decidido **no servidor** (Edge Function `api`), não só no menu: esconder a aba não protege nada se a API aceitar a chamada. Catálogo e cálculo em `supabase/functions/api/permissions.ts` (módulo puro, testado com vitest).

- **Papéis:** dono da plataforma (empresa 1, tela Empresas) · administrador da empresa (`platformAdmin`, tem todas as permissões) · equipe (`staff`, só o que a permissão efetiva liberar). O papel de fornecedor (`vendorAdmin`) existe no código mas está parado: fornecedor **não tem acesso ao admin** (é só um cadastro mostrado na loja), por decisão do dono do projeto.
- **Configurações é só do administrador** e não entra em perfil nenhum: dados da loja (`PATCH /settings`, `POST /settings/logo`), mensagens do WhatsApp, regiões de entrega (`POST/PATCH /regions`), equipe, setores e perfis. No servidor essas rotas usam `requirePlatformAdmin`.
- **Catálogo (17 permissões):** `pedidos.ver/status/ajustar` · `orcamentos.ver/responder/converter` · `perdidos.ver` · `promocoes.ver/editar` · `atividades.acessar` · `produtos.ver/editar` · `clientes.ver/editar` · `departamentos.gerenciar` · `fornecedores.gerenciar` · `financeiro.ver`. A visibilidade dentro de Atividades (setor, supervisor, gerente) segue a regra própria de `visibleAssigneeIds`, fora do catálogo.
- **Modelo:** permissão efetiva = (permissões do perfil + liberadas só pra pessoa) − bloqueadas só pra pessoa; bloqueio individual ganha de qualquer liberação. O administrador poderá ajustar uma única pessoa de um setor sem mudar o perfil dos outros.
- **Etapa 1 (feita):** toda ação do admin passa por `requirePerm`/`requireAnyPerm`/`requirePlatformAdmin`. Enquanto a pessoa não tem perfil, a base é a lista antiga por aba (`admin_users.permissions`), traduzida por `LEGACY_PERMISSIONS` (a aba "pedidos" cobria Pedidos, Orçamentos e Perdidos juntos) — ninguém ganha nem perde acesso na virada, exceto onde o servidor estava aberto. A tela Equipe continua marcando a lista antiga e ela continua valendo.
- **Etapa 2 (feita):** perfis de acesso, ajustes por pessoa, perfil padrão por setor e histórico — ver "Perfis de acesso da equipe" logo abaixo.
- **Listas de apoio:** algumas leituras servem a mais de uma tela e aceitam qualquer uma das permissões (`requireAnyPerm`): produtos (`produtos.ver`, `pedidos.ver` por causa da impressão do pedido, `promocoes.*`) e promoções (`promocoes.ver`, `produtos.*`, por causa do formulário de produto). `financeiro.ver` também libera as duas leituras de que a tela de Financeiro depende (`GET /admin/orders` e `GET /admin/customers`), sem dar acesso às telas de Vendas ou Clientes.
- **Travado por teste:** `supabase/functions/api/routes.test.ts` lê o `index.ts` e confere a proteção de cada rota. Rota nova do admin sem permissão faz o teste falhar (só `GET /admin/team-members` e `GET /admin/staff-sectors` podem ficar com "qualquer pessoa do admin"). Para criar rota: use `requirePerm(c, "x.y")`, adicione a permissão ao catálogo se for nova e a linha no teste.
- **Publicar o servidor:** a Edge Function `api` é publicada à parte do site (o GitHub Actions não a publica): pelo painel do Supabase, pelo CLI (`supabase functions deploy api --no-verify-jwt`) ou pelo conector do Supabase usado nas sessões de trabalho. O arquivo `permissions.ts` precisa subir junto com o `index.ts`. `verify_jwt` fica desligado (a função confere o login sozinha).

## Perfis de acesso da equipe

Cada pessoa da equipe (`staff`) tem um **perfil de acesso**; o administrador da empresa pode ainda **ajustar só uma pessoa** (liberar ou bloquear algo) sem mexer no perfil dos outros. Tudo fica em Configurações: **Perfis de acesso** (os perfis) e **Equipe** (as pessoas). Só o administrador da empresa acessa essas telas (e as rotas `/admin/access-profiles`, `/admin/access-audit`, `/admin/team-members` de escrita, `/admin/staff-sectors` de escrita).

- **Perfis prontos (por empresa, todos editáveis, exceto o Administrador):** Administrador (todas as 17 permissões, sempre; protegido: não se edita nem se exclui) · Vendedor (vendas completas, clientes, promoções só para ver, atividades) · Financeiro (financeiro, pedidos e clientes só para ver) · Atendimento (pedidos e orçamentos sem converter, perdidos, clientes, atividades). O perfil Administrador dá acesso a todas as áreas do catálogo, mas **Configurações e Empresas continuam só do administrador da empresa** (quem tem o papel `platformAdmin`).
- **Permissão efetiva** = permissões do perfil + liberadas só pra pessoa − bloqueadas só pra pessoa. A tela guarda só o que difere do perfil (`permission_grants` = o que o perfil não tem; `permission_revokes` = o que o perfil tem). Trocar a pessoa de perfil limpa os ajustes que deixaram de fazer sentido.
- **Dependências:** ação precisa do "ver" (`pedidos.status/ajustar`→`pedidos.ver`, `orcamentos.responder/converter`→`orcamentos.ver`, `promocoes.editar`→`promocoes.ver`, `produtos.editar`→`produtos.ver`, `clientes.editar`→`clientes.ver`). A tela liga o "ver" junto com a ação e o servidor também não valida a ação sem o "ver" (`PERMISSION_REQUIRES`).
- **Perfil padrão por setor:** `staff_sectors.default_profile_id` só **sugere** o perfil ao cadastrar uma pessoa naquele setor; quem cadastra pode trocar.
- **Histórico:** `access_audit_log` registra criar/alterar/excluir perfil, cadastrar pessoa, trocar perfil, ajustes por pessoa e ativar/desativar login. Aparece em Perfis de acesso → "Ver histórico de mudanças de acesso" (as 100 mais recentes).
- **Regras de segurança:** perfil em uso não pode ser excluído (`PROFILE_IN_USE`); o Administrador não muda nem some (`PROFILE_PROTECTED`); nome de perfil único por empresa; perfil e pessoa sempre da mesma empresa; se o perfil de uma pessoa não puder ser lido, ela fica sem nenhuma permissão (nunca cai na lista antiga). Os administradores (`platformAdmin`) não têm perfil: têm tudo e são criados pelo dono da plataforma em Empresas, então não há como zerar os administradores pela tela de Equipe.
- **Migração (feita em 2026-10-08):** cada combinação de abas que a equipe já tinha virou um perfil "Equipe (migrado N)" com exatamente as mesmas permissões (o administrador pode renomear ou ajustar). Quem ainda não tem perfil continua valendo pela lista antiga por aba (`admin_users.permissions`), com um aviso na Equipe.
- **Banco (schema `ecommerce`):** `access_profiles`, `access_audit_log` (RLS ligada sem política: só a Edge Function acessa), `admin_users.profile_id/permission_grants/permission_revokes`, `staff_sectors.default_profile_id` e a função `seed_default_access_profiles(company_id)` (cria os 4 perfis prontos se a empresa não tem nenhum; é chamada ao criar empresa e na primeira abertura da tela de perfis). Migração aplicada com o nome `perfis_de_acesso`.
- **O que cada permissão controla na tela:** menu lateral (`userCanAny` em `AdminShell.tsx`), abas de Vendas (Pedidos/Orçamentos/Perdidos só as permitidas), botões de editar produtos/clientes/promoções, "Avançar status"/cancelar e "Ajustar quantidades" no pedido, responder e converter orçamento. As páginas de Clientes, Financeiro, Departamentos e Fornecedores deixaram de exigir ser administrador: agora exigem a permissão correspondente (antes a equipe era mandada de volta para o início mesmo com a aba marcada). O logo de fornecedor tem rota própria (`POST /vendors/logo`, exige `fornecedores.gerenciar`); o logo da loja continua só do administrador.
- **Compatibilidade:** o login e `/admin/auth/me` devolvem `effectivePermissions` (o que a tela nova usa) e, por compatibilidade com telas antigas ainda publicadas, a lista antiga `permissions` derivada dela (a aba aparece se a pessoa pode qualquer coisa dentro dela). `userCan(user, chave)` (`packages/api-client/src/permissions-catalog.ts`) usa a permissão efetiva e cai na lista antiga se ela não vier (modo mock).
- **Dois catálogos, um teste:** o servidor (Deno) e a tela (`permissions-catalog.ts`) têm cada um a sua cópia do catálogo; `supabase/functions/api/catalog.test.ts` falha se as permissões, as dependências ou a tradução das abas antigas divergirem. Para uma permissão nova: servidor (`permissions.ts`), tela (`permissions-catalog.ts` e o tipo `PermissionKey` em `packages/types`), a rota e a linha em `routes.test.ts`.
- **Fora do escopo / pendente:** esconder também os botões de ação em Departamentos e Fornecedores (hoje a permissão é "gerenciar", tudo ou nada); Atividades continua com a regra própria de setor/supervisor/gerente; não há aprovação de cadastro de cliente (decisão: quem cadastra já tem acesso para executar).


### Status de retorno (pedido recusado pela empresa)

- Ao transmitir, cada item leva o preço que o vendedor viu (`listPriceSeen`). Se a empresa mudou o preço depois da última sincronização, ou se o preço passou dos limites de desconto ou acréscimo, o servidor recusa o pedido (422) e devolve, para cada item, o código, a descrição, o preço da empresa e o preço do pedido.
- No app, em **Pedidos → No aparelho**, o pedido recusado aparece em vermelho com ⚠ e o selo **Retorno**. Tocar nele abre o **status de retorno** com os itens divergentes e a mensagem "O pedido não foi sincronizado. Por favor, edite o pedido". O botão **Editar pedido** abre o pedido como rascunho com os itens marcados.
- Ao abrir um item com preço divergente, o preço atual da empresa já vem preenchido. Enquanto houver item marcado, o envio fica bloqueado na aba Alertas.
- Depois de transmitido, o pedido não pode mais ser alterado pelo app, só pela empresa.

### Bloqueio comercial (preço) e bloqueio financeiro

**Comercial (preço):** quando o pedido do vendedor tem desconto ou acréscimo acima do máximo, ou preço diferente do preço atual da empresa, ele **não entra como pedido**. Fica em **Comercial → Autorizações** aguardando quem tem a permissão *Autorizar preço de pedido* (supervisor, gerente ou diretor).
- A tela mostra, item a item, o preço da empresa, o preço do vendedor, a diferença em % e a faixa permitida.
- **Autorizar preço:** o pedido é criado com os preços do vendedor e fica marcado "Preço autorizado pelo comercial (nome)". Se o cliente estiver bloqueado, o pedido segue para o financeiro.
- **Não autorizar:** a observação é obrigatória. O pedido volta ao vendedor como rascunho, com os itens marcados e a observação. No app ele aparece em vermelho com ⚠ e o selo **Retorno**; o vendedor toca em **Editar pedido**, corrige e reenvia.
- No app, o vendedor pode salvar um preço fora da faixa. Ele vê o aviso "o pedido vai para autorização do comercial" e, depois de enviar, a mensagem "Pedido aguardando autorização do comercial".

**Financeiro:** o pedido de cliente com título vencido já está no sistema, retido. Em **Financeiro → Liberação de pedidos**, quem tem *Liberar pedido de cliente bloqueado* vê o valor vencido, o valor em aberto e os dias de atraso, e escolhe:
- **Liberar para separação:** o pedido segue para separação e faturamento.
- **Não liberar:** a observação é obrigatória. O pedido fica parado e o vendedor vê "⚠ Bloqueado no financeiro" com a observação. Ele ainda pode ser liberado depois, por exemplo quando o cliente pagar.

### Área de vendas (gerente → supervisor → vendedor)

Fica em **Comercial → Área de vendas** e só o administrador edita. São três abas: Vendedores, Supervisores e Gerentes.
- **Código:** cada cargo tem a própria sequência por empresa (vendedor 001, 002…; supervisor 001…; gerente 001…). O sistema gera o código ao salvar e ele não pode ser editado.
- **Superior obrigatório:** o vendedor precisa de um supervisor e o supervisor precisa de um gerente.
- **Login da Equipe (opcional):** é o login com que a pessoa entra no app do vendedor e no painel. Cada login só pode estar vinculado a um cadastro.
- **Inativar:** não dá para inativar quem ainda tem equipe ativa abaixo.

**Cliente:** em Clientes → editar/novo, o bloco **Área de vendas** tem o vendedor, que você escolhe. Supervisor e gerente aparecem sozinhos, conforme o cadastro do vendedor.

**Carteira e autorização:** o vendedor vê os clientes dele, o supervisor vê os dos vendedores dele e o gerente vê os dos supervisores dele. O administrador vê todos. A autorização de preço segue a mesma regra. Um login que ainda não foi vinculado na Área de vendas continua com a regra antiga da Equipe (setor/supervisor/gerente). Cada pedido grava o vendedor, o supervisor e o gerente do cliente no momento da venda.

### Usuário: perfil, setor, canal de acesso e carteira

- **Perfil** decide o que a pessoa pode fazer. **Setor** só classifica a área. **Cargo comercial** (Área de vendas) decide a hierarquia e a carteira. São três coisas separadas.
- **Um login por pessoa.** O canal é uma permissão do perfil:
  - **Acessar o painel (ADM)**;
  - **Acessar o app de vendas**.

  Para os três tipos de vendedor (só app, só ADM, os dois), use o perfil Vendedor (só app) e libere ou bloqueie o canal só para a pessoa, ou crie um perfil próprio. O servidor confere o canal em toda chamada (cabeçalho `X-Client-Channel`), e a tela de entrada avisa "seu usuário não tem acesso…".
- **Ver todos os clientes (fora da carteira):** sem essa permissão, a pessoa vê no painel só os clientes da carteira dela, e isso vale também para pedidos, títulos e liberação financeira. É a permissão de Financeiro e Atendimento.
- **Informações comerciais no cadastro do usuário** (Configurações → Equipe):
  - cargo comercial (vendedor, supervisor ou gerente);
  - código automático;
  - código no ERP;
  - supervisor ou gerente responsável.

  Mudar de cargo cria um cadastro novo; o antigo fica no histórico, sem login.
- **Perfis padrão:**
  - **Administrador** e **Diretor:** tudo, inclusive autorizar preço e liberar no financeiro.
  - **Gerente** e **Supervisor:** painel, autorizar preço, pedidos e carteira da equipe.
  - **Vendedor:** só o app, com a própria carteira.
  - **Financeiro:** títulos, liberação de pedidos e todos os clientes.
  - **Atendimento:** todos os clientes.
- **Setores padrão:** Administrativo, Vendas, Financeiro, Diretoria (vê todas as Atividades), Tecnologia, Logística, Compras e Atendimento.
- **Logins atuais:** os perfis que já existem ganharam painel, app e todos os clientes, então ninguém perdeu acesso. Logins sem perfil continuam como antes.

### Status do pedido: Bloqueado → Liberado → Montado → Faturado → Em entrega → Entregue

- **Bloqueado:** o pedido sempre mostra o motivo, e cada motivo sai de um jeito:
  - **financeiro** (título vencido): sai pela tela Financeiro → Liberação.
  - **aguardando pagamento** (loja e app do cliente com PIX ou cartão): sai quando alguém com *Lançar e dar baixa em títulos* clica em **Confirmar pagamento**, no pedido ou em Liberação → "Aguardando pagamento (loja)".
  - **estoque** (item acima do estoque): sai pelo botão **"Estoque conferido: liberar"** no pedido.

  Quando o último motivo sai, o pedido vira **Liberado** sozinho.
- **Liberado → Montado → Faturado → Em entrega → Entregue:** o painel avança um passo por vez. **Faturado** é marcado à mão por enquanto; a emissão da nota fiscal ainda vai ser definida.
- **Pagamento** não é status. Aparece no pedido como *Pagamento pendente / confirmado / estornado*.
- **App do vendedor:** mostra os mesmos status, com o motivo do bloqueio e a barra de andamento.
- **Loja e app do cliente:** mostram "Em análise" ou "Aguardando pagamento" e, depois, Pedido confirmado, Em separação, Nota fiscal emitida, Saiu para entrega e Entregue.

### Portal de vendas (Comercial → Portal de vendas)

- **Autorização** (permissão *Autorizar preço de pedido*): pedidos do vendedor com preço fora da faixa ou divergente, para autorizar ou não. O filtro **Todos** também mostra os pedidos do vendedor que passaram direto, sem divergência. O endereço antigo `/comercial/autorizacoes` abre esta aba.
- **Gestão de vendas** (permissão *Ver pedidos*):
  - **Filtros:** período (hoje, 7 dias, mês, 90 dias) e origem (vendedores ou loja).
  - **Números:** vendido, pedidos, ticket médio, clientes atendidos e quantos pedidos estão bloqueados.
  - **Gráficos:** vendas por dia e ranking por vendedor, supervisor, gerente, rota, estado ou cidade, com a opção de ver em tabela.
  - **Visibilidade:** cada pessoa vê só a própria carteira, como em todo o painel.
- **Liberação financeira** continua no **Financeiro**, por separação de funções: quem autoriza preço (comercial) não libera crédito (financeiro). No portal, o número de bloqueados leva à lista de pedidos.

### Cadastro do cliente (Clientes → Editar)

O bloco **Dados do cliente** fica no topo e é todo editável:
- CNPJ ou CPF, conferido e sem repetir na empresa;
- Inscrição estadual;
- Razão social;
- Nome fantasia;
- **Contato** (o antigo campo "Nome");
- Telefone;
- E-mail. Ele também é o login do cliente na loja, então muda nos dois lugares.

A lista de clientes mostra Razão social, Fantasia e Contato, e a busca procura também por fantasia e razão social. A ficha do cliente no app do vendedor mostra fantasia, IE e contato.

### Cadastro mínimo do cliente (obrigatório para vender)

O cliente precisa ter:
- CNPJ ou CPF válido;
- razão social (empresa);
- contato ou nome;
- telefone;
- condição de pagamento;
- endereço de entrega completo (rua, número, bairro, cidade, UF e CEP).

Onde isso vale:
- **App do vendedor:** ao abrir a ficha de um cliente incompleto, aparece **"Cadastro incompleto"** com a lista do que falta. O botão vira **"⚠ Cadastro incompleto (N)"** e não deixa iniciar pedido.
- **Painel:** Clientes → Editar e Novo cliente só salvam com tudo preenchido.
- **Servidor:** confere a mesma regra ao salvar o cadastro e ao receber pedido (`CUSTOMER_INCOMPLETE`).

**Transmitir com pendência:** aparece **"Pedido NÃO enviado"**, com o motivo, avisando que o pedido continua salvo no aparelho. O botão **Corrigir** leva à aba certa.

## App do vendedor — Fase 1 do novo visual (2026-11-29)

- **Layout da família Full** (mesmo do Task Full; regras em `.claude/skills/layout-full/SKILL.md`): topo navy `#021F33`, verde `#00FF7A` para destaque, títulos em Bricolage Grotesque. Só cores e detalhes mudaram: tamanhos e espaçamentos continuam os do app. Tokens em `globals.css` (`.full-app`, `.full-band`, `.full-stripe`).
- **Abas de baixo:** Início · Clientes · Pedidos · Mais. Produtos foi para **Mais** (com Consultas, Objetivos e Mensagens, "em breve").
- **Início** (`/vendedor/inicio`, dentro do escopo do service worker; `/vendedor` redireciona): faixa de resumo no topo (vendido no mês, hoje, positivados/carteira, atenção) com barra dos pedidos do mês por grupo; card **Meta do mês** (só com a chave ligada e meta cadastrada); aviso de atenção (bloqueados, preço em autorização ou recusado em 15 dias, pedido no aparelho); 6 atalhos; gráfico dos **últimos 7 dias** contra os 7 anteriores (toque mostra o valor do dia). Nenhum número repete na tela. Contas puras em `packages/api-client/src/seller-home.ts` (testadas).
- **Sincronizar** saiu da faixa e foi para o topo (⟳ + "Sincronizado hoje às…").
- **Pedidos:** barra de período (90 dias ou um mês, com o total), abas de status com contador, linha com faixa lateral e ícone de pedido na cor do status. `?filtro=atencao` abre nos bloqueados. O toque abre o **resumo do pedido** (dados básicos, totais e situação; itens e linha do tempo só quando o vendedor abre) e dali o botão "Abrir ficha do cliente". Busca por nome, código do cliente, nº/pré-número do pedido ou data (29/11). "Novo pedido" continua só na ficha do cliente.
- **Metas** (Força de vendas → Área de vendas → Metas): valor e clientes a positivar por pessoa e mês; tudo começa zerado (0 = sem meta). Tabela `ecommerce.sales_goals`; rotas `GET/PUT /admin/sales-goals` (PUT só platformAdmin) e `GET /admin/sales/goal` (meta de quem está logado, também no `/admin/sales/sync`).
- **Configurações → App de vendas:** chaves `sellerApp` (meta, comissão, conta corrente, mensagens), todas desligadas por padrão (`store_settings.seller_app`). Só a meta já funciona; as outras ficam prontas para as próximas fases.
- Migração `20261129_metas_app_vendas.sql`; para voltar: `supabase/rollback/20261129_metas_app_vendas_rollback.sql`.

- **Ícone e entrada do app (2026-11-29):** ícone próprio do app do vendedor (F branco com seta verde de alta, fundo navy), em `public/vendedor-icon-192.png`, `vendedor-icon-512.png`, `vendedor-icon-maskable-512.png` e `vendedor-apple-touch-icon.png`; o painel continua com o ícone dele. Tela de entrada no padrão Full: fundo navy, ícone, "Vendas" em Bricolage, cartão branco e botão verde. Quem já instalou pode precisar remover e instalar de novo para o celular trocar o ícone.
- **Portal de vendas → App do vendedor (2026-11-29):** link de instalação do app (endereço do próprio painel da empresa + `/vendedor/entrar`), botão Copiar, Enviar pelo WhatsApp (mensagem com o passo a passo), QR Code para baixar/imprimir e o histórico de **versões** (`apps/admin/lib/app-vendedor-versao.ts`: ao publicar mudança no app, acrescentar a versão nova no topo). A versão atual também aparece no rodapé de Mais no app. É PWA: não existe arquivo .apk; se um dia for preciso publicar na Play Store, dá para empacotar o mesmo app (TWA/Bubblewrap).
- **Menu do painel (2026-11-29):** abaixo do nome da loja e de "Painel Admin" aparece a **versão do painel** (`v.AAAA.MM.DD.commit`, gerada na publicação em `next.config.ts`). O cartão da pessoa logada (nome e, embaixo, Administrador, o perfil da equipe ou Fornecedor) fica no **topo** do menu, com seta para abrir/fechar: Configurações (só plataforma), Aparência (modo escuro e linhas) e Sair. Configurações saiu da lista do menu e mora nesse cartão.
- **Grupo Força de vendas no menu (2026-11-29):** Portal de vendas e Área de vendas saíram de Comercial e formam o grupo **Força de vendas** (endereços continuam `/comercial/portal-vendas` e `/comercial/area-vendas`). Portal de vendas também aparece para quem só tem `pedidos.criar` (aba App do vendedor). Próximo passo planejado: modo supervisor/gerente dentro do app de vendas.
- **Modo supervisor/gerente no app — Entrega 1 (2026-11-29):** chaves novas em Configurações → App de vendas (todas desligadas): `supervisorMode`, `managerMode` (funcionam), `leaderSellView` e `orderOnBehalf` (prontas para as próximas entregas). Com a chave ligada, quem é supervisor (ou gerente) na Área de vendas e tem `pedidos.autorizar` ganha a aba **Autorizar** no app (`/vendedor/autorizar`): pedidos com preço fora da faixa da equipe, autorizar ou recusar com observação (mesmas rotas e escopo de hierarquia da aba Autorização do Portal; precisa de internet). Cargo de quem está logado: `GET /admin/sales/me` (também no `/admin/sales/sync`). Regra pura `leaderModeOn` em `seller-home.ts`.

## Pendências registradas (2026-11-29)
- **Pedido × faturamento:** separar no Portal o que é pedido (até Montado) do que é faturado (gerou nota, título e vencimento) e do que foi recebido. Comissão do vendedor só quando o cliente paga. A definir como fazer.
- **Regras de precificação por unidade de venda:** decisões tomadas (embalagem com preço próprio ou desconto, regra de cada cliente; linha = quantidade × preço da unidade, unidades misturadas no pedido; preço separado para loja e força de vendas; peso variável acerta no faturamento). Entrega 1 feita (ver abaixo); faltam a Entrega 2 (pedido do vendedor escolhe a unidade, estoque baixa na base, limite de desconto na base, espelho guarda unidade/fator) e a Entrega 3 (loja).
- **Área de logística (separação, faturamento, transporte e retorno da entrega):** telas próprias para cada etapa depois de Liberado: o que está em separação (Montado), o que foi faturado (nota emitida) e o que saiu para entrega. No retorno da entrega, registrar o resultado: **entregue total**, **entrega parcial** (quais itens/quantidades voltaram) ou **devolução total**, com motivo. O retorno ajusta o financeiro (título do valor entregue, estorno/abatimento do que voltou) e a comissão. Liga com a pendência de pedido × faturamento. A definir como fazer.
- **Controle e visibilidade de estoque:** mostrar ao incluir o produto se tem estoque ou não (hoje o app já mostra o número). Em Configurações, a empresa define quanto do estoque fica visível/vendável para a força de vendas (e loja): **mostrar tudo**, **esconder abaixo de um mínimo** (estoque de segurança, ex.: 10 un / 10 kg — abaixo disso aparece "sem estoque" e não vende) ou **mostrar só a partir de X** (ex.: 100). Opção de mostrar o número exato ou só "disponível / pouco / sem estoque". Regra por empresa, com exceção por produto, na unidade base (liga com a precificação por unidade). Objetivo: evitar vender o que a logística não consegue separar. A definir como fazer.
- **Estoque no app (2026-11-29, v1.3.1):** ao incluir o item aparece o campo **Estoque** (na unidade do produto e, por caixa, quantas caixas), quanto sobra depois do item (vermelho se passar, "confira com a logística"; não bloqueia) e quando foi atualizado. Ao enviar pedido: o estoque guardado no aparelho desconta na hora (também sem sinal, com o pedido na fila) e, com sinal, o app baixa tudo de novo em segundo plano (estoque, pedidos, financeiro, cadastros). O botão Sincronizar continua enviando e baixando tudo. Contas a pagar e entradas/saídas de mercadoria são do ERP/back-office e entram na integração com o ERP (pendência).
- **Menu Logística (2026-11-29):** grupo novo com as abas reservadas (em construção, só a plataforma vê): **Separação**, **Faturamento**, **Transporte** (com retorno da entrega), **Devolução**, **Entrada de mercadoria** e **Controle de estoque** (`/logistica/...`). Cada aba mostra o que vai fazer; o conteúdo será definido e aprovado antes de ser construído. Permissões próprias (estoquista, faturista...) entram com cada tela.

## Precificação por unidade de venda — Entrega 1 (2026-11-30)

- **Tabela `ecommerce.product_sale_units`:** unidades de venda do produto (sigla de 1 a 4 letras, fator sobre a unidade base, peso variável, mínimo, múltiplo, padrão, ativa) e o preço por canal: `factor` (fator × preço base), `discount` (fator × base − %) ou `fixed` (preço próprio). Loja usa `base_price`/`sale_price`; força de vendas usa `products.seller_price` (vazio = o mesmo da loja).
- **Produtos atuais** ganharam as unidades equivalentes ao que vendem hoje, sem mudar preço: un/kg → a própria unidade; com caixa → CX (fator = quant. master) padrão + unidade solta desligada; peso variável → PC com o peso médio; cx → CX. Produto novo nasce do mesmo jeito.
- **Rotas:** `GET /admin/products/:id/sale-units` (produtos.ver, pedidos.ver ou pedidos.criar) e `PUT /admin/products/:id/sale-units` (produtos.editar, troca a lista inteira; fornecedor não mexe no preço da força de vendas).
- **Contas puras** em `packages/api-client/src/sale-units.ts`: `channelBasePrice`, `saleUnitPrice`, `baseEquivalentPrice`, `baseQuantity`, `validSaleQuantity`, `saleUnitsProblems`.
- **Tela:** Produtos → editar → "Unidades e preços" (preço de cada canal calculado na hora e o equivalente por unidade base) e o campo "Preço força de vendas".
- **Ainda não muda o pedido** nem o app do vendedor: isso é a Entrega 2.
- Volta: `supabase/rollback/20261130_unidades_venda_rollback.sql`.
- **Ajuste de estoque (2026-11-30):** aba reservada dentro de Logística → Controle de estoque (`/logistica/estoque/ajuste`), ao lado de "Saldo e movimentos". Vai corrigir o saldo fora de entrada e venda, com motivo obrigatório e registro no histórico. Em construção, aguardando as definições do estoque (quando o pedido baixa e se o saldo vem do ERP).
- **Marketing (2026-11-30):** item novo no menu (`/marketing`), reservado para Instagram, redes sociais e social media. Em construção, só a plataforma vê; o conteúdo será definido e aprovado antes de ser feito.
- **Origem do estoque (2026-11-30):** Configurações → Estoque escolhe de onde vem o saldo: **controlado no Full Commerce** (entrada, ajuste e venda), **vem do ERP** (WinThor, Sankhya, Protheus, Omie, Bling, API própria ou outro, com frequência de atualização) ou **planilha do cliente** (Excel/CSV, com modelo para baixar). Guardado em `store_settings.stock_source` (padrão `full`). Por enquanto só guarda a escolha: a conexão com cada ERP e a importação da planilha (com prévia antes de confirmar) são as próximas etapas. Volta: `supabase/rollback/20261130b_origem_estoque_rollback.sql`.
- **Item compacto no pedido (2026-11-30, app 1.4.0):** a tela de incluir/editar item no Novo pedido (app do vendedor e painel) virou um cartão pequeno: foto, código, fornecedor e embalagem em cima; unidade (CX 10, UN...), quantidade com − e +, preço e desconto numa linha; estoque (e quantas caixas, quanto sobra) e total do item embaixo; faixa de preço numa linha curta (aviso só quando passa da faixa). Mesmas regras de antes. O seletor de unidades (KG, PC, CX) entra na Entrega 2 da precificação.
- **Espelho do pedido pelo WhatsApp (2026-11-30, app 1.5.0):** botão verde "Enviar espelho pelo WhatsApp" na tela de pedido enviado e no resumo do pedido (aba Pedidos). Gera o PDF no aparelho (`apps/admin/lib/order-pdf.ts`, `buildOrderPdf`; funciona sem internet) com número, data, cliente, itens (quantidade, preço, desconto), frete, entrega, pagamento, observação e total, e abre o compartilhar do celular (escolhe WhatsApp e o contato). No computador, onde o navegador não compartilha arquivo, baixa o PDF e abre o WhatsApp com a mensagem para anexar. O PDF do painel (Pedidos → baixar) usa o mesmo gerador.
- **Acesso ao app por aparelho (2026-11-30, app 1.6.0):** no cadastro do vendedor (Força de vendas → Área de vendas → vendedor), parte **Acesso ao app**: aparelho ativado (modelo, ativação, último uso), **Gerar link do app** (uso único, vence em 48 h, com **código de ativação** de 8 caracteres `XXXX-XXXX`; Copiar e Enviar pelo WhatsApp), **Desligar aparelho** e aparelhos anteriores. O link abre `/vendedor/ativar` ("1025 · Edimilson Nascimento"), guarda a identificação e pede para instalar. No app instalado, a entrada mostra "Sou eu, ativar e entrar" (Android, pelo link) ou pede o código (iPhone): `POST /seller-app/activate` (público; o link/código é a credencial) devolve a chave do aparelho e a sessão — **sem e-mail e senha**. Depois, "Entrar" com um toque (`POST /seller-app/device-login`, com `X-Device-Key`). E-mail e senha seguem como opção na tela (dono, supervisor que usa o painel). Link novo ativado = aparelho antigo desligado. **Trava** em Configurações → App de vendas (`seller_app.deviceLock`, nasce desligada): ligada, a equipe (staff) no canal app só acessa com aparelho ativado (`DEVICE_NOT_ACTIVATED` / `DEVICE_REVOKED`); quem entrou por e-mail vê a ativação; pedidos ficam na fila até ativar. Painel (canal adm) e dono da empresa não passam pela trava. Tabelas `seller_devices` e `seller_activation_links` (só hashes).
- **Equipe em campo (2026-11-30):** aba no Portal de vendas (administrador vê todos; supervisor/gerente, quem está abaixo na Área de vendas): sinal do app (aberto agora / visto há X), última sincronização (vermelho com +4 h), versão (amarelo se desatualizada), onde estava (link do mapa, só com a chave **Localização da equipe** ligada em Configurações → App de vendas) e pedidos de hoje. O app manda sinal (`POST /admin/sales/heartbeat`) ao abrir, a cada sincronização completa e a cada 5 min aberto e visível; com o app fechado não há sinal nem localização (limite do app instalado pelo link). Tabela `seller_presence` (uma linha por login). `GET /admin/sales/field-team`.
- **Versão mínima e voltar versão (2026-11-30):** Configurações → App de vendas → **Versão mínima do app** (`store_settings.seller_app_min_version`): abaixo dela o app mostra "Atualize o app" (limpa as telas guardadas e recarrega; pedidos da fila não se perdem). Para voltar uma versão com problema: Cloudflare → Workers & Pages → `fullcommerce-admin` → Deployments → na versão boa, **Rollback**; os celulares pegam ao abrir com internet. Se a versão mínima estiver acima da versão voltada, baixe o número junto. Hoje painel e app saem juntos (mesmo Worker); com o endereço próprio do app de vendas, dá para voltar só o app.
- Volta das três: `supabase/rollback/20261130c_aparelho_vendedor_rollback.sql`.
- **Novo produto em empresa vazia:** a tela não fica mais em branco. Sem departamento (categoria) ou sem fornecedor cadastrados, mostra o que falta com links para Departamentos e Fornecedores; durante o carregamento mostra "Carregando…" e, se falhar, "Tentar novamente".
- **Departamentos com slug automático:** a tela de Departamentos manda o slug vazio; a API (`POST /categories`) agora gera o slug a partir do nome (sem acento, em minúsculas) e garante que seja único na empresa (`oculos`, `oculos-2`...). Antes gravava `""` e o segundo departamento da empresa quebrava na regra de slug único (a tela travava). A tela também passou a avisar quando o salvamento falha.
- **Cadastro de produto sem erro silencioso:** campos obrigatórios marcados com `*` (nome, categoria, fornecedor, unidade base, estoque e preço de tabela). O fornecedor/categoria agora acompanham a lista quando ela chega depois da primeira tela (antes ficavam vazios e o salvamento dava erro 500). A API confere os obrigatórios antes de gerar o código (SKU) e responde `MISSING_FIELD` com a mensagem do que falta. Em produto novo, a foto só pode ser enviada depois de salvar: a tela explica isso em vez de mostrar "Não foi possível enviar a foto".
- **Varredura da empresa nova (2026-12-06):** Fornecedores (criar, editar e enviar logo) agora avisam quando o salvamento falha, em vez de travar o botão; o envio de foto de produto confere o formato (JPG, PNG ou WebP) e o tamanho (até 5 MB) e diz o motivo. Pontos conhecidos ainda abertos (mesmo padrão de botão que trava quando a chamada falha): empresas (linha ~727), configurações (7 pontos), atividades e atividades automáticas.
- **Versão do painel mais clara:** no menu do admin a versão aparece como "Versão v.AAAA.MM.DD.N", em letra maior e mais clara (antes era pequena e apagada), e ao passar o mouse mostra "Publicação nº N do dia DD/MM/AAAA".
- **Janela que fechava ao selecionar texto:** em qualquer janela (modal) do admin, selecionar texto com o mouse e soltar fora da janela fechava tudo (o navegador dispara um clique no fundo escuro). `BackdropGuard` (`apps/admin/components/BackdropGuard.tsx`, montado no layout) só deixa o clique no fundo valer se o mouse também foi apertado no fundo. Testado em navegador: arrastar para fora não fecha; clique no fundo fecha; clique em botão com ícone funciona.
- **Administrador na loja com o mesmo login:** quando o administrador (`platformAdmin`) de uma empresa entra na loja DELA com o mesmo e-mail e senha do painel, `POST /auth/login` cria uma vez um cliente normal ligado ao login dele (nome do administrador, `created_by_name = "Login de administrador"`, CPF válido gerado a partir do id do login, telefone da empresa) e ele entra como cliente: carrinho, pedidos de verdade, departamentos, fotos. Os pedidos contam normalmente. Se o administrador for de OUTRA empresa, ou o e-mail já for cliente em outro lugar, a loja responde `ADMIN_ACCOUNT` (403) com a mensagem "Esse e-mail é de administrador da empresa" e o link do painel.
- **Cancelar pedido como permissão própria:** `pedidos.cancelar` (antes o cancelamento ia junto de `pedidos.status`). Pode ser dada por perfil ou por liberação individual (Configurações → Equipe e Perfis); o administrador da empresa sempre pode. A tela do pedido ganhou o botão "Cancelar pedido" no cabeçalho (com confirmação), visível enquanto o pedido não foi entregue nem cancelado. A migração `20261207_cancelar_pedido.sql` dá a nova permissão a quem já tinha `pedidos.status`, para ninguém perder o que já podia. Perfis padrão de empresas novas (Vendedor, Atendimento) não trazem o cancelamento: o administrador libera se quiser.
- **Rota (zonas de entrega): editar e excluir:** em Configurações → Rota, cada zona ganhou "Editar" (nome, horário de corte e prazo) e "Excluir" (com confirmação). `DELETE /regions/:id` (só administrador da empresa): clientes da zona ficam sem região (o banco zera o vínculo e a região é resolvida de novo pelo bairro); zona que já tem pedido não pode ser excluída (`REGION_IN_USE`), a saída é desativar. Antes só dava para criar, ativar/desativar e mexer nos bairros.
