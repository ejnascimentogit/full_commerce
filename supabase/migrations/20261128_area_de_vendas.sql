-- Área de vendas: gerente -> supervisor -> vendedor (como RCA/supervisor/gerente do ERP).
-- Cada cargo tem a própria sequência de código por empresa (vendedor 1, 2, 3...; supervisor 1, 2...; gerente 1, 2...),
-- gerada pelo banco e sem edição. O login da Equipe é vinculado ao cadastro (opcional).
-- O cliente guarda o vendedor (sales_rep_id); supervisor e gerente vêm da hierarquia. O pedido grava os três.

create table if not exists ecommerce.sales_people (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references ecommerce.companies(id) on delete cascade,
  role text not null check (role in ('vendedor', 'supervisor', 'gerente')),
  code integer not null,
  name text not null,
  parent_id uuid references ecommerce.sales_people(id) on delete restrict,
  admin_id uuid references ecommerce.admin_users(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (company_id, role, code)
);
create unique index if not exists sales_people_admin_uq on ecommerce.sales_people (company_id, admin_id) where admin_id is not null;
create index if not exists sales_people_parent_idx on ecommerce.sales_people (parent_id);

-- Código sequencial por empresa e cargo (trava por empresa+cargo pra dois cadastros ao mesmo tempo não repetirem).
create or replace function ecommerce.sales_people_set_code() returns trigger
language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.company_id::text || ':' || new.role));
  select coalesce(max(code), 0) + 1 into new.code from ecommerce.sales_people where company_id = new.company_id and role = new.role;
  return new;
end;
$$;
drop trigger if exists sales_people_code on ecommerce.sales_people;
create trigger sales_people_code before insert on ecommerce.sales_people for each row execute function ecommerce.sales_people_set_code();

alter table ecommerce.sales_people enable row level security;
grant select, insert, update, delete on ecommerce.sales_people to service_role;

alter table ecommerce.customers add column if not exists sales_rep_id uuid references ecommerce.sales_people(id) on delete set null;
create index if not exists customers_sales_rep_idx on ecommerce.customers (sales_rep_id);

alter table ecommerce.orders
  add column if not exists sales_rep_id uuid references ecommerce.sales_people(id) on delete set null,
  add column if not exists sales_supervisor_id uuid references ecommerce.sales_people(id) on delete set null,
  add column if not exists sales_manager_id uuid references ecommerce.sales_people(id) on delete set null;
