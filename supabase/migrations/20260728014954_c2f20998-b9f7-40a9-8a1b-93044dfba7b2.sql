
CREATE TABLE public.cliente_enderecos (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  rotulo TEXT,
  cep TEXT,
  logradouro TEXT NOT NULL,
  numero TEXT NOT NULL,
  complemento TEXT,
  bairro TEXT NOT NULL,
  cidade TEXT NOT NULL,
  uf TEXT NOT NULL,
  ponto_referencia TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.cliente_enderecos TO authenticated;
GRANT ALL ON public.cliente_enderecos TO service_role;

ALTER TABLE public.cliente_enderecos ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enderecos para autenticados"
  ON public.cliente_enderecos
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE TRIGGER cliente_enderecos_set_updated_at
  BEFORE UPDATE ON public.cliente_enderecos
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE INDEX cliente_enderecos_cliente_idx ON public.cliente_enderecos(cliente_id);
