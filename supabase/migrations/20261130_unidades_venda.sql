-- Precificação por unidade de venda — Entrega 1 (cadastro e regra).
-- Cada produto ganha uma lista de unidades de venda (UN, PC, CX, KG...) com fator sobre a unidade base do produto
-- (unit_type: un/kg/cx), peso variável, mínimo e múltiplo, e como sai o preço em cada canal:
--   factor   = fator × preço base do canal
--   discount = fator × preço base do canal − %
--   fixed    = preço próprio da unidade
-- Canal loja usa o preço base do produto (base_price/sale_price); canal força de vendas usa seller_price (vazio = o mesmo).
-- Nesta entrega o pedido ainda não usa as unidades (Entrega 2); os produtos atuais ganham as unidades equivalentes
-- ao que vendem hoje, sem mudar preço.

alter table ecommerce.products add column if not exists seller_price numeric(14, 2) check (seller_price is null or seller_price >= 0);

create table if not exists ecommerce.product_sale_units (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references ecommerce.companies(id) on delete cascade,
  product_id uuid not null references ecommerce.products(id) on delete cascade,
  unit text not null check (unit ~ '^[A-Z]{1,4}$'),
  factor numeric(14, 3) not null check (factor > 0),
  variable_weight boolean not null default false,
  min_qty numeric(14, 3) not null default 1 check (min_qty > 0),
  step numeric(14, 3) not null default 1 check (step > 0),
  store_mode text not null default 'factor' check (store_mode in ('factor', 'discount', 'fixed')),
  store_discount_percent numeric(5, 2) not null default 0 check (store_discount_percent >= 0 and store_discount_percent < 100),
  store_price numeric(14, 2) check (store_price is null or store_price >= 0),
  seller_mode text not null default 'factor' check (seller_mode in ('factor', 'discount', 'fixed')),
  seller_discount_percent numeric(5, 2) not null default 0 check (seller_discount_percent >= 0 and seller_discount_percent < 100),
  seller_price numeric(14, 2) check (seller_price is null or seller_price >= 0),
  is_default boolean not null default false,
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, unit, factor)
);
create index if not exists product_sale_units_product_idx on ecommerce.product_sale_units (product_id, sort);
create unique index if not exists product_sale_units_one_default on ecommerce.product_sale_units (product_id) where is_default;

alter table ecommerce.product_sale_units enable row level security;
grant select, insert, update, delete on ecommerce.product_sale_units to service_role;

-- Produtos atuais: as unidades que eles já vendem hoje (sem mudar preço).
-- un/kg sem caixa: a própria unidade.
insert into ecommerce.product_sale_units (company_id, product_id, unit, factor, step, is_default, sort)
select p.company_id, p.id, upper(p.unit_type), 1, case when p.unit_type = 'kg' then 0.001 else 1 end, true, 0
from ecommerce.products p
where p.unit_type in ('un', 'kg') and not p.is_variable_weight and coalesce(p.box_quantity, 0) <= 1
on conflict do nothing;

-- un/kg com caixa: hoje só vende a caixa (ativa, padrão); a unidade solta fica cadastrada mas desligada.
insert into ecommerce.product_sale_units (company_id, product_id, unit, factor, is_default, sort)
select p.company_id, p.id, left(upper(coalesce(nullif(regexp_replace(coalesce(p.master_unit, ''), '[^A-Za-z]', '', 'g'), ''), 'CX')), 4), p.box_quantity, true, 0
from ecommerce.products p
where p.unit_type in ('un', 'kg') and not p.is_variable_weight and coalesce(p.box_quantity, 0) > 1
on conflict do nothing;
insert into ecommerce.product_sale_units (company_id, product_id, unit, factor, step, active, sort)
select p.company_id, p.id, upper(p.unit_type), 1, case when p.unit_type = 'kg' then 0.001 else 1 end, false, 1
from ecommerce.products p
where p.unit_type in ('un', 'kg') and not p.is_variable_weight and coalesce(p.box_quantity, 0) > 1
on conflict do nothing;

-- Peso variável (vendido por peça, preço por kg): peça com o peso médio como fator.
insert into ecommerce.product_sale_units (company_id, product_id, unit, factor, variable_weight, is_default, sort)
select p.company_id, p.id, 'PC', coalesce(nullif(p.avg_weight, 0), 1), true, true, 0
from ecommerce.products p
where p.is_variable_weight
on conflict do nothing;

-- Preço já por caixa (unit_type cx): a própria caixa.
insert into ecommerce.product_sale_units (company_id, product_id, unit, factor, is_default, sort)
select p.company_id, p.id, 'CX', 1, true, 0
from ecommerce.products p
where p.unit_type = 'cx' and not p.is_variable_weight
on conflict do nothing;
