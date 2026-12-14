-- Bloco 1, Task 4: políticas por nível (seção 4 do spec 2026-12-14-seguranca-acessos).
-- Tudo sempre só na loja ativa (deposito_ativo(auth.uid())):
--   * Operação: equipe (admin, gerente, equipe ou Master) lê e grava.
--   * Gestão: equipe lê cargos e empresa_config; só gerente grava; funcionários só gerente
--     (a equipe usa equipe_resumo()).
--   * Contas a pagar (e anexos) só gerente; auditoria só gerente lê, ninguém grava direto.
--   * Cliente: lê só as próprias linhas; nos endereços também grava.
--   * Entregador: nenhuma tabela direta (o portal usa as funções SECURITY DEFINER dele).
--   * usuario_depositos e push_subscriptions: só as próprias linhas.
-- Idempotente: pode rodar de novo sem estragar nada.

-- 1) Remove as políticas atuais das tabelas da seção 4.
--    Lista conferida em pg_policies no banco local (depois do reset com 0001..0050):
DROP POLICY IF EXISTS "auditoria_insert" ON public.auditoria;
DROP POLICY IF EXISTS "auditoria_select" ON public.auditoria;
DROP POLICY IF EXISTS "caixa_auditoria_leitura" ON public.caixa_auditoria;
DROP POLICY IF EXISTS "Dep tenant all" ON public.caixa_movimentos;
DROP POLICY IF EXISTS "Dep tenant all" ON public.caixa_sessoes;
DROP POLICY IF EXISTS "Cargos gerenciados" ON public.cargos;
DROP POLICY IF EXISTS "Cargos visíveis" ON public.cargos;
DROP POLICY IF EXISTS "Dep tenant all" ON public.categorias;
DROP POLICY IF EXISTS "Dep tenant all" ON public.cliente_enderecos;
DROP POLICY IF EXISTS "Dep tenant all" ON public.cliente_lancamentos;
DROP POLICY IF EXISTS "Clientes leitura deposito" ON public.clientes;   -- 0017
DROP POLICY IF EXISTS "Equipe gerencia clientes" ON public.clientes;    -- 0017
DROP POLICY IF EXISTS "Dep tenant all" ON public.cortesia_itens;
DROP POLICY IF EXISTS "Dep tenant all" ON public.cortesias;
DROP POLICY IF EXISTS "Master gerencia depósitos" ON public.depositos;
DROP POLICY IF EXISTS "Ver depósitos aos quais pertence" ON public.depositos;
DROP POLICY IF EXISTS "Ver depósitos pública" ON public.depositos;
DROP POLICY IF EXISTS "empresa gerenciada admin" ON public.empresa_config;
DROP POLICY IF EXISTS "empresa leitura dados públicos" ON public.empresa_config;  -- anon lia tudo
DROP POLICY IF EXISTS "Dep tenant all" ON public.entregas;
DROP POLICY IF EXISTS "Dep tenant all" ON public.estoque_movimentos;
DROP POLICY IF EXISTS "Dep tenant all" ON public.fornecedores;
DROP POLICY IF EXISTS "Dep tenant all" ON public.funcionarios;
DROP POLICY IF EXISTS "nfce por deposito" ON public.nfce_notas;
DROP POLICY IF EXISTS "Equipe avisos deposito" ON public.notificacoes;  -- 0017
DROP POLICY IF EXISTS "pagamentos_deposito" ON public.pagamentos;
DROP POLICY IF EXISTS "pag_rec_deposito" ON public.pagamentos_recorrentes;
DROP POLICY IF EXISTS "Dep tenant all" ON public.pedidos_app;
DROP POLICY IF EXISTS "produto_tags_deposito" ON public.produto_tags;
DROP POLICY IF EXISTS "Dep tenant all" ON public.produtos;
DROP POLICY IF EXISTS "own push delete" ON public.push_subscriptions;
DROP POLICY IF EXISTS "own push insert" ON public.push_subscriptions;
DROP POLICY IF EXISTS "own push select" ON public.push_subscriptions;
DROP POLICY IF EXISTS "own push update" ON public.push_subscriptions;
DROP POLICY IF EXISTS "Dep tenant all" ON public.subcategorias;
DROP POLICY IF EXISTS "tags_deposito" ON public.tags;
DROP POLICY IF EXISTS "Master gerencia vínculos" ON public.usuario_depositos;
DROP POLICY IF EXISTS "Ver próprios vínculos" ON public.usuario_depositos;
DROP POLICY IF EXISTS "Dep tenant all" ON public.venda_itens;
DROP POLICY IF EXISTS "Dep tenant all" ON public.vendas;

