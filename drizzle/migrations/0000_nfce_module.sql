ALTER TABLE public.empresa_config
  ADD COLUMN IF NOT EXISTS nfce_habilitado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS nfce_ambiente text NOT NULL DEFAULT 'homologacao',
  ADD COLUMN IF NOT EXISTS inscricao_estadual text;
ALTER TABLE public.produtos
  ADD COLUMN IF NOT EXISTS ncm text,
  ADD COLUMN IF NOT EXISTS cfop text DEFAULT '5102';

CREATE TABLE public.nfce_notas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deposito_id uuid NOT NULL REFERENCES public.depositos(id) ON DELETE CASCADE,
  venda_id uuid NOT NULL REFERENCES public.vendas(id) ON DELETE CASCADE,
  ref text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'processando',
  ambiente text NOT NULL DEFAULT 'homologacao',
  numero text,
  serie text,
  chave text,
  url_danfe text,
  qrcode_url text,
  mensagem text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.nfce_notas TO authenticated;
GRANT ALL ON public.nfce_notas TO service_role;
ALTER TABLE public.nfce_notas ENABLE ROW LEVEL SECURITY;
CREATE POLICY "nfce por deposito" ON public.nfce_notas FOR ALL TO authenticated
  USING (public.pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (public.pertence_deposito(auth.uid(), deposito_id));