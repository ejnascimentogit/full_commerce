-- Bloqueio comercial e financeiro dos pedidos do app do vendedor.
--
-- Comercial (preço): pedido com preço fora da faixa (desconto/acréscimo acima do máximo) ou com preço divergente da
-- empresa NÃO vira pedido: fica em order_authorizations aguardando o supervisor/gerente/diretor (permissão
-- pedidos.autorizar). Autorizado -> vira pedido. Não autorizado -> volta ao vendedor com a observação, como rascunho.
--
-- Financeiro: o pedido já está no sistema (financial_hold). O financeiro libera para separação ou não libera; não
-- liberado fica parado com a observação para o vendedor.

create table if not exists ecommerce.order_authorizations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references ecommerce.companies(id) on delete cascade,
  seller_admin_id uuid not null,
  seller_name text,
  customer_id uuid not null references ecommerce.customers(id) on delete cascade,
  customer_name text,
  input jsonb not null,
  issues jsonb not null default '[]'::jsonb,
  total numeric(12,2) not null default 0,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note text,
  decided_by text,
  decided_at timestamptz,
  order_id uuid references ecommerce.orders(id) on delete set null,
  client_request_id uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists order_authorizations_client_request_uq
  on ecommerce.order_authorizations (company_id, client_request_id) where client_request_id is not null;
create index if not exists order_authorizations_company_status_idx on ecommerce.order_authorizations (company_id, status, created_at desc);
create index if not exists order_authorizations_seller_idx on ecommerce.order_authorizations (seller_admin_id, created_at desc);

alter table ecommerce.order_authorizations enable row level security;
grant select, insert, update, delete on ecommerce.order_authorizations to service_role;

alter table ecommerce.orders
  add column if not exists financial_status text check (financial_status in ('pending', 'released', 'rejected')),
  add column if not exists financial_note text,
  add column if not exists commercial_authorized_by text,
  add column if not exists commercial_authorized_at timestamptz;

update ecommerce.orders set financial_status = 'pending' where financial_hold = true and financial_status is null;
update ecommerce.orders set financial_status = 'released' where financial_hold = false and financial_released_at is not null and financial_status is null;
