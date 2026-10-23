-- 1. Unicidades passam a valer por depósito
ALTER TABLE public.vendas DROP CONSTRAINT IF EXISTS vendas_numero_key;
DROP INDEX IF EXISTS public.vendas_numero_key;
CREATE UNIQUE INDEX IF NOT EXISTS vendas_deposito_numero_key ON public.vendas (deposito_id, numero);
ALTER TABLE public.fornecedores DROP CONSTRAINT IF EXISTS fornecedores_cnpj_cpf_key;
DROP INDEX IF EXISTS public.fornecedores_cnpj_cpf_key;
CREATE UNIQUE INDEX IF NOT EXISTS fornecedores_deposito_cnpj_key ON public.fornecedores (deposito_id, cnpj_cpf) WHERE cnpj_cpf IS NOT NULL;
ALTER TABLE public.funcionarios DROP CONSTRAINT IF EXISTS funcionarios_cpf_key;
DROP INDEX IF EXISTS public.funcionarios_cpf_key;
CREATE UNIQUE INDEX IF NOT EXISTS funcionarios_deposito_cpf_key ON public.funcionarios (deposito_id, cpf);
ALTER TABLE public.produtos DROP CONSTRAINT IF EXISTS produtos_codigo_key;
DROP INDEX IF EXISTS public.produtos_codigo_key;
CREATE UNIQUE INDEX IF NOT EXISTS produtos_deposito_codigo_key ON public.produtos (deposito_id, codigo) WHERE codigo IS NOT NULL;
ALTER TABLE public.categorias DROP CONSTRAINT IF EXISTS categorias_nome_key;
DROP INDEX IF EXISTS public.categorias_nome_key;
ALTER TABLE public.categorias DROP CONSTRAINT IF EXISTS categorias_prefixo_key;
DROP INDEX IF EXISTS public.categorias_prefixo_key;
CREATE UNIQUE INDEX IF NOT EXISTS categorias_deposito_nome_key ON public.categorias (deposito_id, nome);
CREATE UNIQUE INDEX IF NOT EXISTS categorias_deposito_prefixo_key ON public.categorias (deposito_id, prefixo);

-- 2. Numeração de vendas própria de cada depósito
CREATE OR REPLACE FUNCTION public.tg_vendas_numero_por_deposito()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('vendas_numero_' || NEW.deposito_id::text));
  SELECT COALESCE(MAX(numero),0)+1 INTO NEW.numero FROM public.vendas WHERE deposito_id = NEW.deposito_id;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_vendas_numero_por_deposito ON public.vendas;
CREATE TRIGGER trg_vendas_numero_por_deposito BEFORE INSERT ON public.vendas
  FOR EACH ROW EXECUTE FUNCTION public.tg_vendas_numero_por_deposito();

-- 3. Registros ligados precisam ser do mesmo depósito
CREATE OR REPLACE FUNCTION public.tg_mesmo_deposito()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i int := 0; v_col text; v_tab text; v_ref uuid; v_dep uuid;
BEGIN
  WHILE i < TG_NARGS LOOP
    v_col := TG_ARGV[i]; v_tab := TG_ARGV[i+1];
    v_ref := NULLIF(to_jsonb(NEW)->>v_col,'')::uuid;
    IF v_ref IS NOT NULL THEN
      EXECUTE format('SELECT deposito_id FROM public.%I WHERE id = $1', v_tab) INTO v_dep USING v_ref;
      IF v_dep IS NOT NULL AND v_dep <> NEW.deposito_id THEN
        RAISE EXCEPTION 'Registro de outro depósito não pode ser usado aqui (%).', v_col;
      END IF;
    END IF;
    i := i + 2;
  END LOOP;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_dep_venda_itens BEFORE INSERT OR UPDATE ON public.venda_itens FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('venda_id','vendas','produto_id','produtos');