--    E remove QUALQUER outra política dessas tabelas (inclusive as recriadas abaixo, numa
--    segunda execução). Troca consciente: uma política criada só no banco remoto (fora do
--    repositório) nestas tabelas também some, para não deixar um furo aberto; se alguma
--    delas era necessária, ela precisa voltar numa migração própria, no modelo por nível.
DO $$
DECLARE pol record;
BEGIN
  FOR pol IN
    SELECT tablename, policyname FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename IN (
         'vendas', 'venda_itens', 'caixa_sessoes', 'caixa_movimentos', 'estoque_movimentos',
         'cortesias', 'cortesia_itens', 'produtos', 'categorias', 'subcategorias', 'tags',
         'produto_tags', 'fornecedores', 'clientes', 'cliente_enderecos', 'cliente_lancamentos',
         'entregas', 'pedidos_app', 'nfce_notas', 'notificacoes',
         'funcionarios', 'cargos', 'empresa_config',
         'pagamentos', 'pagamentos_recorrentes', 'auditoria', 'caixa_auditoria',
         'usuario_depositos', 'push_subscriptions', 'depositos')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

-- 2) Operação: equipe da loja ativa lê e grava.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'vendas', 'venda_itens', 'caixa_sessoes', 'caixa_movimentos', 'estoque_movimentos',
    'cortesias', 'cortesia_itens', 'produtos', 'categorias', 'subcategorias', 'tags',
    'produto_tags', 'fornecedores', 'clientes', 'cliente_enderecos', 'cliente_lancamentos',
    'entregas', 'nfce_notas']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Equipe opera a loja ativa" ON public.%I FOR ALL TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe())) '
      'WITH CHECK (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe()))',
      t);
  END LOOP;
  -- Pedidos do app e avisos (Task 8): o pedido (de cliente logado, funcionário ou visitante)
  -- e o aviso "novo_pedido_app" são gravados só pelo servidor (service_role), que confere
  -- preço, taxa, loja e permissão; os outros avisos vêm de funções SECURITY DEFINER. Nenhum
  -- usuário logado insere direto; a equipe lê, altera e apaga os da loja ativa.
  FOREACH t IN ARRAY ARRAY['pedidos_app', 'notificacoes'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Equipe altera na loja ativa" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Equipe apaga na loja ativa" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Equipe lê a loja ativa" ON public.%I FOR SELECT TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe()))',
      t);
    EXECUTE format(
      'CREATE POLICY "Equipe altera na loja ativa" ON public.%I FOR UPDATE TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe())) '
      'WITH CHECK (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe()))',
      t);
    EXECUTE format(
      'CREATE POLICY "Equipe apaga na loja ativa" ON public.%I FOR DELETE TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe()))',
      t);
  END LOOP;
END $$;
REVOKE INSERT ON public.pedidos_app, public.notificacoes FROM PUBLIC, anon, authenticated;

-- 3) Cliente: só as próprias linhas na loja ativa (cadastro com portal_usuario_id = ele).
--    As subconsultas em clientes/vendas passam pelas políticas dessas tabelas, que não
--    voltam a estas (sem recursão).
DROP POLICY IF EXISTS "Cliente lê o próprio cadastro" ON public.clientes;
CREATE POLICY "Cliente lê o próprio cadastro" ON public.clientes FOR SELECT TO authenticated
  USING (portal_usuario_id = (select auth.uid())
         AND deposito_id = (select public.deposito_ativo((select auth.uid()))));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vendas', 'pedidos_app', 'cliente_lancamentos'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Cliente lê as próprias linhas" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Cliente lê as próprias linhas" ON public.%I FOR SELECT TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) '
      'AND cliente_id IN (SELECT c.id FROM public.clientes c '
      'WHERE c.portal_usuario_id = (select auth.uid()) '
      'AND c.deposito_id = (select public.deposito_ativo((select auth.uid())))))',
      t);
  END LOOP;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['venda_itens', 'entregas'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Cliente lê as próprias linhas" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Cliente lê as próprias linhas" ON public.%I FOR SELECT TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) '
      'AND venda_id IN (SELECT v.id FROM public.vendas v '
      'WHERE v.deposito_id = (select public.deposito_ativo((select auth.uid()))) '
      'AND v.cliente_id IN (SELECT c.id FROM public.clientes c '
      'WHERE c.portal_usuario_id = (select auth.uid()) '
      'AND c.deposito_id = (select public.deposito_ativo((select auth.uid()))))))',
      t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Cliente grava os próprios endereços" ON public.cliente_enderecos;
