-- Bloco 1, revisão final (I5): toda função nova do app nasce fechada.
-- O Supabase dá EXECUTE de toda função nova a PUBLIC (padrão do Postgres) e a anon e
-- authenticated (privilégio padrão do schema public). Uma migração futura que crie uma função
-- e esqueça o REVOKE deixaria a função aberta para qualquer pessoa, até sem login.
-- Agora, para as funções criadas pelo postgres (o dono de todas as funções do app; é o papel
-- do SQL editor e das migrações):
--   * PUBLIC, anon e authenticated deixam de receber EXECUTE automaticamente;
--   * service_role continua recebendo (as funções só do servidor funcionam sem GRANT);
--   * o que o navegador chama precisa de GRANT EXECUTE ... TO authenticated (ou anon)
--     explícito, como manda o AGENTS.md.
-- O supabase_admin também tem privilégios padrão em public, mas só ele pode mudá-los e ele não
-- cria funções do app. Funções que já existem não mudam.
-- Idempotente: pode rodar de novo sem estragar nada.
DO $$
BEGIN
  IF NOT pg_has_role(current_user, 'postgres', 'MEMBER') THEN
    RAISE WARNING 'Privilégios padrão do postgres não alterados: rode esta migração como postgres.';
    RETURN;
  END IF;
  -- Por schema: tira o que o Supabase dá em public a anon e authenticated.
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
  -- PUBLIC vem do padrão global do Postgres: só sai sem IN SCHEMA (vale para os schemas do postgres).
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
END $$;
