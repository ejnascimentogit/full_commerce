-- Cadastro do cliente: nome fantasia e inscrição estadual. Só acrescenta colunas (nada existente muda).
-- Volta: alter table ecommerce.customers drop column trade_name, drop column state_registration;
alter table ecommerce.customers
  add column if not exists trade_name text,
  add column if not exists state_registration text;
