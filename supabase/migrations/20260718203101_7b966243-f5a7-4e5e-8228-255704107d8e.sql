CREATE TABLE public.pedidos_app (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  cliente_id UUID REFERENCES public.clientes(id) ON DELETE SET NULL,
  cliente_nome TEXT NOT NULL,
  cliente_telefone TEXT,
  cliente_cep TEXT,
  cliente_logradouro TEXT,
  cliente_numero TEXT,
  cliente_complemento TEXT,
  cliente_bairro TEXT,
  cliente_cidade TEXT,
  cliente_uf TEXT,
  cliente_ponto_referencia TEXT,
  itens JSONB NOT NULL DEFAULT '[]'::jsonb,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pendente',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.pedidos_app TO authenticated;
GRANT ALL ON public.pedidos_app TO service_role;

ALTER TABLE public.pedidos_app ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Pedidos App autenticados"
  ON public.pedidos_app FOR ALL
  TO authenticated
  USING (true) WITH CHECK (true);

CREATE INDEX idx_pedidos_app_status ON public.pedidos_app(status, created_at DESC);