-- Controle de acesso do app do vendedor por aparelho (Força de vendas -> Área de vendas -> cadastro do vendedor).
-- O administrador gera um link de ativação só daquele vendedor (uso único, vence em 48 h, com código de ativação de 8
-- caracteres para o iPhone). O app instalado troca o link/código pela chave do aparelho e já entra (sem e-mail e senha); com
-- a trava ligada (store_settings.seller_app.deviceLock), o app só acessa o servidor com essa chave. Link novo ativado =
-- aparelho antigo desligado.
-- Guardamos só o hash do link, do código e da chave.

create table if not exists ecommerce.seller_devices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references ecommerce.companies(id) on delete cascade,
  sales_person_id uuid references ecommerce.sales_people(id) on delete set null,
  admin_id uuid not null references ecommerce.admin_users(id) on delete cascade,
  key_hash text not null unique,
  label text,
  activated_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references ecommerce.admin_users(id) on delete set null,
  revoked_reason text
);
create unique index if not exists seller_devices_one_active on ecommerce.seller_devices (admin_id) where revoked_at is null;
create index if not exists seller_devices_admin_idx on ecommerce.seller_devices (admin_id, activated_at desc);

create table if not exists ecommerce.seller_activation_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references ecommerce.companies(id) on delete cascade,
  sales_person_id uuid references ecommerce.sales_people(id) on delete cascade,
  admin_id uuid not null references ecommerce.admin_users(id) on delete cascade,
  token_hash text not null unique,
  code_hash text not null,
  attempts integer not null default 0,
  created_by uuid references ecommerce.admin_users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  device_id uuid references ecommerce.seller_devices(id) on delete set null
);
create index if not exists seller_activation_links_admin_idx on ecommerce.seller_activation_links (admin_id, created_at desc);
create index if not exists seller_activation_links_code_idx on ecommerce.seller_activation_links (code_hash);

alter table ecommerce.seller_devices enable row level security;
alter table ecommerce.seller_activation_links enable row level security;
grant select, insert, update, delete on ecommerce.seller_devices to service_role;
grant select, insert, update, delete on ecommerce.seller_activation_links to service_role;

-- Equipe em campo (Portal de vendas): último sinal de cada pessoa da equipe no app (uma linha por login).
-- Localização só quando a empresa liga (seller_app.locationTracking).
create table if not exists ecommerce.seller_presence (
  admin_id uuid primary key references ecommerce.admin_users(id) on delete cascade,
  company_id uuid not null references ecommerce.companies(id) on delete cascade,
  last_seen_at timestamptz,
  last_sync_at timestamptz,
  app_version text,
  device_label text,
  lat double precision,
  lng double precision,
  accuracy_m numeric(10, 1),
  located_at timestamptz
);
create index if not exists seller_presence_company_idx on ecommerce.seller_presence (company_id);
alter table ecommerce.seller_presence enable row level security;
grant select, insert, update, delete on ecommerce.seller_presence to service_role;

-- Versão mínima do app do vendedor: abaixo dela o app pede para atualizar ao abrir.
alter table ecommerce.store_settings add column if not exists seller_app_min_version text;
