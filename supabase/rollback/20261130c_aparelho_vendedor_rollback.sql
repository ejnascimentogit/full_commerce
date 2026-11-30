-- Volta a migração 20261130c_aparelho_vendedor (desliga também a trava, se estiver ligada).
drop table if exists ecommerce.seller_activation_links;
drop table if exists ecommerce.seller_devices;
update ecommerce.store_settings set seller_app = seller_app - 'deviceLock' where seller_app ? 'deviceLock';
