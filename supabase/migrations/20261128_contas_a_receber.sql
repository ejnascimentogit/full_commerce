-- Contas a receber (2026-11-28): títulos do cliente lançados no Full Commerce pelo financeiro, com baixa (pago, valor
-- pago, data). Cliente com título vencido sem baixa = bloqueado no Novo pedido, conforme a configuração abaixo.
create table if not exists ecommerce.receivables (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references ecommerce.companies(id) on delete cascade,
  customer_id uuid not null references ecommerce.customers(id) on delete restrict,
  order_id uuid references ecommerce.orders(id) on delete set null,
  document_number text not null check (char_length(document_number) between 1 and 40),
  issue_date date not null default current_date,
  due_date date not null,
  amount numeric(12, 2) not null check (amount > 0),
  paid boolean not null default false,
  paid_amount numeric(12, 2),
  paid_at date,
  payment_method text,
  note text,
  created_by_name text,
  paid_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint receivables_paid_fields check (not paid or (paid_amount is not null and paid_at is not null))
);
create index if not exists receivables_customer_open_idx on ecommerce.receivables (company_id, customer_id, paid, due_date);
alter table ecommerce.receivables enable row level security;
grant select, insert, update, delete on ecommerce.receivables to service_role;

-- Configurações -> Força de vendas: cliente bloqueado pode receber pedido? false (padrão) = nem inicia o pedido;
-- true = envia e o pedido fica aguardando liberação do financeiro.
alter table ecommerce.store_settings
  add column if not exists allow_blocked_customer_orders boolean not null default false;

-- Pedido retido aguardando o financeiro (não vai pra separação até ser liberado).
alter table ecommerce.orders
  add column if not exists financial_hold boolean not null default false,
  add column if not exists financial_released_at timestamptz,
  add column if not exists financial_released_by text;
