-- App do vendedor, Fase 1: metas do mês por vendedor e chaves do app (tudo nasce zerado/desligado).
-- Metas: uma linha por pessoa da Área de vendas e mês (dia 1). 0 = sem meta. Só a API (service_role) acessa.

create table if not exists ecommerce.sales_goals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references ecommerce.companies(id) on delete cascade,
  sales_person_id uuid not null references ecommerce.sales_people(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  target_value numeric(14, 2) not null default 0 check (target_value >= 0),
  target_positivation integer not null default 0 check (target_positivation >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sales_person_id, month)
);
create index if not exists sales_goals_company_month_idx on ecommerce.sales_goals (company_id, month);

alter table ecommerce.sales_goals enable row level security;
grant select, insert, update, delete on ecommerce.sales_goals to service_role;

-- Chaves do app de vendas (Configurações -> App de vendas). Desligado = o card some do app.
alter table ecommerce.store_settings
  add column if not exists seller_app jsonb not null default '{"goals": false, "commission": false, "currentAccount": false, "messages": false}'::jsonb;
