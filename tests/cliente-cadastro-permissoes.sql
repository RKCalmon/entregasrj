-- Deve retornar 1: clientes não podem atualizar cadastros ou fabricar avisos diretamente.
-- Desde 0051 a escrita em clientes e notificacoes exige equipe da loja ativa (sou_equipe()):
-- a política da equipe existe nas duas tabelas e nenhuma outra política de escrita dispensa a equipe.
-- Desde a Task 8 ninguém logado insere notificacoes (só o servidor e as funções): a equipe só
-- altera e apaga os avisos da loja ativa.
SELECT 1 / CASE WHEN
  (SELECT count(*) FROM pg_policies
    WHERE schemaname='public' AND tablename = 'clientes'
      AND cmd='ALL' AND qual LIKE '%sou_equipe()%' AND with_check LIKE '%sou_equipe()%') = 1
  AND (SELECT count(*) FROM pg_policies
    WHERE schemaname='public' AND tablename = 'notificacoes'
      AND cmd IN ('UPDATE','DELETE') AND qual LIKE '%sou_equipe()%') = 2
  AND NOT EXISTS (SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename = 'notificacoes' AND cmd IN ('ALL','INSERT'))
  AND NOT EXISTS (SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename IN ('clientes','notificacoes')
      AND cmd IN ('ALL','INSERT','UPDATE','DELETE')
      AND (coalesce(qual, 'sou_equipe()') NOT LIKE '%sou_equipe()%'
           OR coalesce(with_check, 'sou_equipe()') NOT LIKE '%sou_equipe()%'))
THEN 1 ELSE 0 END AS escrita_reservada_equipe;

-- A edição é autenticada e não está disponível para visitantes.
SELECT 1 / CASE WHEN
  has_function_privilege('authenticated','public.atualizar_meu_cadastro(jsonb)','EXECUTE')
  AND NOT has_function_privilege('anon','public.atualizar_meu_cadastro(jsonb)','EXECUTE')
THEN 1 ELSE 0 END AS edicao_autenticada;