CREATE TRIGGER trg_dep_vendas BEFORE INSERT OR UPDATE ON public.vendas FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('cliente_id','clientes','sessao_caixa_id','caixa_sessoes');
CREATE TRIGGER trg_dep_entregas BEFORE INSERT OR UPDATE ON public.entregas FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('venda_id','vendas','entregador_id','funcionarios');
CREATE TRIGGER trg_dep_caixa_mov BEFORE INSERT OR UPDATE ON public.caixa_movimentos FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('sessao_id','caixa_sessoes','venda_id','vendas');
CREATE TRIGGER trg_dep_cli_lanc BEFORE INSERT OR UPDATE ON public.cliente_lancamentos FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('cliente_id','clientes','venda_id','vendas');
CREATE TRIGGER trg_dep_cli_end BEFORE INSERT OR UPDATE ON public.cliente_enderecos FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('cliente_id','clientes');
CREATE TRIGGER trg_dep_cort_itens BEFORE INSERT OR UPDATE ON public.cortesia_itens FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('cortesia_id','cortesias','produto_id','produtos');
CREATE TRIGGER trg_dep_cortesias BEFORE INSERT OR UPDATE ON public.cortesias FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('cliente_id','clientes','sessao_caixa_id','caixa_sessoes');
CREATE TRIGGER trg_dep_produtos BEFORE INSERT OR UPDATE ON public.produtos FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('categoria_id','categorias','subcategoria_id','subcategorias','fornecedor_id','fornecedores');
CREATE TRIGGER trg_dep_subcat BEFORE INSERT OR UPDATE ON public.subcategorias FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('categoria_id','categorias');
CREATE TRIGGER trg_dep_funcionarios BEFORE INSERT OR UPDATE ON public.funcionarios FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('cargo_id','cargos');
CREATE TRIGGER trg_dep_estoque_mov BEFORE INSERT OR UPDATE ON public.estoque_movimentos FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('produto_id','produtos','venda_id','vendas');
CREATE TRIGGER trg_dep_pedidos_app BEFORE INSERT OR UPDATE ON public.pedidos_app FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('cliente_id','clientes');
CREATE TRIGGER trg_dep_nfce BEFORE INSERT OR UPDATE ON public.nfce_notas FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('venda_id','vendas');

