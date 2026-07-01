
CREATE TABLE public.cortesias (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('cortesia','desperdicio')),
  cliente_id UUID REFERENCES public.clientes(id) ON DELETE SET NULL,
  justificativa TEXT NOT NULL,
  total_custo NUMERIC(12,2) NOT NULL DEFAULT 0,
  sessao_caixa_id UUID REFERENCES public.caixa_sessoes(id) ON DELETE SET NULL,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE public.cortesia_itens (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  cortesia_id UUID NOT NULL REFERENCES public.cortesias(id) ON DELETE CASCADE,
  produto_id UUID NOT NULL REFERENCES public.produtos(id),
  quantidade NUMERIC(12,3) NOT NULL,
  preco_custo NUMERIC(12,2) NOT NULL DEFAULT 0
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cortesias TO authenticated;
GRANT ALL ON public.cortesias TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cortesia_itens TO authenticated;
GRANT ALL ON public.cortesia_itens TO service_role;
ALTER TABLE public.cortesias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cortesia_itens ENABLE ROW LEVEL SECURITY;
CREATE POLICY "auth manage cortesias" ON public.cortesias FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "auth manage cortesia_itens" ON public.cortesia_itens FOR ALL TO authenticated USING (true) WITH CHECK (true);
