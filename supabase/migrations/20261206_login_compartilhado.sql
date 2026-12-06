-- Logins de administrador de empresa podem reaproveitar uma conta que já existe no Supabase Auth (a pessoa usa vários sistemas
-- da família Full no mesmo banco, ex.: financeiro e Full Commerce). Nesse caso a senha NÃO é nossa: o "Redefinir senha" para
-- 123456 fica bloqueado, senão trocaria a senha dela nos outros sistemas. Só marca; não muda nenhum dado existente.
alter table ecommerce.admin_users add column if not exists shared_login boolean not null default false;
