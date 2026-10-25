-- Deve retornar 1: clientes não podem atualizar cadastros ou fabricar avisos diretamente.
SELECT 1 / CASE WHEN count(*) = 2 THEN 1 ELSE 0 END AS escrita_reservada_equipe
FROM pg_policies
WHERE schemaname='public' AND tablename IN ('clientes','notificacoes')
  AND cmd='ALL' AND qual LIKE '%NOT has_role(auth.uid(), ''cliente''%'
  AND with_check LIKE '%NOT has_role(auth.uid(), ''cliente''%';

-- A edição é autenticada e não está disponível para visitantes.
SELECT 1 / CASE WHEN
  has_function_privilege('authenticated','public.atualizar_meu_cadastro(jsonb)','EXECUTE')
  AND NOT has_function_privilege('anon','public.atualizar_meu_cadastro(jsonb)','EXECUTE')
THEN 1 ELSE 0 END AS edicao_autenticada;