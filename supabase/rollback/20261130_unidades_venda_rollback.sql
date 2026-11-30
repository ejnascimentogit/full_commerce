-- Volta a migração 20261130_unidades_venda.
drop table if exists ecommerce.product_sale_units;
alter table ecommerce.products drop column if exists seller_price;
