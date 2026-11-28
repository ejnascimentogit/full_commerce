-- VOLTA da migration 20261128_status_pedido.sql. Usa a cópia feita antes:
--   backup.orders_status_20261128 (id, status, financial_hold) e backup.order_status_history_20261128 (id, status)
-- Pedidos criados DEPOIS da migration não estão na cópia: o status deles é convertido pelo mapa inverso abaixo.
begin;
alter table ecommerce.orders drop constraint if exists orders_status_check;
alter table ecommerce.orders drop constraint if exists orders_payment_status_check;
alter table ecommerce.orders drop constraint if exists orders_block_reasons_check;
update ecommerce.orders o set status = b.status from backup.orders_status_20261128 b where b.id = o.id;
update ecommerce.orders set status = case status
  when 'BLOCKED' then 'PENDING' when 'RELEASED' then 'PAID' when 'ASSEMBLED' then 'PREPARING' when 'INVOICED' then 'PREPARING' else status end
  where id not in (select id from backup.orders_status_20261128);
update ecommerce.order_status_history h set status = b.status from backup.order_status_history_20261128 b where b.id = h.id;
update ecommerce.order_status_history set status = case status
  when 'BLOCKED' then 'PENDING' when 'RELEASED' then 'PAID' when 'ASSEMBLED' then 'PREPARING' when 'INVOICED' then 'PREPARING' else status end
  where id not in (select id from backup.order_status_history_20261128);
alter table ecommerce.orders add constraint orders_status_check
  check (status in ('PENDING', 'AWAITING_PAYMENT', 'PAID', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'REFUNDED'));
drop index if exists ecommerce.orders_status_idx;
alter table ecommerce.orders drop column if exists block_reasons, drop column if exists payment_status,
  drop column if exists payment_confirmed_at, drop column if exists payment_confirmed_by;
commit;
-- Depois: publicar a função "api" da versão anterior (main antes do merge deste PR).
