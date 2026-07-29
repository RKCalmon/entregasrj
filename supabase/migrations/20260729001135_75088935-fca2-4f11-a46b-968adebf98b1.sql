
-- =====================================================================
-- MULTI-DEPOSITO: FUNDAÇÃO
-- =====================================================================

-- 1. Tabela de depósitos
CREATE TABLE public.depositos (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  nome TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.depositos TO anon, authenticated;
GRANT ALL ON public.depositos TO service_role;
ALTER TABLE public.depositos ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_depositos_upd BEFORE UPDATE ON public.depositos
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 2. Vínculo usuário-depósito
CREATE TABLE public.usuario_depositos (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  deposito_id UUID NOT NULL REFERENCES public.depositos(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, deposito_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.usuario_depositos TO authenticated;
GRANT ALL ON public.usuario_depositos TO service_role;
ALTER TABLE public.usuario_depositos ENABLE ROW LEVEL SECURITY;

-- 3. Funções helper
CREATE OR REPLACE FUNCTION public.is_super_admin(_user_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = _user_id AND regexp_replace(COALESCE(cpf,''), '\D', '', 'g') = '12553244738'
  )
$$;

CREATE OR REPLACE FUNCTION public.pertence_deposito(_user_id UUID, _deposito_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin(_user_id)
      OR EXISTS (SELECT 1 FROM public.usuario_depositos
                 WHERE user_id = _user_id AND deposito_id = _deposito_id)
$$;

CREATE OR REPLACE FUNCTION public.deposito_padrao_do_usuario(_user_id UUID)
RETURNS UUID LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT deposito_id FROM public.usuario_depositos
   WHERE user_id = _user_id
   ORDER BY created_at ASC
   LIMIT 1
$$;

-- 4. RLS para depositos e usuario_depositos
CREATE POLICY "Ver depósitos aos quais pertence"
  ON public.depositos FOR SELECT TO authenticated
  USING (public.is_super_admin(auth.uid())
      OR EXISTS (SELECT 1 FROM public.usuario_depositos ud
                 WHERE ud.user_id = auth.uid() AND ud.deposito_id = depositos.id));

CREATE POLICY "Ver depósitos pública" ON public.depositos FOR SELECT TO anon USING (ativo = true);

CREATE POLICY "Master gerencia depósitos"
  ON public.depositos FOR ALL TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

CREATE POLICY "Ver próprios vínculos"
  ON public.usuario_depositos FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin(auth.uid()));

CREATE POLICY "Master gerencia vínculos"
  ON public.usuario_depositos FOR ALL TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

-- 5. Seed do Depósito 10
INSERT INTO public.depositos (nome, slug) VALUES ('Depósito 10', 'deposito-10');

-- 6. Adicionar deposito_id em todas as tabelas operacionais
DO $$
DECLARE
  v_dep_id UUID;
  v_tables TEXT[] := ARRAY[
    'profiles','funcionarios','cargos','clientes','cliente_enderecos','cliente_lancamentos',
    'produtos','categorias','subcategorias','fornecedores','vendas','venda_itens',
    'entregas','caixa_sessoes','caixa_movimentos','estoque_movimentos',
    'cortesias','cortesia_itens','notificacoes','pedidos_app'
  ];
  t TEXT;
BEGIN
  SELECT id INTO v_dep_id FROM public.depositos WHERE slug = 'deposito-10';

  FOREACH t IN ARRAY v_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN deposito_id UUID REFERENCES public.depositos(id)', t);
    EXECUTE format('UPDATE public.%I SET deposito_id = %L WHERE deposito_id IS NULL', t, v_dep_id);
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN deposito_id SET NOT NULL', t);
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN deposito_id SET DEFAULT %L', t, v_dep_id);
    EXECUTE format('CREATE INDEX idx_%I_deposito ON public.%I(deposito_id)', t, t);
  END LOOP;

  -- Vincular todos os usuários existentes ao Depósito 10
  INSERT INTO public.usuario_depositos (user_id, deposito_id)
  SELECT id, v_dep_id FROM public.profiles
  ON CONFLICT DO NOTHING;
END $$;

-- 7. empresa_config: passar a ser uma linha por depósito
ALTER TABLE public.empresa_config DROP CONSTRAINT IF EXISTS empresa_config_pkey;
ALTER TABLE public.empresa_config DROP COLUMN id;
ALTER TABLE public.empresa_config ADD COLUMN deposito_id UUID REFERENCES public.depositos(id);
UPDATE public.empresa_config SET deposito_id = (SELECT id FROM public.depositos WHERE slug = 'deposito-10') WHERE deposito_id IS NULL;
ALTER TABLE public.empresa_config ALTER COLUMN deposito_id SET NOT NULL;
ALTER TABLE public.empresa_config ADD PRIMARY KEY (deposito_id);

-- 8. Recriar policies em TODAS as tabelas afetadas para respeitar depósito
-- Helper macro: drop all e recria escopadas por depósito
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT policyname, tablename FROM pg_policies
    WHERE schemaname='public' AND tablename IN (
      'profiles','funcionarios','cargos','clientes','cliente_enderecos','cliente_lancamentos',
      'produtos','categorias','subcategorias','fornecedores','vendas','venda_itens',
      'entregas','caixa_sessoes','caixa_movimentos','estoque_movimentos',
      'cortesias','cortesia_itens','notificacoes','pedidos_app','empresa_config'
    )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- Políticas genéricas: usuário vê/gerencia o que pertence a algum depósito seu; master vê tudo
DO $$
DECLARE
  v_tables TEXT[] := ARRAY[
    'funcionarios','clientes','cliente_enderecos','cliente_lancamentos',
    'produtos','categorias','subcategorias','fornecedores','vendas','venda_itens',
    'entregas','caixa_sessoes','caixa_movimentos','estoque_movimentos',
    'cortesias','cortesia_itens','notificacoes','pedidos_app'
  ];
  t TEXT;
BEGIN
  FOREACH t IN ARRAY v_tables LOOP
    EXECUTE format(
      'CREATE POLICY "Dep tenant all" ON public.%I FOR ALL TO authenticated
         USING (public.pertence_deposito(auth.uid(), deposito_id))
         WITH CHECK (public.pertence_deposito(auth.uid(), deposito_id))', t);
  END LOOP;
END $$;

-- venda_itens/caixa_movimentos/estoque_movimentos/cortesia_itens já herdam deposito_id da própria linha
-- (foi preenchido no backfill)

-- profiles: usuário lê o próprio + admins/managers do mesmo depósito veem todos
CREATE POLICY "Ver próprio profile" ON public.profiles FOR SELECT TO authenticated
  USING (auth.uid() = id
      OR public.is_super_admin(auth.uid())
      OR EXISTS (SELECT 1 FROM public.usuario_depositos ud1
                 JOIN public.usuario_depositos ud2 ON ud1.deposito_id = ud2.deposito_id
                 WHERE ud1.user_id = auth.uid() AND ud2.user_id = profiles.id));
CREATE POLICY "Atualiza próprio profile" ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id OR public.is_super_admin(auth.uid()) OR public.is_admin_or_manager(auth.uid()));
CREATE POLICY "Insere próprio profile" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = id);

-- cargos: leitura para autenticados do depósito; admin/master gerenciam
CREATE POLICY "Cargos visíveis" ON public.cargos FOR SELECT TO authenticated
  USING (public.pertence_deposito(auth.uid(), deposito_id));
CREATE POLICY "Cargos gerenciados" ON public.cargos FOR ALL TO authenticated
  USING (public.pertence_deposito(auth.uid(), deposito_id) AND (public.is_admin_or_manager(auth.uid()) OR public.is_super_admin(auth.uid())))
  WITH CHECK (public.pertence_deposito(auth.uid(), deposito_id) AND (public.is_admin_or_manager(auth.uid()) OR public.is_super_admin(auth.uid())));

-- empresa_config: leitura pública mantida (fale-conosco / logo), gerenciada por admin do depósito
CREATE POLICY "empresa leitura pública" ON public.empresa_config FOR SELECT USING (true);
CREATE POLICY "empresa gerenciada admin" ON public.empresa_config FOR ALL TO authenticated
  USING (public.pertence_deposito(auth.uid(), deposito_id) AND (public.has_role(auth.uid(),'admin') OR public.is_super_admin(auth.uid())))
  WITH CHECK (public.pertence_deposito(auth.uid(), deposito_id) AND (public.has_role(auth.uid(),'admin') OR public.is_super_admin(auth.uid())));

-- 9. Atualizar funções para respeitar depósito
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count INT;
  v_cargo_id UUID;
  v_cpf TEXT;
  v_is_master BOOLEAN;
  v_role public.app_role;
  v_must_change BOOLEAN;
  v_dep_id UUID;
BEGIN
  v_cpf := regexp_replace(COALESCE(NEW.raw_user_meta_data->>'cpf',''), '\D', '', 'g');
  v_is_master := v_cpf = '12553244738';

  SELECT COUNT(*) INTO v_count FROM public.profiles;

  IF NEW.raw_user_meta_data ? 'role' THEN
    v_role := (NEW.raw_user_meta_data->>'role')::public.app_role;
  ELSIF v_count = 0 OR v_is_master THEN
    v_role := 'admin';
  ELSE
    v_role := 'staff';
  END IF;

  v_must_change := COALESCE((NEW.raw_user_meta_data->>'must_change_password')::BOOLEAN, true);
  IF v_count = 0 OR v_is_master THEN v_must_change := false; END IF;

  -- Depósito: recebido via metadata ou padrão (Depósito 10)
  IF NEW.raw_user_meta_data ? 'deposito_id' THEN
    v_dep_id := (NEW.raw_user_meta_data->>'deposito_id')::uuid;
  ELSE
    SELECT id INTO v_dep_id FROM public.depositos WHERE slug = 'deposito-10';
  END IF;

  IF v_role = 'admin' THEN
    SELECT id INTO v_cargo_id FROM public.cargos WHERE nome = 'Diretor' AND deposito_id = v_dep_id LIMIT 1;
  END IF;

  INSERT INTO public.profiles (id, nome, email, cpf, cargo_id, must_change_password, deposito_id)
    VALUES (NEW.id,
            COALESCE(NEW.raw_user_meta_data->>'nome', split_part(NEW.email,'@',1)),
            NEW.email,
            NULLIF(v_cpf,''),
            v_cargo_id,
            v_must_change,
            v_dep_id);

  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_role);
  INSERT INTO public.usuario_depositos (user_id, deposito_id) VALUES (NEW.id, v_dep_id) ON CONFLICT DO NOTHING;

  RETURN NEW;
END; $$;

-- Recriar RPCs com deposito_id derivado do contexto (venda/caixa já têm)
CREATE OR REPLACE FUNCTION public.abrir_caixa(_valor_abertura numeric, _observacoes text DEFAULT NULL, _deposito_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_aberta UUID; v_dep UUID;
BEGIN
  v_dep := COALESCE(_deposito_id, public.deposito_padrao_do_usuario(auth.uid()));
  IF v_dep IS NULL THEN RAISE EXCEPTION 'Depósito não informado'; END IF;
  SELECT id INTO v_aberta FROM public.caixa_sessoes WHERE status='aberta' AND deposito_id=v_dep LIMIT 1;
  IF v_aberta IS NOT NULL THEN RAISE EXCEPTION 'Já existe um caixa aberto'; END IF;
  INSERT INTO public.caixa_sessoes (aberto_por, valor_abertura, observacoes, deposito_id)
    VALUES (auth.uid(), COALESCE(_valor_abertura,0), _observacoes, v_dep)
    RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.gerar_codigo_produto(_categoria_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_prefixo SMALLINT; v_seq INT; v_codigo TEXT; v_dep UUID;
BEGIN
  SELECT prefixo, deposito_id INTO v_prefixo, v_dep FROM public.categorias WHERE id=_categoria_id;
  IF v_prefixo IS NULL THEN RAISE EXCEPTION 'Categoria não encontrada'; END IF;
  SELECT COALESCE(MAX(CAST(RIGHT(codigo,2) AS INT)),0)+1 INTO v_seq
    FROM public.produtos WHERE categoria_id=_categoria_id AND deposito_id=v_dep AND codigo ~ '^[0-9]{4}$';
  IF v_seq > 99 THEN RAISE EXCEPTION 'Limite de 99 produtos por categoria atingido'; END IF;
  v_codigo := LPAD(v_prefixo::TEXT,2,'0') || LPAD(v_seq::TEXT,2,'0');
  RETURN v_codigo;
END; $$;

-- finalizar_venda / cancelar_venda / registrar_pagamento_fiado / fechar_caixa
-- já operam a partir de IDs cujas linhas carregam deposito_id — não precisam de ajuste funcional.
-- Só precisam garantir que os INSERTs propaguem deposito_id.

CREATE OR REPLACE FUNCTION public.finalizar_venda(_venda_id uuid, _forma_pagamento text, _desconto numeric DEFAULT 0, _taxa_entrega numeric DEFAULT 0)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item RECORD; v_subtotal NUMERIC := 0; v_total NUMERIC;
  v_sessao UUID; v_status TEXT; v_cliente UUID; v_numero INT; v_dep UUID;
BEGIN
  SELECT status, sessao_caixa_id, cliente_id, numero, deposito_id
    INTO v_status, v_sessao, v_cliente, v_numero, v_dep
    FROM public.vendas WHERE id = _venda_id;
  IF v_status IS NULL THEN RAISE EXCEPTION 'Venda não encontrada'; END IF;
  IF v_status = 'finalizada' THEN RAISE EXCEPTION 'Venda já finalizada'; END IF;

  SELECT COALESCE(SUM(quantidade * preco_unitario),0) INTO v_subtotal
    FROM public.venda_itens WHERE venda_id = _venda_id;
  IF v_subtotal <= 0 THEN RAISE EXCEPTION 'Venda sem itens'; END IF;

  v_total := v_subtotal - COALESCE(_desconto,0) + COALESCE(_taxa_entrega,0);
  IF v_total <= 0 THEN RAISE EXCEPTION 'Venda com valor zerado'; END IF;
  IF _forma_pagamento='fiado' AND v_cliente IS NULL THEN RAISE EXCEPTION 'Fiado exige cliente'; END IF;

  UPDATE public.vendas
     SET status='finalizada', subtotal=v_subtotal, desconto=COALESCE(_desconto,0),
         taxa_entrega=COALESCE(_taxa_entrega,0), total=v_total,
         forma_pagamento=_forma_pagamento, finalizada_em=now()
   WHERE id=_venda_id;

  FOR v_item IN SELECT produto_id, quantidade FROM public.venda_itens WHERE venda_id=_venda_id LOOP
    UPDATE public.produtos SET estoque_atual = estoque_atual - v_item.quantidade WHERE id=v_item.produto_id;
    INSERT INTO public.estoque_movimentos (produto_id, tipo, quantidade, venda_id, descricao, created_by, deposito_id)
      VALUES (v_item.produto_id, 'saida', v_item.quantidade, _venda_id, 'Venda finalizada', auth.uid(), v_dep);
  END LOOP;

  IF _forma_pagamento='fiado' THEN
    INSERT INTO public.cliente_lancamentos (cliente_id, tipo, valor, descricao, venda_id, forma_pagamento, created_by, deposito_id)
      VALUES (v_cliente, 'debito', v_total, 'Venda #'||v_numero||' no fiado', _venda_id, 'fiado', auth.uid(), v_dep);
  ELSIF v_sessao IS NOT NULL THEN
    INSERT INTO public.caixa_movimentos (sessao_id, tipo, valor, descricao, venda_id, created_by, deposito_id)
      VALUES (v_sessao, 'venda', v_total, 'Venda #'||v_numero, _venda_id, auth.uid(), v_dep);
  END IF;

  RETURN _venda_id;
END; $$;

CREATE OR REPLACE FUNCTION public.cancelar_venda(_venda_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_item RECORD; v_status TEXT; v_dep UUID;
BEGIN
  IF NOT public.is_admin_or_manager(auth.uid()) AND NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem cancelar vendas';
  END IF;
  SELECT status, deposito_id INTO v_status, v_dep FROM public.vendas WHERE id=_venda_id;
  IF v_status='cancelada' THEN RETURN _venda_id; END IF;
  IF v_status='finalizada' THEN
    FOR v_item IN SELECT produto_id, quantidade FROM public.venda_itens WHERE venda_id=_venda_id LOOP
      UPDATE public.produtos SET estoque_atual = estoque_atual + v_item.quantidade WHERE id=v_item.produto_id;
      INSERT INTO public.estoque_movimentos (produto_id, tipo, quantidade, venda_id, descricao, created_by, deposito_id)
        VALUES (v_item.produto_id,'entrada',v_item.quantidade,_venda_id,'Cancelamento de venda',auth.uid(), v_dep);
    END LOOP;
  END IF;
  UPDATE public.vendas SET status='cancelada' WHERE id=_venda_id;
  RETURN _venda_id;
END; $$;

CREATE OR REPLACE FUNCTION public.registrar_pagamento_fiado(_cliente_id uuid, _valor numeric, _forma_pagamento text, _descricao text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_sessao UUID; v_dep UUID;
BEGIN
  IF _valor IS NULL OR _valor<=0 THEN RAISE EXCEPTION 'Valor inválido'; END IF;
  SELECT deposito_id INTO v_dep FROM public.clientes WHERE id=_cliente_id;
  INSERT INTO public.cliente_lancamentos (cliente_id, tipo, valor, descricao, forma_pagamento, created_by, deposito_id)
    VALUES (_cliente_id,'credito',_valor,COALESCE(_descricao,'Pagamento de fiado'),_forma_pagamento,auth.uid(),v_dep)
    RETURNING id INTO v_id;
  SELECT id INTO v_sessao FROM public.caixa_sessoes WHERE status='aberta' AND deposito_id=v_dep LIMIT 1;
  IF v_sessao IS NOT NULL THEN
    INSERT INTO public.caixa_movimentos (sessao_id, tipo, valor, descricao, created_by, deposito_id)
      VALUES (v_sessao,'entrada',_valor,'Pagamento de fiado — cliente '||_cliente_id,auth.uid(),v_dep);
  END IF;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.fechar_caixa(_sessao_id uuid, _valor_fechamento numeric, _observacoes text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_esperado NUMERIC; v_numero INT; v_dep UUID;
  v_data DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  SELECT deposito_id INTO v_dep FROM public.caixa_sessoes WHERE id=_sessao_id;
  SELECT COALESCE(s.valor_abertura,0)
    + COALESCE((SELECT SUM(CASE WHEN tipo IN ('entrada','suprimento','venda') THEN valor
                                WHEN tipo IN ('saida','sangria') THEN -valor END)
                FROM public.caixa_movimentos WHERE sessao_id=s.id),0)
  INTO v_esperado FROM public.caixa_sessoes s WHERE s.id=_sessao_id;

  SELECT COALESCE(MAX(numero_dia),0)+1 INTO v_numero
    FROM public.caixa_sessoes
    WHERE deposito_id=v_dep AND (fechado_em AT TIME ZONE 'America/Sao_Paulo')::date = v_data;

  UPDATE public.caixa_sessoes
    SET status='fechada', fechado_em=now(), fechado_por=auth.uid(),
        valor_fechamento=_valor_fechamento, valor_esperado=v_esperado,
        numero_dia=v_numero, observacoes=COALESCE(_observacoes,observacoes)
    WHERE id=_sessao_id AND status='aberta';
  RETURN _sessao_id;
END; $$;

-- 10. RPC: criar novo depósito + diretor inicial (só Master)
CREATE OR REPLACE FUNCTION public.criar_deposito(_nome text, _slug text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas o Master pode criar depósitos';
  END IF;
  INSERT INTO public.depositos (nome, slug) VALUES (_nome, _slug) RETURNING id INTO v_id;
  -- Cria cargos padrão do novo depósito
  INSERT INTO public.cargos (nome, is_system, deposito_id) VALUES
    ('Diretor', true, v_id),
    ('Gerente', true, v_id),
    ('Caixa', true, v_id),
    ('Entregador', true, v_id);
  -- Cria empresa_config vazia
  INSERT INTO public.empresa_config (deposito_id, nome_fantasia) VALUES (v_id, _nome);
  -- Vincula o próprio Master ao novo depósito para conseguir gerenciar
  INSERT INTO public.usuario_depositos (user_id, deposito_id) VALUES (auth.uid(), v_id) ON CONFLICT DO NOTHING;
  RETURN v_id;
END; $$;

GRANT EXECUTE ON FUNCTION public.criar_deposito(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pertence_deposito(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.deposito_padrao_do_usuario(uuid) TO authenticated;