CREATE POLICY "Cliente grava os próprios endereços" ON public.cliente_enderecos FOR ALL TO authenticated
  USING (deposito_id = (select public.deposito_ativo((select auth.uid())))
         AND cliente_id IN (SELECT c.id FROM public.clientes c
                             WHERE c.portal_usuario_id = (select auth.uid())
                               AND c.deposito_id = (select public.deposito_ativo((select auth.uid())))))
  WITH CHECK (deposito_id = (select public.deposito_ativo((select auth.uid())))
         AND cliente_id IN (SELECT c.id FROM public.clientes c
                             WHERE c.portal_usuario_id = (select auth.uid())
                               AND c.deposito_id = (select public.deposito_ativo((select auth.uid())))));

-- 4) Gestão: cargos e empresa_config (equipe lê, gerente grava); funcionários só gerente.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cargos', 'empresa_config'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Equipe lê a loja ativa" ON public.%I FOR SELECT TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe()))',
      t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['cargos', 'empresa_config', 'funcionarios', 'pagamentos', 'pagamentos_recorrentes'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Gerente gerencia a loja ativa" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Gerente gerencia a loja ativa" ON public.%I FOR ALL TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_gerente())) '
      'WITH CHECK (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_gerente()))',
      t);
  END LOOP;
  -- 5) Auditoria: só gerente lê. Ninguém insere, altera ou apaga direto: os gatilhos
  --    (tg_auditoria) e registrar_auditoria são SECURITY DEFINER e não dependem de política.
  FOREACH t IN ARRAY ARRAY['auditoria', 'caixa_auditoria'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Gerente lê a auditoria da loja ativa" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Gerente lê a auditoria da loja ativa" ON public.%I FOR SELECT TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_gerente()))',
      t);
  END LOOP;
END $$;

-- 6) Próprias linhas: vínculos (só leitura; quem liga pessoa a loja é o servidor) e avisos.
DROP POLICY IF EXISTS "Lê os próprios vínculos" ON public.usuario_depositos;
CREATE POLICY "Lê os próprios vínculos" ON public.usuario_depositos FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "own push select" ON public.push_subscriptions;
CREATE POLICY "own push select" ON public.push_subscriptions FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));
DROP POLICY IF EXISTS "own push insert" ON public.push_subscriptions;
CREATE POLICY "own push insert" ON public.push_subscriptions FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));
DROP POLICY IF EXISTS "own push update" ON public.push_subscriptions;
CREATE POLICY "own push update" ON public.push_subscriptions FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
DROP POLICY IF EXISTS "own push delete" ON public.push_subscriptions;
CREATE POLICY "own push delete" ON public.push_subscriptions FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

-- 7) Lojas: cada um lê as suas (vínculos), Master lê e grava todas. O que o visitante vê
--    continua como estava (id, nome, slug das ativas); a Task 5 revê o acesso anon.
DROP POLICY IF EXISTS "Lê as próprias lojas" ON public.depositos;
CREATE POLICY "Lê as próprias lojas" ON public.depositos FOR SELECT TO authenticated
  USING ((select public.sou_master())
         OR id IN (SELECT ud.deposito_id FROM public.usuario_depositos ud WHERE ud.user_id = (select auth.uid())));
DROP POLICY IF EXISTS "Master gerencia lojas" ON public.depositos;
CREATE POLICY "Master gerencia lojas" ON public.depositos FOR ALL TO authenticated
  USING ((select public.sou_master())) WITH CHECK ((select public.sou_master()));
