-- Bloco 2, Task 10: estoque com histórico completo e cortesias por função.
-- estoque_atual só muda por função (estoque_mover liga app.estoque_por_funcao) ou pelo servidor
-- (service_role); toda mudança deixa um movimento em estoque_movimentos com o motivo.
-- Cortesia e desperdício: registrar, editar e apagar mexem no estoque numa transação só.

-- 1) Gatilho: estoque_atual protegido. Mandar o mesmo valor (formulário velho) não é recusado.
CREATE OR REPLACE FUNCTION public.tg_produtos_estoque_protegido()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  IF NEW.estoque_atual IS DISTINCT FROM OLD.estoque_atual
     AND COALESCE(current_setting('app.estoque_por_funcao', true), '') <> '1'
     AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Use Ajustar estoque.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_produtos_estoque_protegido() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tg_produtos_estoque_protegido ON public.produtos;
CREATE TRIGGER tg_produtos_estoque_protegido BEFORE UPDATE OF estoque_atual ON public.produtos
  FOR EACH ROW EXECUTE FUNCTION public.tg_produtos_estoque_protegido();

-- 2) Gatilho: produto novo com estoque ganha o movimento estoque_inicial.
CREATE OR REPLACE FUNCTION public.tg_produtos_estoque_inicial()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF COALESCE(NEW.estoque_atual, 0) <> 0 THEN
    INSERT INTO public.estoque_movimentos (produto_id, tipo, quantidade, descricao, motivo, created_by, deposito_id)
    VALUES (NEW.id, CASE WHEN NEW.estoque_atual > 0 THEN 'entrada' ELSE 'saida' END, abs(NEW.estoque_atual),
            'Estoque inicial', 'estoque_inicial', auth.uid(), NEW.deposito_id);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_produtos_estoque_inicial() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tg_produtos_estoque_inicial ON public.produtos;
CREATE TRIGGER tg_produtos_estoque_inicial AFTER INSERT ON public.produtos
  FOR EACH ROW EXECUTE FUNCTION public.tg_produtos_estoque_inicial();

-- 3) Pública: Ajustar estoque. Devolve o delta (nova − atual).
CREATE OR REPLACE FUNCTION public.estoque_ajustar(_produto uuid, _nova_quantidade numeric, _motivo text,
                                                  _observacao text DEFAULT NULL)
RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  p public.produtos%rowtype;
  v_obs text := NULLIF(btrim(COALESCE(_observacao, '')), '');
  v_rotulo text;
  v_delta numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.produtos WHERE id = _produto FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Produto não encontrado neste estabelecimento.'; END IF;
  PERFORM public.exigir_deposito_ativo(p.deposito_id);
  v_rotulo := CASE _motivo WHEN 'contagem' THEN 'Ajuste: contagem' WHEN 'perda' THEN 'Ajuste: perda'
                           WHEN 'quebra' THEN 'Ajuste: quebra' WHEN 'outro' THEN 'Ajuste: outro' END;
  IF v_rotulo IS NULL THEN RAISE EXCEPTION 'Motivo inválido.'; END IF;
  IF _motivo = 'outro' AND v_obs IS NULL THEN RAISE EXCEPTION 'Descreva o motivo.'; END IF;
  IF _nova_quantidade IS NULL THEN RAISE EXCEPTION 'Informe a nova quantidade.'; END IF;
  v_delta := _nova_quantidade - COALESCE(p.estoque_atual, 0);
  PERFORM public.estoque_mover(p.id, v_delta, 'ajuste_' || _motivo, COALESCE(v_obs, v_rotulo), auth.uid());
  RETURN v_delta;
