CREATE UNIQUE INDEX IF NOT EXISTS caixa_movimentos_venda_unica_idx
  ON public.caixa_movimentos (venda_id)
  WHERE tipo = 'venda' AND venda_id IS NOT NULL;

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
   WHERE id=_venda_id AND status <> 'finalizada';
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda já finalizada'; END IF;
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