DROP POLICY IF EXISTS "Ver depósitos pública" ON public.depositos;
CREATE POLICY "Ver depósitos pública" ON public.depositos FOR SELECT TO anon
  USING (ativo = true);

-- 8) Anexos de contas a pagar (bucket "pagamentos", pasta <deposito_id>/): só gerente da loja ativa.
--    Remove toda política de storage.objects que cite o bucket pagamentos (inclusive a
--    "pagamentos_arquivos_rw" de 0043); as dos outros buckets ficam.
DO $$
DECLARE pol record;
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'storage.objects não existe; políticas do bucket pagamentos não aplicadas.';
    RETURN;
  END IF;
  FOR pol IN
    SELECT policyname FROM pg_policies
     WHERE schemaname = 'storage' AND tablename = 'objects'
       AND (coalesce(qual, '') || ' ' || coalesce(with_check, '')) LIKE '%''pagamentos''%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', pol.policyname);
  END LOOP;
  EXECUTE $p$
    CREATE POLICY "Gerente gerencia anexos de contas a pagar" ON storage.objects FOR ALL TO authenticated
      USING (bucket_id = 'pagamentos'
             AND (storage.foldername(name))[1] = ((select public.deposito_ativo((select auth.uid()))))::text
             AND (select public.sou_gerente()))
      WITH CHECK (bucket_id = 'pagamentos'
             AND (storage.foldername(name))[1] = ((select public.deposito_ativo((select auth.uid()))))::text
             AND (select public.sou_gerente()))
  $p$;
END $$;

-- 9) Funções.

-- Visão resumida da equipe da loja ativa (sem CPF, endereço, salário). Só para a equipe.
CREATE OR REPLACE FUNCTION public.equipe_resumo()
RETURNS TABLE(id uuid, nome text, cargo_id uuid, cargo_nome text, nivel public.nivel_acesso, ativo boolean, user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT f.id, f.nome, f.cargo_id, c.nome, c.nivel, f.ativo, f.user_id
    FROM public.funcionarios f
    LEFT JOIN public.cargos c ON c.id = f.cargo_id
   WHERE public.sou_equipe()
     AND f.deposito_id = public.deposito_ativo(auth.uid())
   ORDER BY f.nome
$$;

-- Campos públicos da configuração da loja (identidade, endereço, contato do "Fale conosco",
-- taxas, entregas e bloqueio). Nunca CNPJ, IE, razão social, e-mail nem configuração de NF-e.
-- R32: whatsapp e mensagem_fale_conosco entram para o "Fale conosco" do cliente.
CREATE OR REPLACE FUNCTION public.empresa_config_publica(_deposito_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'deposito_id', d.id,
    'nome', COALESCE(NULLIF(btrim(e.nome_fantasia), ''), d.nome),
    'logo_url', e.logo_url,
    'slogan', e.slogan,
    'whatsapp', e.whatsapp,
    'mensagem_fale_conosco', e.mensagem_fale_conosco,
    'cep', e.cep,
    'logradouro', e.logradouro,
    'numero', e.numero,
    'complemento', e.complemento,
    'bairro', e.bairro,
    'cidade', e.cidade,
    'uf', e.uf,
    'taxa_entrega_padrao', COALESCE(e.taxa_entrega_padrao, 0),
    'distancia_maxima_km', COALESCE(e.distancia_maxima_km, 0),
    'faixa_1_km', e.faixa_1_km, 'faixa_1_taxa', e.faixa_1_taxa,
    'faixa_2_km', e.faixa_2_km, 'faixa_2_taxa', e.faixa_2_taxa,
    'faixa_3_km', e.faixa_3_km, 'faixa_3_taxa', e.faixa_3_taxa,
    'entregas_habilitadas', COALESCE(e.entregas_habilitadas, true),
    'data_limite_acesso', e.data_limite_acesso,
    'bloqueado', b.bloqueado,
    'mensagem_bloqueio', CASE WHEN b.bloqueado
      THEN 'Entre em contato com o representante da POWER SYS para desbloquear o sistema.' END
  )
  FROM public.depositos d
  LEFT JOIN public.empresa_config e ON e.deposito_id = d.id
  CROSS JOIN LATERAL (
    SELECT COALESCE(e.data_limite_acesso < (now() AT TIME ZONE 'America/Sao_Paulo')::date, false) AS bloqueado
  ) b
  WHERE d.id = _deposito_id
    AND (d.ativo
         OR public.is_super_admin(auth.uid())
         OR EXISTS (SELECT 1 FROM public.usuario_depositos ud
                     WHERE ud.user_id = auth.uid() AND ud.deposito_id = d.id))
$$;

-- Compras do cliente logado na loja ativa (o mesmo que "Meus pedidos" lia direto).
-- O entregador aparece só pelo primeiro nome.
CREATE OR REPLACE FUNCTION public.cliente_historico()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH loja AS (SELECT public.deposito_ativo(auth.uid()) AS id),
  meus AS (
    SELECT c.id FROM public.clientes c, loja
     WHERE auth.uid() IS NOT NULL
       AND c.portal_usuario_id = auth.uid()
       AND c.deposito_id = loja.id
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', v.id,
      'numero', v.numero,
      'tipo', v.tipo,
      'status', v.status,
      'total', v.total,
      'taxa_entrega', v.taxa_entrega,
      'taxa_servico', v.taxa_servico,
      'desconto', v.desconto,
      'forma_pagamento', v.forma_pagamento,
      'finalizada_em', v.finalizada_em,
      'created_at', v.created_at,
      'itens', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'descricao', p.descricao,
                 'quantidade', i.quantidade,
                 'preco_unitario', i.preco_unitario,
                 'observacoes', i.observacoes) ORDER BY i.created_at, i.id), '[]'::jsonb)
          FROM public.venda_itens i
          LEFT JOIN public.produtos p ON p.id = i.produto_id
         WHERE i.venda_id = v.id),
      'entrega', (
        SELECT jsonb_build_object(
                 'id', e.id,
                 'status', e.status,
                 'entregador_primeiro_nome', NULLIF(split_part(btrim(f.nome), ' ', 1), ''))
          FROM public.entregas e
          LEFT JOIN public.funcionarios f ON f.id = e.entregador_id
         WHERE e.venda_id = v.id
         ORDER BY e.created_at DESC
         LIMIT 1)
    ) ORDER BY v.created_at DESC, v.numero DESC), '[]'::jsonb)
  FROM public.vendas v, loja
  WHERE v.deposito_id = loja.id
    AND v.cliente_id IN (SELECT id FROM meus)
