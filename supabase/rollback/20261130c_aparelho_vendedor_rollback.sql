-- Volta a migração 20261130c_aparelho_vendedor (desliga também a trava e a localização, se ligadas).
drop table if exists ecommerce.seller_presence;
drop table if exists ecommerce.seller_activation_links;
drop table if exists ecommerce.seller_devices;
alter table ecommerce.store_settings drop column if exists seller_app_min_version;
update ecommerce.store_settings set seller_app = seller_app - 'deviceLock' - 'locationTracking' where seller_app ?| array['deviceLock', 'locationTracking'];
