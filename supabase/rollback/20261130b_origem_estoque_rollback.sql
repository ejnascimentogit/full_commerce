-- Volta a migração 20261130b_origem_estoque.
alter table ecommerce.store_settings drop column if exists stock_source;