$$;

REVOKE ALL ON FUNCTION public.equipe_resumo() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cliente_historico() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.empresa_config_publica(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.equipe_resumo() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cliente_historico() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.empresa_config_publica(uuid) TO anon, authenticated, service_role;

-- 10) Aviso de catálogo em tempo real: cliente e visitante não leem estas tabelas, então
--     o postgres_changes não lhes mandaria nada. Um aviso SEM dados no canal público
--     catalogo:<deposito_id> faz a tela buscar de novo pelas funções públicas (mesmo padrão
--     de rastreio_avisar_atualizacao em 0025, mas com private = false).
--     Um aviso por loja por transação (importação em massa não gera milhares de mensagens).
--     Se o realtime falhar, o erro é ignorado: o aviso nunca bloqueia a gravação.
CREATE OR REPLACE FUNCTION public.tg_catalogo_aviso()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_dep uuid;
  v_chave text;
BEGIN
  FOREACH v_dep IN ARRAY ARRAY[
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN NEW.deposito_id END,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN OLD.deposito_id END]
  LOOP
    CONTINUE WHEN v_dep IS NULL;
    v_chave := 'catalogo_aviso.d' || replace(v_dep::text, '-', '');
    CONTINUE WHEN current_setting(v_chave, true) = '1';
    BEGIN
      PERFORM realtime.send('{}'::jsonb, 'mudou', 'catalogo:' || v_dep::text, false);
      PERFORM set_config(v_chave, '1', true);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_catalogo_aviso() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['produtos', 'produto_tags', 'tags', 'categorias', 'subcategorias',
                           'empresa_config', 'caixa_sessoes'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS tg_catalogo_aviso ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER tg_catalogo_aviso AFTER INSERT OR UPDATE OR DELETE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.tg_catalogo_aviso()', t);
  END LOOP;
END $$;

-- 11) Bloqueio do sistema: empresa_config.data_limite_acesso é a única coluna que decide o
--     bloqueio (SystemBlockGate, useSystemBlocked, cadastro e portal públicos). Só o Master
--     ou o servidor (service_role / sem claim: migrações, seed) a alteram; gerente e admin
--     gravam o resto da configuração. Mesmo padrão do gatilho de profiles (0050).
CREATE OR REPLACE FUNCTION public.tg_empresa_config_proteger_bloqueio()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() IS NOT NULL AND auth.role() <> 'service_role'
     AND NOT COALESCE(public.sou_master(), false)
     AND ((TG_OP = 'INSERT' AND NEW.data_limite_acesso IS NOT NULL)
          OR (TG_OP = 'UPDATE' AND NEW.data_limite_acesso IS DISTINCT FROM OLD.data_limite_acesso)) THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_empresa_config_proteger_bloqueio() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS empresa_config_proteger_bloqueio ON public.empresa_config;
