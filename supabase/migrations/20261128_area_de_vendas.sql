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
language plpgsql set search_path to 'ecommerce', 'public' as $$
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

-- Código no ERP (ex.: CODUSUR do WinThor), para integração. O código do sistema continua automático.
alter table ecommerce.sales_people add column if not exists erp_code text;
create unique index if not exists sales_people_erp_code_uq on ecommerce.sales_people (company_id, erp_code) where erp_code is not null;

-- ---------- Perfis e setores padrão ----------
-- Permissões novas: acesso.adm (painel), acesso.app (app de vendas), clientes.todos (vê clientes fora da carteira).
-- Perfis que já existem ganham as três: ninguém perde acesso. Perfis padrão sem ninguém vinculado recebem a definição nova.

create or replace function ecommerce.seed_default_access_profiles(p_company_id uuid)
returns void
language plpgsql
set search_path to 'ecommerce', 'public'
as $$
declare
  v_all text[] := array['acesso.adm','acesso.app','pedidos.ver','pedidos.status','pedidos.ajustar','pedidos.criar','pedidos.alterar_plano','pedidos.autorizar',
    'financeiro.ver','financeiro.titulos','financeiro.liberar','orcamentos.ver','orcamentos.responder','orcamentos.converter','perdidos.ver',
    'promocoes.ver','promocoes.editar','atividades.acessar','produtos.ver','produtos.editar','clientes.ver','clientes.editar','clientes.todos',
    'departamentos.gerenciar','fornecedores.gerenciar'];
  r record;
begin
  for r in
    select * from (values
      ('Administrador', 'Acesso a todas as áreas e a todos os clientes. Configurações e Empresas continuam só do administrador da empresa.', v_all, true, 1),
      ('Diretor', 'Vê tudo e pode autorizar preço e liberar pedido no financeiro em qualquer situação.', v_all, false, 2),
      ('Gerente', 'Painel: autoriza preço, acompanha pedidos, vendas e relatórios da equipe (supervisores e vendedores dele).',
        array['acesso.adm','pedidos.ver','pedidos.criar','pedidos.alterar_plano','pedidos.autorizar','orcamentos.ver','perdidos.ver','clientes.ver','produtos.ver','promocoes.ver','atividades.acessar','financeiro.ver'], false, 3),
      ('Supervisor', 'Painel: autoriza preço dos vendedores dele e acompanha os pedidos e a carteira da equipe.',
        array['acesso.adm','pedidos.ver','pedidos.criar','pedidos.autorizar','orcamentos.ver','perdidos.ver','clientes.ver','produtos.ver','promocoes.ver','atividades.acessar'], false, 4),
      ('Vendedor', 'App de vendas: digita pedidos e consulta clientes da própria carteira e produtos.',
        array['acesso.app','pedidos.ver','pedidos.criar','clientes.ver','produtos.ver'], false, 5),
      ('Financeiro', 'Contas a receber, liberação de pedidos de cliente bloqueado; vê todos os clientes.',
        array['acesso.adm','financeiro.ver','financeiro.titulos','financeiro.liberar','pedidos.ver','clientes.ver','clientes.todos'], false, 6),
      ('Atendimento', 'Responde clientes e orçamentos e acompanha pedidos; vê todos os clientes.',
        array['acesso.adm','pedidos.ver','pedidos.status','orcamentos.ver','orcamentos.responder','perdidos.ver','clientes.ver','clientes.editar','clientes.todos','produtos.ver','atividades.acessar'], false, 7)
    ) as t(name, description, permissions, is_admin, sort_order)
  loop
    if not exists (select 1 from ecommerce.access_profiles where company_id = p_company_id and name = r.name) then
      insert into ecommerce.access_profiles (company_id, name, description, permissions, is_admin, sort_order)
      values (p_company_id, r.name, r.description, r.permissions, r.is_admin, r.sort_order);
    elsif not exists (
      select 1 from ecommerce.admin_users u join ecommerce.access_profiles p on p.id = u.profile_id
      where p.company_id = p_company_id and p.name = r.name
    ) then
      -- Perfil padrão ainda sem ninguém: atualiza pra definição nova.
      update ecommerce.access_profiles set description = r.description, permissions = r.permissions, sort_order = r.sort_order
      where company_id = p_company_id and name = r.name;
    end if;
  end loop;

  -- Setores padrão (só classificam a área; quem decide acesso é o perfil).
  insert into ecommerce.staff_sectors (company_id, name, sees_all, default_profile_id)
  select p_company_id, s.name, s.sees_all, (select id from ecommerce.access_profiles where company_id = p_company_id and name = s.profile)
  from (values
    ('Administrativo', false, 'Administrador'), ('Vendas', false, 'Vendedor'), ('Financeiro', false, 'Financeiro'),
    ('Diretoria', true, 'Diretor'), ('Tecnologia', false, null), ('Logística', false, null), ('Compras', false, null),
    ('Atendimento', false, 'Atendimento')
  ) as s(name, sees_all, profile)
  where not exists (select 1 from ecommerce.staff_sectors x where x.company_id = p_company_id and lower(x.name) = lower(s.name));
end;
$$;

-- Perfis existentes (inclusive os criados à mão): ganham acesso ao painel, ao app e a todos os clientes, como antes.
update ecommerce.access_profiles
set permissions = array(select distinct unnest(permissions || array['acesso.adm', 'acesso.app', 'clientes.todos']));

-- Empresas existentes: perfis e setores padrão.
select ecommerce.seed_default_access_profiles(id) from ecommerce.companies;
