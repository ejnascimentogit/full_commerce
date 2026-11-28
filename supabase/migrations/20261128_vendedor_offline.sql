-- App do vendedor sem internet (2026-11-28): cada pedido digitado no app leva um clientRequestId (UUID gerado no
-- celular). Se a fila reenviar o mesmo pedido depois de uma queda de sinal, o servidor devolve o pedido já gravado em
-- vez de criar outro. Nulo nos pedidos da loja e nos antigos.
alter table ecommerce.orders add column if not exists client_request_id uuid;
create unique index if not exists orders_client_request_id_uq
  on ecommerce.orders (company_id, client_request_id) where client_request_id is not null;
