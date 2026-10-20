ALTER TABLE public.cargos DROP CONSTRAINT cargos_nome_key;
ALTER TABLE public.cargos ADD CONSTRAINT cargos_deposito_nome_key UNIQUE (deposito_id, nome);