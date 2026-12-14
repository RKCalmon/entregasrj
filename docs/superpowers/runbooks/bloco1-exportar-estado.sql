-- Bloco 1: exporta o estado de segurança do banco. SOMENTE LEITURA (só SELECT).
--
-- Uso: colar inteiro no SQL editor do Lovable Cloud (Database → Manage) e rodar.
-- Sai uma única tabela com 4 colunas (secao, objeto, hash, detalhe):
--   * as primeiras linhas têm secao = '0-resumo': uma por seção, com a quantidade de
--     objetos (detalhe) e um hash da seção inteira (hash). É o que se compara primeiro
--     com os valores esperados do runbook;
--   * as demais listam cada objeto: políticas (public, storage, realtime), RLS,
--     grants de tabela, coluna e função para PUBLIC/anon/authenticated/service_role,
--     definição de cada função do schema public (inclusive as SECURITY DEFINER),
--     gatilhos, colunas, visões, tipos enum, índices, restrições, publicação do
--     realtime, a execução padrão das funções novas do postgres e version().
-- Exporte o resultado em CSV e guarde (ex.: bloco1-estado-lovable-antes.csv).
--
-- Os hashes usam ordenação COLLATE "C", então não dependem do idioma do banco, e
-- ignoram \r (fim de linha CRLF ou LF no corpo das funções dá o mesmo hash).
-- A linha 'versao' não entra no resumo (muda de um servidor para outro), e o privilégio
-- MAINTAIN (só do Postgres 17) fica de fora dos grants de tabela.
-- Funções e objetos de extensões ficam de fora.
WITH
funcoes AS (
  SELECT p.oid, p.oid::regprocedure::text AS assinatura, p.proowner, p.proacl
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    AND p.prokind IN ('f', 'p')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d
                     WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
),
relacoes AS (
  SELECT c.oid, c.relname::text AS relname, c.relkind, c.relacl, c.relowner,
         c.relrowsecurity, c.relforcerowsecurity
  FROM pg_class c
  WHERE c.relnamespace = 'public'::regnamespace
    AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d
                     WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
),
estado(secao, objeto, detalhe) AS (
  SELECT 'versao', 'postgres', version()

  UNION ALL
  SELECT 'politica',
         pol.schemaname || '.' || pol.tablename || '.' || pol.policyname,
         concat_ws(' | ', pol.permissive,
                   (SELECT string_agg(r, ',' ORDER BY r COLLATE "C") FROM unnest(pol.roles) r),
                   pol.cmd, coalesce(pol.qual, '-'), coalesce(pol.with_check, '-'))
  FROM pg_policies pol
  WHERE pol.schemaname IN ('public', 'storage', 'realtime')

  UNION ALL
  SELECT 'rls', r.relname,
         'rls=' || r.relrowsecurity || ' force=' || r.relforcerowsecurity
  FROM relacoes r
  WHERE r.relkind IN ('r', 'p')

  UNION ALL
  SELECT 'grant_tabela', g.relname || ' -> ' || g.grantee,
         string_agg(g.privilegio, ',' ORDER BY g.privilegio COLLATE "C")
  FROM (
    SELECT r.relname,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
           a.privilege_type || CASE WHEN a.is_grantable THEN '*' ELSE '' END AS privilegio
    FROM relacoes r,
         aclexplode(coalesce(r.relacl, acldefault(CASE WHEN r.relkind = 'S' THEN 's' ELSE 'r' END::"char", r.relowner))) a
  ) g
  WHERE g.grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
    AND g.privilegio NOT LIKE 'MAINTAIN%'  -- só existe no Postgres 17; fora para comparar com o 15
  GROUP BY g.relname, g.grantee

  UNION ALL
  SELECT 'grant_coluna', g.relname || '.' || g.attname || ' -> ' || g.grantee,
         string_agg(g.privilegio, ',' ORDER BY g.privilegio COLLATE "C")
  FROM (
    SELECT r.relname, att.attname::text AS attname,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
           a.privilege_type || CASE WHEN a.is_grantable THEN '*' ELSE '' END AS privilegio
    FROM relacoes r
    JOIN pg_attribute att ON att.attrelid = r.oid AND att.attnum > 0
                         AND NOT att.attisdropped AND att.attacl IS NOT NULL,
         aclexplode(att.attacl) a
  ) g
  WHERE g.grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
  GROUP BY g.relname, g.attname, g.grantee

  UNION ALL
  SELECT 'grant_funcao', g.assinatura || ' -> ' || g.grantee,
         string_agg(g.privilegio, ',' ORDER BY g.privilegio COLLATE "C")
  FROM (
    SELECT f.assinatura,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
           a.privilege_type || CASE WHEN a.is_grantable THEN '*' ELSE '' END AS privilegio
    FROM funcoes f, aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
  ) g
  WHERE g.grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
  GROUP BY g.assinatura, g.grantee

  UNION ALL
  SELECT 'funcao', f.assinatura, pg_get_functiondef(f.oid)
  FROM funcoes f

  UNION ALL
  SELECT 'gatilho', n.nspname || '.' || c.relname || '.' || t.tgname,
         pg_get_triggerdef(t.oid) || ' [enabled=' || t.tgenabled::text || ']'
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_proc p ON p.oid = t.tgfoid
  WHERE NOT t.tgisinternal
    AND (n.nspname = 'public' OR p.pronamespace = 'public'::regnamespace)

  UNION ALL
  SELECT 'coluna', r.relname || '.' || att.attname,
         format_type(att.atttypid, att.atttypmod)
           || CASE WHEN att.attnotnull THEN ' not null' ELSE ' null' END
           || coalesce(' default ' || pg_get_expr(ad.adbin, ad.adrelid), '')
  FROM relacoes r
  JOIN pg_attribute att ON att.attrelid = r.oid AND att.attnum > 0 AND NOT att.attisdropped
  LEFT JOIN pg_attrdef ad ON ad.adrelid = att.attrelid AND ad.adnum = att.attnum
  WHERE r.relkind IN ('r', 'p')

  UNION ALL
  SELECT 'visao', r.relname, pg_get_viewdef(r.oid)
  FROM relacoes r
  WHERE r.relkind IN ('v', 'm')

  UNION ALL
  SELECT 'tipo', t.typname::text,
         string_agg(e.enumlabel::text, ',' ORDER BY e.enumsortorder)
  FROM pg_type t
  JOIN pg_enum e ON e.enumtypid = t.oid
  WHERE t.typnamespace = 'public'::regnamespace
  GROUP BY t.typname

  UNION ALL
  SELECT 'indice', i.tablename || '.' || i.indexname, i.indexdef
  FROM pg_indexes i
  WHERE i.schemaname = 'public'

  UNION ALL
  SELECT 'restricao', r.relname || '.' || con.conname, pg_get_constraintdef(con.oid)
  FROM pg_constraint con
  JOIN relacoes r ON r.oid = con.conrelid

  UNION ALL
  SELECT 'publicacao', pt.pubname || '.' || pt.schemaname || '.' || pt.tablename, ''
  FROM pg_publication_tables pt
  WHERE pt.schemaname = 'public'

  UNION ALL
  -- Execução que uma função nova do postgres ganha ao nascer: a padrão de todos os schemas
  -- (sem linha própria vale a do Postgres, EXECUTE para PUBLIC) e a do schema public.
  SELECT 'acl_padrao', 'postgres.' || e.escopo || '.funcoes',
         coalesce((SELECT string_agg(x.grantee || ':' || x.privilegio, ',' ORDER BY x.grantee COLLATE "C", x.privilegio COLLATE "C")
                     FROM (SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
                                  a.privilege_type || CASE WHEN a.is_grantable THEN '*' ELSE '' END AS privilegio
                             FROM aclexplode(e.acl) a) x
                    WHERE x.grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')), '')
  FROM (
    SELECT '(todos)' AS escopo,
           coalesce((SELECT d.defaclacl FROM pg_default_acl d
                      WHERE d.defaclrole = 'postgres'::regrole AND d.defaclnamespace = 0 AND d.defaclobjtype = 'f'),
                    acldefault('f', 'postgres'::regrole)) AS acl
    UNION ALL
    SELECT 'public',
           (SELECT d.defaclacl FROM pg_default_acl d
             WHERE d.defaclrole = 'postgres'::regrole AND d.defaclnamespace = 'public'::regnamespace AND d.defaclobjtype = 'f')
  ) e
),
-- Sem \r: o corpo das funções guarda as quebras de linha do arquivo de origem
-- (CRLF num checkout do Windows, LF no Lovable), o que não muda nada no banco.
normalizado AS (
  SELECT secao, objeto, replace(coalesce(detalhe, ''), E'\r', '') AS detalhe FROM estado
)
SELECT saida.secao, saida.objeto, saida.hash, saida.detalhe
FROM (
SELECT '0-resumo' AS secao,
       e.secao AS objeto,
       md5(string_agg(e.objeto || '=' || md5(e.detalhe), E'\n' ORDER BY e.objeto COLLATE "C")) AS hash,
       count(*)::text AS detalhe
FROM normalizado e
WHERE e.secao <> 'versao'
GROUP BY e.secao
UNION ALL
SELECT e.secao, e.objeto, md5(e.detalhe), e.detalhe
FROM normalizado e
) saida
ORDER BY saida.secao COLLATE "C", saida.objeto COLLATE "C";
