DROP POLICY IF EXISTS "empresa leitura pública" ON public.empresa_config;
CREATE POLICY "empresa leitura dados públicos" ON public.empresa_config FOR SELECT TO anon, authenticated USING (deposito_id IS NOT NULL);

REVOKE SELECT ON public.empresa_config FROM anon, authenticated;
GRANT SELECT (razao_social, nome_fantasia, cnpj, telefone, whatsapp, cep, logradouro, numero, complemento, bairro, cidade, uf, logo_url, created_at, updated_at, mensagem_fale_conosco, data_limite_acesso, taxa_entrega_padrao, distancia_maxima_km, deposito_id, slogan, nfce_habilitado, nfce_ambiente, inscricao_estadual, entregas_habilitadas, mensagem_boas_vindas, faixa_1_km, faixa_1_taxa, faixa_2_km, faixa_2_taxa, faixa_3_km, faixa_3_taxa) ON public.empresa_config TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.empresa_config_email(p_deposito uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.email FROM public.empresa_config e
  WHERE e.deposito_id = p_deposito
    AND auth.uid() IS NOT NULL
    AND (public.is_super_admin(auth.uid()) OR (public.pertence_deposito(auth.uid(), p_deposito) AND NOT public.has_role(auth.uid(), 'cliente'::app_role)))
$$;
REVOKE EXECUTE ON FUNCTION public.empresa_config_email(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.empresa_config_email(uuid) TO authenticated;

DROP POLICY IF EXISTS "Imagens de produtos publicas" ON storage.objects;
DROP POLICY IF EXISTS "empresa bucket read" ON storage.objects;
CREATE POLICY "empresa bucket read equipe" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'empresa' AND NOT public.has_role(auth.uid(), 'cliente'::app_role) AND owner_id = (select auth.uid()::text));