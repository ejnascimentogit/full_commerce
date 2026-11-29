-- Volta a migração 20261129_metas_app_vendas: apaga as metas e as chaves do app de vendas.
drop table if exists ecommerce.sales_goals;
alter table ecommerce.store_settings drop column if exists seller_app;