CREATE TRIGGER empresa_config_proteger_bloqueio
  BEFORE INSERT OR UPDATE ON public.empresa_config
  FOR EACH ROW EXECUTE FUNCTION public.tg_empresa_config_proteger_bloqueio();

-- 12) Perfis: cada um lê o próprio; o Master lê todos; admin/gerente leem os perfis das
--     pessoas ligadas (usuario_depositos) à sua loja ativa. Cliente, equipe e entregador não
--     leem CPF/e-mail de mais ninguém (antes, qualquer pessoa que dividisse uma loja lia).
DO $$
DECLARE pol record;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd = 'SELECT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', pol.policyname);
  END LOOP;
END $$;

-- Gerente (ou admin) da loja ativa e a pessoa que TEM IDENTIDADE nela: funcionário ativo
-- (user_id) ou cadastro de cliente (portal_usuario_id). Linha em usuario_depositos sozinha é
-- só a lista de lojas do seletor e não conta (R17). SECURITY DEFINER para não depender do RLS
-- das tabelas consultadas; devolve false para quem não é gerente.
CREATE OR REPLACE FUNCTION public.ligado_a_minha_loja(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.sou_gerente()
     AND (EXISTS (SELECT 1 FROM public.funcionarios f
                   WHERE f.user_id = _user_id AND f.ativo
                     AND f.deposito_id = public.deposito_ativo(auth.uid()))
          OR EXISTS (SELECT 1 FROM public.clientes c
                      WHERE c.portal_usuario_id = _user_id
                        AND c.deposito_id = public.deposito_ativo(auth.uid())))
$$;
REVOKE ALL ON FUNCTION public.ligado_a_minha_loja(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ligado_a_minha_loja(uuid) TO authenticated;

CREATE POLICY "Ver próprio profile" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = (select auth.uid())
    OR (select public.sou_master())
    OR public.ligado_a_minha_loja(id)
  );

-- 13) Nível admin: só admin da loja ou o Master criam/alteram/apagam um cargo de nível admin,
--     dão (e tiram) um cargo admin de um funcionário, ou desativam, apagam ou trocam a
--     identidade do cadastro de um admin (I2). Gerente recebe 42501. O servidor
--     (service_role) e migrações/seed (sem claim) passam: a criação de loja grava o Diretor.
CREATE OR REPLACE FUNCTION public.pode_mexer_em_admin(_deposito_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.role() IS NULL OR auth.role() = 'service_role'
      OR public.is_super_admin(auth.uid())
      OR COALESCE(public.nivel_usuario(auth.uid(), _deposito_id) = 'admin', false)
$$;
REVOKE ALL ON FUNCTION public.pode_mexer_em_admin(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tg_cargos_proteger_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- I2: apagar um cargo de nível admin também tira o admin de quem o tem.
  IF TG_OP = 'DELETE' THEN
    IF OLD.nivel = 'admin' AND NOT public.pode_mexer_em_admin(OLD.deposito_id) THEN
      RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;
  IF ((TG_OP = 'INSERT' AND NEW.nivel = 'admin')
      OR (TG_OP = 'UPDATE' AND NEW.nivel IS DISTINCT FROM OLD.nivel
          AND (NEW.nivel = 'admin' OR OLD.nivel = 'admin')))
     AND NOT public.pode_mexer_em_admin(NEW.deposito_id) THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_cargos_proteger_admin() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS cargos_proteger_admin ON public.cargos;
CREATE TRIGGER cargos_proteger_admin
  BEFORE INSERT OR UPDATE OR DELETE ON public.cargos
  FOR EACH ROW EXECUTE FUNCTION public.tg_cargos_proteger_admin();

CREATE OR REPLACE FUNCTION public.tg_funcionarios_proteger_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE novo_admin boolean := false; antigo_admin boolean := false;
BEGIN
  -- I2: o cadastro de quem tem (ou passa a ter) cargo admin só é criado, desativado, apagado
  -- ou tem a identidade trocada por admin da loja ou pelo Master. Mudança só em outros campos
  -- (endereço, updated_at...) passa direto.
  IF TG_OP = 'UPDATE'
     AND NEW.cargo_id IS NOT DISTINCT FROM OLD.cargo_id
     AND NEW.ativo IS NOT DISTINCT FROM OLD.ativo
     AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
     AND NEW.cpf IS NOT DISTINCT FROM OLD.cpf
     AND NEW.nome IS NOT DISTINCT FROM OLD.nome
     AND NEW.telefone IS NOT DISTINCT FROM OLD.telefone
     AND NEW.whatsapp IS NOT DISTINCT FROM OLD.whatsapp
     AND NEW.email IS NOT DISTINCT FROM OLD.email
     AND NEW.deposito_id IS NOT DISTINCT FROM OLD.deposito_id THEN
    RETURN NEW;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT COALESCE(c.nivel = 'admin', false) INTO novo_admin FROM public.cargos c WHERE c.id = NEW.cargo_id;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    SELECT COALESCE(c.nivel = 'admin', false) INTO antigo_admin FROM public.cargos c WHERE c.id = OLD.cargo_id;
  END IF;
  IF (COALESCE(novo_admin, false) AND NOT public.pode_mexer_em_admin(NEW.deposito_id))
     OR (COALESCE(antigo_admin, false) AND NOT public.pode_mexer_em_admin(OLD.deposito_id)) THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_funcionarios_proteger_admin() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS funcionarios_proteger_admin ON public.funcionarios;
CREATE TRIGGER funcionarios_proteger_admin
  BEFORE INSERT OR UPDATE OR DELETE ON public.funcionarios
  FOR EACH ROW EXECUTE FUNCTION public.tg_funcionarios_proteger_admin();

-- 14) R20: funcionarios.user_id e clientes.portal_usuario_id são identidade (R18 confia neles)
--     e só o servidor os grava. Quem está logado (authenticated/anon, inclusive o Master)
--     não grava essas colunas direto: INSERT com valor ou UPDATE que muda o valor → 42501.
--     O servidor (service_role) e as funções SECURITY DEFINER (rodam como o dono, por
--     exemplo atualizar_meu_cadastro) continuam gravando.
--     SECURITY INVOKER de propósito: current_user tem de ser o papel de quem executa o
--     comando (numa função definer ele seria sempre o dono, e a regra nunca valeria).
CREATE OR REPLACE FUNCTION public.tg_proteger_identidade_cadastro()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE coluna text := TG_ARGV[0]; novo uuid; antigo uuid;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  novo := (to_jsonb(NEW) ->> coluna)::uuid;
  IF TG_OP = 'UPDATE' THEN
    antigo := (to_jsonb(OLD) ->> coluna)::uuid;
  END IF;
  IF (TG_OP = 'INSERT' AND novo IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND novo IS DISTINCT FROM antigo) THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_proteger_identidade_cadastro() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS funcionarios_proteger_identidade ON public.funcionarios;
CREATE TRIGGER funcionarios_proteger_identidade
  BEFORE INSERT OR UPDATE OF user_id ON public.funcionarios
  FOR EACH ROW EXECUTE FUNCTION public.tg_proteger_identidade_cadastro('user_id');

DROP TRIGGER IF EXISTS clientes_proteger_identidade ON public.clientes;
CREATE TRIGGER clientes_proteger_identidade
  BEFORE INSERT OR UPDATE OF portal_usuario_id ON public.clientes
  FOR EACH ROW EXECUTE FUNCTION public.tg_proteger_identidade_cadastro('portal_usuario_id');
