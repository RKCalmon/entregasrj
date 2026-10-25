ALTER TABLE public.produtos ADD COLUMN IF NOT EXISTS mostrar_detalhes boolean NOT NULL DEFAULT false;
ALTER TABLE public.produtos ADD COLUMN IF NOT EXISTS detalhes text;
ALTER TABLE public.produtos ADD COLUMN IF NOT EXISTS imagem_url text;
CREATE POLICY "Imagens de produtos publicas" ON storage.objects FOR SELECT USING (bucket_id = 'produtos');
CREATE POLICY "Equipe envia imagens de produtos" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'produtos' AND NOT public.has_role(auth.uid(), 'cliente'));
CREATE POLICY "Equipe atualiza imagens de produtos" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'produtos' AND NOT public.has_role(auth.uid(), 'cliente'));
CREATE POLICY "Equipe remove imagens de produtos" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'produtos' AND NOT public.has_role(auth.uid(), 'cliente'));