END;
$$;
REVOKE ALL ON FUNCTION public.estoque_ajustar(uuid, numeric, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.estoque_ajustar(uuid, numeric, text, text) TO authenticated;

-- 4) Pública: registrar (_id nulo) ou editar cortesia/desperdício. _itens: [{produto_id, quantidade}].
--    O custo vem de produtos.preco_custo. Na edição, devolve o estoque dos itens antigos e baixa os novos.
CREATE OR REPLACE FUNCTION public.cortesia_salvar(_id uuid, _tipo text, _cliente_id uuid, _justificativa text, _itens jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  c public.cortesias%rowtype;
  v_dep uuid;
  v_id uuid;
  v_just text := NULLIF(btrim(COALESCE(_justificativa, '')), '');
  v_cliente uuid := CASE WHEN _tipo = 'cortesia' THEN _cliente_id END;
  v_nome text := CASE _tipo WHEN 'cortesia' THEN 'Cortesia' ELSE 'Desperdício' END;
  it jsonb;
  r record;
  v_total numeric(12,2);
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO c FROM public.cortesias WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Registro não encontrado.'; END IF;
    v_dep := c.deposito_id;
  ELSE
    v_dep := public.deposito_ativo(auth.uid());
  END IF;
  PERFORM public.exigir_deposito_ativo(v_dep);

  IF COALESCE(_tipo, '') NOT IN ('cortesia', 'desperdicio') THEN RAISE EXCEPTION 'Tipo inválido.'; END IF;
  IF v_just IS NULL THEN RAISE EXCEPTION 'Justificativa é obrigatória.'; END IF;
  IF _itens IS NULL OR jsonb_typeof(_itens) <> 'array' OR jsonb_array_length(_itens) = 0 THEN
    RAISE EXCEPTION 'Adicione ao menos um produto.';
  END IF;
  FOR it IN SELECT value FROM jsonb_array_elements(_itens) LOOP
    IF jsonb_typeof(it) <> 'object' OR jsonb_typeof(it->'produto_id') IS DISTINCT FROM 'string'
       OR jsonb_typeof(it->'quantidade') IS DISTINCT FROM 'number' OR (it->>'quantidade')::numeric <= 0 THEN
      RAISE EXCEPTION 'Item inválido.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.produtos WHERE id = (it->>'produto_id')::uuid AND deposito_id = v_dep) THEN
      RAISE EXCEPTION 'Produto não encontrado neste estabelecimento.';
    END IF;
  END LOOP;

  IF _id IS NOT NULL THEN
    -- Devolve o estoque dos itens antigos (motivo do tipo antigo), na ordem dos produtos.
    FOR r IN SELECT produto_id, sum(quantidade) AS qtd FROM public.cortesia_itens WHERE cortesia_id = c.id
              GROUP BY produto_id ORDER BY produto_id LOOP
      PERFORM public.estoque_mover(r.produto_id, r.qtd, c.tipo,
        'Edição de ' || CASE c.tipo WHEN 'cortesia' THEN 'cortesia' ELSE 'desperdício' END, auth.uid(), NULL, c.id);
    END LOOP;
    DELETE FROM public.cortesia_itens WHERE cortesia_id = c.id;
    UPDATE public.cortesias SET tipo = _tipo, cliente_id = v_cliente, justificativa = v_just WHERE id = c.id;
    v_id := c.id;
  ELSE
    INSERT INTO public.cortesias (tipo, cliente_id, justificativa, total_custo, sessao_caixa_id, created_by, deposito_id)
    VALUES (_tipo, v_cliente, v_just, 0,
            (SELECT s.id FROM public.caixa_sessoes s WHERE s.deposito_id = v_dep AND s.status = 'aberta'),
            auth.uid(), v_dep)
    RETURNING id INTO v_id;
  END IF;

  INSERT INTO public.cortesia_itens (cortesia_id, produto_id, quantidade, preco_custo, deposito_id)
  SELECT v_id, p.id, (x->>'quantidade')::numeric, COALESCE(p.preco_custo, 0), v_dep
    FROM jsonb_array_elements(_itens) x JOIN public.produtos p ON p.id = (x->>'produto_id')::uuid;

  FOR r IN SELECT produto_id, sum(quantidade) AS qtd FROM public.cortesia_itens WHERE cortesia_id = v_id
            GROUP BY produto_id ORDER BY produto_id LOOP
    PERFORM public.estoque_mover(r.produto_id, -r.qtd, _tipo, v_nome, auth.uid(), NULL, v_id);
  END LOOP;

  SELECT round(COALESCE(sum(quantidade * preco_custo), 0), 2) INTO v_total FROM public.cortesia_itens WHERE cortesia_id = v_id;
  UPDATE public.cortesias SET total_custo = v_total WHERE id = v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.cortesia_salvar(uuid, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cortesia_salvar(uuid, text, uuid, text, jsonb) TO authenticated;

-- 5) Pública: apagar cortesia. Devolve o estoque e apaga; os movimentos ficam (cortesia_id vira NULL).
CREATE OR REPLACE FUNCTION public.cortesia_excluir(_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  c public.cortesias%rowtype;
  r record;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO c FROM public.cortesias WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro não encontrado.'; END IF;
  PERFORM public.exigir_deposito_ativo(c.deposito_id);
  FOR r IN SELECT produto_id, sum(quantidade) AS qtd FROM public.cortesia_itens WHERE cortesia_id = c.id
            GROUP BY produto_id ORDER BY produto_id LOOP
    PERFORM public.estoque_mover(r.produto_id, r.qtd, c.tipo,
      'Exclusão de ' || CASE c.tipo WHEN 'cortesia' THEN 'cortesia' ELSE 'desperdício' END, auth.uid(), NULL, c.id);
  END LOOP;
  DELETE FROM public.cortesias WHERE id = c.id;
END;
$$;
REVOKE ALL ON FUNCTION public.cortesia_excluir(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cortesia_excluir(uuid) TO authenticated;

-- 6) Importação da planilha: mesma assinatura e retorno. A mudança de estoque passa por estoque_mover;
--    o produto novo entra com o estoque e ganha o movimento estoque_inicial pelo gatilho.
CREATE OR REPLACE FUNCTION public.produtos_importar(_deposito_id uuid, _itens jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  it jsonb; i int := 0; v_cod text; v_cat uuid; v_prefixo smallint; v_seq int; v_id uuid;
  v_tag text; v_tag_id uuid; v_keep uuid[] := '{}'; v_excl int; v_inat int; v_ins int := 0; v_upd int := 0;
  v_cat_nome text; v_estoque numeric; v_atual numeric;
BEGIN
  IF NOT (public.is_admin_or_manager(auth.uid()) OR public.is_super_admin(auth.uid())) THEN
    RAISE EXCEPTION 'Apenas Master, Diretor ou Gerente podem importar a lista de produtos.';
  END IF;
  PERFORM public.exigir_deposito_ativo(_deposito_id);
  IF jsonb_typeof(_itens) <> 'array' OR jsonb_array_length(_itens) = 0 THEN
    RAISE EXCEPTION 'A planilha não tem produtos.';
  END IF;
  PERFORM 1 FROM public.produtos WHERE deposito_id = _deposito_id FOR UPDATE;

  FOR it IN SELECT * FROM jsonb_array_elements(_itens) LOOP
    i := i + 1;
    IF coalesce(trim(it->>'descricao'),'') = '' THEN RAISE EXCEPTION 'Linha %: informe a Descrição.', i + 1; END IF;
    v_cat := NULL; v_cat_nome := nullif(trim(it->>'categoria'),'');
    IF v_cat_nome IS NOT NULL THEN
      SELECT id, prefixo INTO v_cat, v_prefixo FROM public.categorias
        WHERE deposito_id = _deposito_id AND lower(nome) = lower(v_cat_nome) LIMIT 1;
      IF v_cat IS NULL THEN RAISE EXCEPTION 'Linha %: categoria "%" não cadastrada.', i + 1, v_cat_nome; END IF;
    END IF;
    v_cod := nullif(trim(it->>'codigo'),'');
    IF v_cod IS NULL THEN
      IF v_cat IS NULL THEN RAISE EXCEPTION 'Linha %: informe o Código ou a Categoria para gerar o código.', i + 1; END IF;
      v_seq := 1;
      LOOP
        v_cod := lpad(v_prefixo::text,2,'0') || lpad(v_seq::text,2,'0');
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.produtos WHERE deposito_id=_deposito_id AND codigo=v_cod AND NOT (id = ANY(v_keep) IS FALSE AND false))
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_itens) x WHERE trim(x->>'codigo') = v_cod);
        v_seq := v_seq + 1;
        IF v_seq > 99 THEN RAISE EXCEPTION 'Linha %: limite de 99 códigos na categoria atingido.', i + 1; END IF;
      END LOOP;
    END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(_itens) x WHERE trim(x->>'codigo') = v_cod) > 1 THEN
      RAISE EXCEPTION 'Código % repetido na planilha.', v_cod;
    END IF;
    v_estoque := coalesce((it->>'estoque')::numeric,0);
    SELECT id, estoque_atual INTO v_id, v_atual FROM public.produtos WHERE deposito_id=_deposito_id AND codigo=v_cod;
    IF v_id IS NOT NULL THEN
      UPDATE public.produtos SET descricao=trim(it->>'descricao'), categoria_id=v_cat, categoria=v_cat_nome, subcategoria_id=NULL,
        preco_custo=coalesce((it->>'custo')::numeric,0), preco_venda=coalesce((it->>'venda_deposito')::numeric,0),
        preco_loja=coalesce((it->>'venda_loja')::numeric,0), ativo=true
        WHERE id=v_id;
      PERFORM public.estoque_mover(v_id, v_estoque - coalesce(v_atual, 0), 'importacao', 'Importação da planilha', auth.uid());
      v_upd := v_upd + 1;
    ELSE
      INSERT INTO public.produtos(deposito_id, codigo, descricao, categoria_id, categoria, unidade, preco_custo, preco_venda, preco_loja, estoque_atual, mostrar_app, mostrar_cardapio)
      VALUES (_deposito_id, v_cod, trim(it->>'descricao'), v_cat, v_cat_nome, 'UN', coalesce((it->>'custo')::numeric,0),
        coalesce((it->>'venda_deposito')::numeric,0), coalesce((it->>'venda_loja')::numeric,0), v_estoque, true, true)
      RETURNING id INTO v_id;
      v_ins := v_ins + 1;
    END IF;
    v_keep := v_keep || v_id;
    DELETE FROM public.produto_tags WHERE produto_id = v_id;
    FOR v_tag IN SELECT DISTINCT trim(t) FROM regexp_split_to_table(coalesce(it->>'tags',''), '[;,]') t WHERE trim(t) <> '' LOOP
      SELECT id INTO v_tag_id FROM public.tags WHERE deposito_id=_deposito_id AND lower(nome)=lower(v_tag) LIMIT 1;
      IF v_tag_id IS NULL THEN RAISE EXCEPTION 'Linha %: tag "%" não cadastrada.', i + 1, v_tag; END IF;
      INSERT INTO public.produto_tags(produto_id, tag_id, deposito_id) VALUES (v_id, v_tag_id, _deposito_id) ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;

  -- Produtos fora da planilha: excluídos; os que têm vendas/movimentos ficam inativos para preservar o histórico.
  DELETE FROM public.produtos p WHERE p.deposito_id=_deposito_id AND NOT (p.id = ANY(v_keep))
    AND NOT EXISTS (SELECT 1 FROM public.venda_itens WHERE produto_id=p.id)
    AND NOT EXISTS (SELECT 1 FROM public.estoque_movimentos WHERE produto_id=p.id)
    AND NOT EXISTS (SELECT 1 FROM public.cortesia_itens WHERE produto_id=p.id);
  GET DIAGNOSTICS v_excl = ROW_COUNT;
  DELETE FROM public.produto_tags WHERE deposito_id=_deposito_id AND NOT (produto_id = ANY(v_keep));
  UPDATE public.produtos SET ativo=false, mostrar_app=false, mostrar_cardapio=false
    WHERE deposito_id=_deposito_id AND NOT (id = ANY(v_keep));
  GET DIAGNOSTICS v_inat = ROW_COUNT;

  PERFORM public.registrar_auditoria(_deposito_id, auth.uid(), 'importar', 'produtos', 'Importação da lista de produtos', NULL, NULL,
    jsonb_build_object('incluidos', v_ins, 'atualizados', v_upd, 'excluidos', v_excl, 'inativados', v_inat));
  RETURN jsonb_build_object('incluidos', v_ins, 'atualizados', v_upd, 'excluidos', v_excl, 'inativados', v_inat);
END; $$;
REVOKE ALL ON FUNCTION public.produtos_importar(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.produtos_importar(uuid, jsonb) TO authenticated;
