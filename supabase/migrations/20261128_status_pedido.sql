-- Novo fluxo de status do pedido (como no ERP): BLOCKED -> RELEASED -> ASSEMBLED -> INVOICED -> OUT_FOR_DELIVERY ->
-- DELIVERED, ou CANCELLED. Pagamento sai do status e vira payment_status (pending/confirmed/refunded), do financeiro.
-- Bloqueado sempre com motivo(s) em block_reasons: financeiro, pagamento, estoque, cadastro.
-- CÓPIA ANTES (rodar antes desta migration): backup.orders_status_20261128 e backup.order_status_history_20261128.
-- Volta: supabase/rollback/20261128_status_pedido_rollback.sql

-- A trava antiga de status (PENDING, PAID...) sai antes da conversão; a nova entra no fim.
alter table ecommerce.orders drop constraint if exists orders_status_check;

alter table ecommerce.orders
  add column if not exists block_reasons text[] not null default '{}',
  add column if not exists payment_status text not null default 'pending',
  add column if not exists payment_confirmed_at timestamptz,
  add column if not exists payment_confirmed_by text;

-- Pagamento: pedidos da loja que já passaram de "pago" ficam como confirmados; estornado vira refunded.
update ecommerce.orders set payment_status = case
  when status = 'REFUNDED' then 'refunded'
  when coalesce(origin, 'loja') <> 'painel' and status in ('PAID', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED') then 'confirmed'
  else 'pending' end;

-- Motivos de bloqueio.
update ecommerce.orders set block_reasons = array_remove(array[
  case when financial_hold then 'financeiro' end,
  case when status in ('PENDING', 'AWAITING_PAYMENT') then 'pagamento' end
], null);

-- Status.
update ecommerce.orders set status = case
  when status in ('PENDING', 'AWAITING_PAYMENT') then 'BLOCKED'
  when status = 'PAID' and financial_hold then 'BLOCKED'
  when status = 'PAID' then 'RELEASED'
  when status = 'PREPARING' then 'ASSEMBLED'
  when status = 'REFUNDED' then 'CANCELLED'
  else status end;

update ecommerce.order_status_history set status = case
  when status in ('PENDING', 'AWAITING_PAYMENT') then 'BLOCKED'
  when status = 'PAID' then 'RELEASED'
  when status = 'PREPARING' then 'ASSEMBLED'
  when status = 'REFUNDED' then 'CANCELLED'
  else status end;

alter table ecommerce.orders add constraint orders_status_check
  check (status in ('BLOCKED', 'RELEASED', 'ASSEMBLED', 'INVOICED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'));
alter table ecommerce.orders drop constraint if exists orders_payment_status_check;
alter table ecommerce.orders add constraint orders_payment_status_check check (payment_status in ('pending', 'confirmed', 'refunded'));
alter table ecommerce.orders drop constraint if exists orders_block_reasons_check;
alter table ecommerce.orders add constraint orders_block_reasons_check
  check (block_reasons <@ array['financeiro', 'pagamento', 'estoque', 'cadastro']::text[]);
create index if not exists orders_status_idx on ecommerce.orders (company_id, status);