-- 4. Funções do sistema só agem no depósito ativo do usuário
CREATE OR REPLACE FUNCTION public.exigir_deposito_ativo(_deposito_id uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _deposito_id IS NULL THEN RAISE EXCEPTION 'Registro não encontrado'; END IF;
  IF auth.uid() IS NOT NULL AND _deposito_id IS DISTINCT FROM public.deposito_ativo(auth.uid()) THEN
    RAISE EXCEPTION 'Este registro pertence a outro depósito';
  END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.cancelar_venda(_venda_id uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_item RECORD; v_status TEXT; v_dep UUID;
BEGIN
  IF NOT public.is_admin_or_manager(auth.uid()) AND NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem cancelar vendas';
  END IF;
  SELECT status, deposito_id INTO v_status, v_dep FROM public.vendas WHERE id=_venda_id;
  PERFORM public.exigir_deposito_ativo(v_dep);
  IF v_status='cancelada' THEN RETURN _venda_id; END IF;
  IF v_status='finalizada' THEN
    FOR v_item IN SELECT produto_id, quantidade FROM public.venda_itens WHERE venda_id=_venda_id LOOP
      UPDATE public.produtos SET estoque_atual = estoque_atual + v_item.quantidade WHERE id=v_item.produto_id AND deposito_id=v_dep;
      INSERT INTO public.estoque_movimentos (produto_id, tipo, quantidade, venda_id, descricao, created_by, deposito_id)
        VALUES (v_item.produto_id,'entrada',v_item.quantidade,_venda_id,'Cancelamento de venda',auth.uid(), v_dep);
    END LOOP;
  END IF;
  UPDATE public.vendas SET status='cancelada' WHERE id=_venda_id;
  RETURN _venda_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.fechar_caixa(_sessao_id uuid, _valor_fechamento numeric, _observacoes text DEFAULT NULL::text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_esperado NUMERIC; v_numero INT; v_dep UUID;
  v_data DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  SELECT deposito_id INTO v_dep FROM public.caixa_sessoes WHERE id=_sessao_id;
  PERFORM public.exigir_deposito_ativo(v_dep);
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
END; $function$;

CREATE OR REPLACE FUNCTION public.finalizar_venda(_venda_id uuid, _forma_pagamento text, _desconto numeric DEFAULT 0, _taxa_entrega numeric DEFAULT 0)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_item RECORD; v_subtotal NUMERIC := 0; v_total NUMERIC;
  v_sessao UUID; v_status TEXT; v_cliente UUID; v_numero INT; v_dep UUID;
BEGIN
  SELECT status, sessao_caixa_id, cliente_id, numero, deposito_id
    INTO v_status, v_sessao, v_cliente, v_numero, v_dep
    FROM public.vendas WHERE id = _venda_id;
  IF v_status IS NULL THEN RAISE EXCEPTION 'Venda não encontrada'; END IF;
  PERFORM public.exigir_deposito_ativo(v_dep);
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
    UPDATE public.produtos SET estoque_atual = estoque_atual - v_item.quantidade WHERE id=v_item.produto_id AND deposito_id=v_dep;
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
END; $function$;

CREATE OR REPLACE FUNCTION public.registrar_pagamento_fiado(_cliente_id uuid, _valor numeric, _forma_pagamento text, _descricao text DEFAULT NULL::text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_id UUID; v_sessao UUID; v_dep UUID;
BEGIN
  IF _valor IS NULL OR _valor<=0 THEN RAISE EXCEPTION 'Valor inválido'; END IF;
  SELECT deposito_id INTO v_dep FROM public.clientes WHERE id=_cliente_id;
  PERFORM public.exigir_deposito_ativo(v_dep);
  INSERT INTO public.cliente_lancamentos (cliente_id, tipo, valor, descricao, forma_pagamento, created_by, deposito_id)
    VALUES (_cliente_id,'credito',_valor,COALESCE(_descricao,'Pagamento de fiado'),_forma_pagamento,auth.uid(),v_dep)
    RETURNING id INTO v_id;
  SELECT id INTO v_sessao FROM public.caixa_sessoes WHERE status='aberta' AND deposito_id=v_dep LIMIT 1;
  IF v_sessao IS NOT NULL THEN
    INSERT INTO public.caixa_movimentos (sessao_id, tipo, valor, descricao, created_by, deposito_id)
      VALUES (v_sessao,'entrada',_valor,'Pagamento de fiado — cliente '||_cliente_id,auth.uid(),v_dep);
  END IF;
  RETURN v_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.gerar_codigo_produto(_categoria_id uuid)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_prefixo SMALLINT; v_seq INT; v_codigo TEXT; v_dep UUID;
BEGIN
  SELECT prefixo, deposito_id INTO v_prefixo, v_dep FROM public.categorias WHERE id=_categoria_id;
  IF v_prefixo IS NULL THEN RAISE EXCEPTION 'Categoria não encontrada'; END IF;
  PERFORM public.exigir_deposito_ativo(v_dep);
  SELECT COALESCE(MAX(CAST(RIGHT(codigo,2) AS INT)),0)+1 INTO v_seq
    FROM public.produtos WHERE categoria_id=_categoria_id AND deposito_id=v_dep AND codigo ~ '^[0-9]{4}$';
  IF v_seq > 99 THEN RAISE EXCEPTION 'Limite de 99 produtos por categoria atingido'; END IF;
  v_codigo := LPAD(v_prefixo::TEXT,2,'0') || LPAD(v_seq::TEXT,2,'0');
  RETURN v_codigo;
END; $function$;