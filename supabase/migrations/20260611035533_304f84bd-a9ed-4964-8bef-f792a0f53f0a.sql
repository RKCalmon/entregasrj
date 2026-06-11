
CREATE TABLE IF NOT EXISTS public.empresa_config (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
  razao_social TEXT,
  nome_fantasia TEXT,
  cnpj TEXT,
  telefone TEXT,
  whatsapp TEXT,
  email TEXT,
  cep TEXT,
  logradouro TEXT,
  numero TEXT,
  complemento TEXT,
  bairro TEXT,
  cidade TEXT,
  uf TEXT,
  logo_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.empresa_config TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.empresa_config TO authenticated;
GRANT ALL ON public.empresa_config TO service_role;

ALTER TABLE public.empresa_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "anyone can read empresa" ON public.empresa_config FOR SELECT USING (true);
CREATE POLICY "admin can insert empresa" ON public.empresa_config FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY "admin can update empresa" ON public.empresa_config FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY "admin can delete empresa" ON public.empresa_config FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));

CREATE TRIGGER trg_empresa_config_updated_at BEFORE UPDATE ON public.empresa_config FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

INSERT INTO public.empresa_config (id) VALUES (true) ON CONFLICT DO NOTHING;

CREATE POLICY "empresa bucket read" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'empresa');
CREATE POLICY "empresa bucket insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'empresa' AND public.has_role(auth.uid(),'admin'));
CREATE POLICY "empresa bucket update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'empresa' AND public.has_role(auth.uid(),'admin'));
CREATE POLICY "empresa bucket delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'empresa' AND public.has_role(auth.uid(),'admin'));
