
CREATE TABLE public.subcategorias (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  categoria_id UUID NOT NULL REFERENCES public.categorias(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (categoria_id, nome)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subcategorias TO authenticated;
GRANT SELECT ON public.subcategorias TO anon;
GRANT ALL ON public.subcategorias TO service_role;
ALTER TABLE public.subcategorias ENABLE ROW LEVEL SECURITY;
CREATE POLICY "subcategorias_select_all" ON public.subcategorias FOR SELECT USING (true);
CREATE POLICY "subcategorias_write_auth" ON public.subcategorias FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE TRIGGER subcategorias_updated_at BEFORE UPDATE ON public.subcategorias FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

ALTER TABLE public.produtos ADD COLUMN IF NOT EXISTS subcategoria_id UUID REFERENCES public.subcategorias(id) ON DELETE SET NULL;
