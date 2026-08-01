ALTER TABLE public.clientes DROP CONSTRAINT IF EXISTS clientes_cpf_key;
CREATE UNIQUE INDEX IF NOT EXISTS clientes_deposito_cpf_key ON public.clientes (deposito_id, cpf) WHERE cpf IS NOT NULL;