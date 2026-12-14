-- Bloco 1, revisão final (I4): imagens dos buckets empresa e produtos por nível e pela pasta da loja.
-- Antes: no bucket empresa (logo, imagens de produtos e de categorias) gravava e apagava
-- qualquer admin de qualquer loja (has_role admin), sem conferir a pasta, e o gerente não
-- enviava a logo; no bucket produtos gravava e apagava qualquer pessoa que não fosse cliente
-- (entregador e equipe de qualquer loja).
-- Agora (como o bucket pagamentos, 0051):
--   * gravar, sobrescrever e apagar só a equipe da loja ativa (sou_equipe), e só dentro da
--     pasta <deposito_id>/ da loja ativa: <deposito_id>/produtos/..., <deposito_id>/categorias/...;
--   * a subpasta <deposito_id>/logo/ (logo da loja, tela Configurações) só gerente ou admin;
--   * entregador, cliente e sem login não gravam;
--   * a leitura não muda: os links assinados já gerados continuam valendo;
--   * objetos antigos fora de uma pasta de loja (logo-<n>.png, categorias/<n>.jpg,
--     produtos/<loja>/<n>.jpg) ficam só leitura. São dados de teste; um envio novo da tela
--     grava na pasta certa.
-- Idempotente: pode rodar de novo sem estragar nada.
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'storage.objects não existe; políticas dos buckets empresa e produtos não aplicadas.';
    RETURN;
  END IF;
  DROP POLICY IF EXISTS "empresa bucket insert" ON storage.objects;
  DROP POLICY IF EXISTS "empresa bucket update" ON storage.objects;
  DROP POLICY IF EXISTS "empresa bucket delete" ON storage.objects;
  DROP POLICY IF EXISTS "Equipe envia imagens de produtos" ON storage.objects;
  DROP POLICY IF EXISTS "Equipe atualiza imagens de produtos" ON storage.objects;
  DROP POLICY IF EXISTS "Equipe remove imagens de produtos" ON storage.objects;
  DROP POLICY IF EXISTS "Equipe envia imagens da loja ativa" ON storage.objects;
  DROP POLICY IF EXISTS "Equipe atualiza imagens da loja ativa" ON storage.objects;
  DROP POLICY IF EXISTS "Equipe remove imagens da loja ativa" ON storage.objects;
  EXECUTE $p$
    CREATE POLICY "Equipe envia imagens da loja ativa" ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id IN ('empresa', 'produtos')
                  AND (storage.foldername(name))[1] = ((select public.deposito_ativo((select auth.uid()))))::text
                  AND (select public.sou_equipe())
                  AND ((storage.foldername(name))[2] IS DISTINCT FROM 'logo' OR (select public.sou_gerente())))
  $p$;
  EXECUTE $p$
    CREATE POLICY "Equipe atualiza imagens da loja ativa" ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id IN ('empresa', 'produtos')
             AND (storage.foldername(name))[1] = ((select public.deposito_ativo((select auth.uid()))))::text
             AND (select public.sou_equipe())
             AND ((storage.foldername(name))[2] IS DISTINCT FROM 'logo' OR (select public.sou_gerente())))
      WITH CHECK (bucket_id IN ('empresa', 'produtos')
                  AND (storage.foldername(name))[1] = ((select public.deposito_ativo((select auth.uid()))))::text
                  AND (select public.sou_equipe())
                  AND ((storage.foldername(name))[2] IS DISTINCT FROM 'logo' OR (select public.sou_gerente())))
  $p$;
  EXECUTE $p$
    CREATE POLICY "Equipe remove imagens da loja ativa" ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id IN ('empresa', 'produtos')
             AND (storage.foldername(name))[1] = ((select public.deposito_ativo((select auth.uid()))))::text
             AND (select public.sou_equipe())
             AND ((storage.foldername(name))[2] IS DISTINCT FROM 'logo' OR (select public.sou_gerente())))
  $p$;
END $$;
