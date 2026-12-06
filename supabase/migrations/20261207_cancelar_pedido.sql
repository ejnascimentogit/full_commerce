-- Cancelar pedido passa a ser uma permissão própria ("pedidos.cancelar"). Para ninguém perder o que já podia: todo perfil e toda
-- liberação individual que tinha "pedidos.status" (que antes cobria o cancelamento) ganha também "pedidos.cancelar".
-- Idempotente: só acrescenta onde ainda não existe.
update ecommerce.access_profiles
   set permissions = array_append(permissions, 'pedidos.cancelar')
 where 'pedidos.status' = any(permissions) and not ('pedidos.cancelar' = any(permissions));

update ecommerce.admin_users
   set permission_grants = array_append(permission_grants, 'pedidos.cancelar')
 where 'pedidos.status' = any(permission_grants) and not ('pedidos.cancelar' = any(permission_grants));
