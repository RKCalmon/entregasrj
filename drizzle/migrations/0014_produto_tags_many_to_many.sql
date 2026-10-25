CREATE TABLE public.produto_tags (
  produto_id uuid NOT NULL REFERENCES public.produtos(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES public.tags(id) ON DELETE CASCADE,
  deposito_id uuid NOT NULL REFERENCES public.depositos(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (produto_id, tag_id)
);

CREATE INDEX produto_tags_tag_idx ON public.produto_tags(tag_id);
CREATE INDEX produto_tags_deposito_idx ON public.produto_tags(deposito_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.produto_tags TO authenticated;
GRANT ALL ON public.produto_tags TO service_role;

ALTER TABLE public.produto_tags ENABLE ROW LEVEL SECURITY;

CREATE POLICY produto_tags_deposito
  ON public.produto_tags
  FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));

CREATE TRIGGER trg_dep_produto_tags_produto
  BEFORE INSERT OR UPDATE ON public.produto_tags
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('produto_id','produtos');

CREATE TRIGGER trg_dep_produto_tags_tag
  BEFORE INSERT OR UPDATE ON public.produto_tags
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('tag_id','tags');

-- Backfill: cada vínculo antigo (uma tag por produto) vira uma linha na nova tabela.
INSERT INTO public.produto_tags (produto_id, tag_id, deposito_id)
SELECT p.id, p.tag_id, p.deposito_id
FROM public.produtos p
WHERE p.tag_id IS NOT NULL
ON CONFLICT (produto_id, tag_id) DO NOTHING;

COMMENT ON COLUMN public.produtos.tag_id IS 'DEPRECATED: replaced by produto_tags (muitos-para-muitos); manter apenas para leitura legacy.';