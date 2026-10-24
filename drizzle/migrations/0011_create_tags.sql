CREATE TABLE public.tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deposito_id UUID NOT NULL REFERENCES public.depositos(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  modo_preco TEXT NOT NULL DEFAULT 'deposito',
  habilitada BOOLEAN NOT NULL DEFAULT true,
  ordem INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (deposito_id, nome)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tags TO authenticated;
GRANT ALL ON public.tags TO service_role;

ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tags_deposito" ON public.tags FOR ALL TO authenticated
  USING (deposito_id = public.deposito_atual_usuario())
  WITH CHECK (deposito_id = public.deposito_atual_usuario());

CREATE TRIGGER trg_tags_updated_at BEFORE UPDATE ON public.tags
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE OR REPLACE FUNCTION public.inicializar_tags_deposito()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.tags (deposito_id, nome, modo_preco, ordem) VALUES
    (NEW.id, 'BEBIDAS SEM GELO', 'deposito', 1),
    (NEW.id, 'BEBIDAS GELADAS', 'loja', 2)
  ON CONFLICT (deposito_id, nome) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_inicializar_tags AFTER INSERT ON public.depositos
  FOR EACH ROW EXECUTE FUNCTION public.inicializar_tags_deposito();

INSERT INTO public.tags (deposito_id, nome, modo_preco, ordem)
SELECT d.id, t.nome, t.modo_preco, t.ordem
FROM public.depositos d
CROSS JOIN (VALUES ('BEBIDAS SEM GELO', 'deposito', 1), ('BEBIDAS GELADAS', 'loja', 2)) AS t(nome, modo_preco, ordem)
ON CONFLICT (deposito_id, nome) DO NOTHING;