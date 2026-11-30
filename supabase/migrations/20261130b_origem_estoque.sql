-- Configurações -> Estoque: de onde vem o saldo de estoque da empresa.
-- full = controlado no Full Commerce (entrada de mercadoria, ajuste, venda); erp = vem do ERP por integração
-- (WinThor, Sankhya, Protheus, Omie, Bling, API própria ou outro); spreadsheet = planilha (Excel/CSV) enviada pelo cliente.
-- Só guarda a escolha; a leitura do ERP e a importação da planilha entram nas próximas etapas.
alter table ecommerce.store_settings add column if not exists stock_source jsonb not null default '{"source": "full"}'::jsonb;
