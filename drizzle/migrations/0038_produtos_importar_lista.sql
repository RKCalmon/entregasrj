CREATE OR REPLACE FUNCTION public.produtos_importar(_deposito_id uuid, _itens jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  it jsonb; i int := 0; v_cod text; v_cat uuid; v_prefixo smallint; v_seq int; v_id uuid;
  v_tag text; v_tag_id uuid; v_keep uuid[] := '{}'; v_excl int; v_inat int; v_ins int := 0; v_upd int := 0;
  v_cat_nome text;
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
    SELECT id INTO v_id FROM public.produtos WHERE deposito_id=_deposito_id AND codigo=v_cod;
    IF v_id IS NOT NULL THEN
      UPDATE public.produtos SET descricao=trim(it->>'descricao'), categoria_id=v_cat, categoria=v_cat_nome, subcategoria_id=NULL,
        preco_custo=coalesce((it->>'custo')::numeric,0), preco_venda=coalesce((it->>'venda_deposito')::numeric,0),
        preco_loja=coalesce((it->>'venda_loja')::numeric,0), estoque_atual=coalesce((it->>'estoque')::numeric,0), ativo=true
        WHERE id=v_id;
      v_upd := v_upd + 1;
    ELSE
      INSERT INTO public.produtos(deposito_id, codigo, descricao, categoria_id, categoria, unidade, preco_custo, preco_venda, preco_loja, estoque_atual, mostrar_app, mostrar_cardapio)
      VALUES (_deposito_id, v_cod, trim(it->>'descricao'), v_cat, v_cat_nome, 'UN', coalesce((it->>'custo')::numeric,0),
        coalesce((it->>'venda_deposito')::numeric,0), coalesce((it->>'venda_loja')::numeric,0), coalesce((it->>'estoque')::numeric,0), true, true)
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
REVOKE ALL ON FUNCTION public.produtos_importar(uuid, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.produtos_importar(uuid, jsonb) TO authenticated;