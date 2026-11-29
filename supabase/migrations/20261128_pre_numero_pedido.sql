-- Pré-numeração do pedido no app do vendedor (dada ao Iniciar pedido). Só acrescenta uma coluna.
-- Volta: alter table ecommerce.orders drop column pre_number;
alter table ecommerce.orders add column if not exists pre_number text;
