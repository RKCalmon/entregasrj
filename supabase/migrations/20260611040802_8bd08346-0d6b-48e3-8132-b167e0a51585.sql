
CREATE TABLE public.categorias (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL UNIQUE,
  prefixo SMALLINT NOT NULL UNIQUE CHECK (prefixo BETWEEN 1 AND 99),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categorias TO authenticated;
GRANT ALL ON public.categorias TO service_role;
ALTER TABLE public.categorias ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Categorias visíveis autenticados" ON public.categorias FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admin/manager gerenciam categorias" ON public.categorias FOR ALL TO authenticated
  USING (public.is_admin_or_manager(auth.uid())) WITH CHECK (public.is_admin_or_manager(auth.uid()));
CREATE TRIGGER categorias_set_updated BEFORE UPDATE ON public.categorias FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

ALTER TABLE public.produtos ADD COLUMN categoria_id UUID REFERENCES public.categorias(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.gerar_codigo_produto(_categoria_id UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_prefixo SMALLINT;
  v_seq INT;
  v_codigo TEXT;
BEGIN
  SELECT prefixo INTO v_prefixo FROM public.categorias WHERE id = _categoria_id;
  IF v_prefixo IS NULL THEN RAISE EXCEPTION 'Categoria não encontrada'; END IF;
  SELECT COALESCE(MAX(CAST(RIGHT(codigo,2) AS INT)),0)+1 INTO v_seq
    FROM public.produtos
    WHERE categoria_id = _categoria_id AND codigo ~ '^[0-9]{4}$';
  IF v_seq > 99 THEN RAISE EXCEPTION 'Limite de 99 produtos por categoria atingido'; END IF;
  v_codigo := LPAD(v_prefixo::TEXT,2,'0') || LPAD(v_seq::TEXT,2,'0');
  RETURN v_codigo;
END; $$;
GRANT EXECUTE ON FUNCTION public.gerar_codigo_produto(UUID) TO authenticated;
