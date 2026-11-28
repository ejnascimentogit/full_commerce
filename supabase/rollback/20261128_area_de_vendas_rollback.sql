-- VOLTA da migration 20261128_area_de_vendas.sql (Área de vendas, perfis e setores padrão).
-- Cópia feita ANTES de aplicar, no schema "backup" do banco:
--   backup.access_profiles_20261128, backup.staff_sectors_20261128, backup.functions_20261128
-- Rodar tudo de uma vez (transação). Pedidos e clientes não perdem dados: só saem as colunas novas de vendedor.

begin;

-- 1) Perfis: volta permissões, descrição e ordem; remove os perfis criados pela migration (se ninguém estiver neles).
update ecommerce.access_profiles p
set permissions = b.permissions, description = b.description, sort_order = b.sort_order
from backup.access_profiles_20261128 b
where b.id = p.id;
delete from ecommerce.access_profiles p
where not exists (select 1 from backup.access_profiles_20261128 b where b.id = p.id)
  and not exists (select 1 from ecommerce.admin_users u where u.profile_id = p.id);

-- 2) Setores: remove os criados pela migration (se ninguém estiver neles).
delete from ecommerce.staff_sectors s
where not exists (select 1 from backup.staff_sectors_20261128 b where b.id = s.id)
  and not exists (select 1 from ecommerce.admin_users u where u.sector_id = s.id);

-- 3) Função de perfis padrão: volta a definição anterior.
do $$ begin execute (select definition from backup.functions_20261128 where name = 'seed_default_access_profiles'); end $$;

-- 4) Área de vendas: tira as colunas e a tabela.
alter table ecommerce.orders drop column if exists sales_rep_id, drop column if exists sales_supervisor_id, drop column if exists sales_manager_id;
alter table ecommerce.customers drop column if exists sales_rep_id;
drop table if exists ecommerce.sales_people;
drop function if exists ecommerce.sales_people_set_code();

commit;
-- Depois: publicar a função "api" do commit anterior ao merge do PR #47 (main antes do merge).
