-- Bloco 3, Task 4: venda com escolhas, estoque pelo retrato e o ciclo do Bloco 2.
-- - venda_item_adicionar ganha escolhas, embalagem e observação: o preço e o retrato vêm de
--   item_preco_calcular, e a linha só junta com outra igual (produto, preço, embalagem, unidades,
--   retrato e observação) que ainda não foi para a cozinha.
-- - venda_item_observacao muda a observação de um item de venda aberta.
-- - venda_baixas_estoque (interna) soma, pelo retrato, o que a venda tira do estoque: as unidades do
--   item (engradado = N) e os produtos ligados às opções. venda_lancar (baixa), venda_estornar
--   (devolução) e venda_calcular (avisos) passam a usá-la; mudar a embalagem ou a opção depois não
--   muda o que volta.
-- - caixa_corrigir_autorizado: na edição da venda, a linha com item_id mantém o retrato, a embalagem
--   e as unidades do banco; o item novo passa por item_preco_calcular. O preço do gerente vale.
-- Os corpos recriados aqui são os finais do Bloco 2 (0058, 0059 e 0062, depois da revisão final e
-- do polimento 1d35e57), inclusive a trava do cliente do fiado na correção, o total menor que o da
-- venda original (vendas.total_original) em venda_calcular e, na correção, a recusa de motivo novo
-- sem o responsável e o total_original do "reabrir"; só mudam os pontos do Bloco 3 descritos acima.
-- Idempotente.

-- 1) O que a venda tira do estoque, pelo retrato. Interna (SECURITY INVOKER, sem grant).
--    Opção ligada a um produto que não existe mais na loja da venda não conta (não há estoque).
CREATE OR REPLACE FUNCTION public.venda_baixas_estoque(_venda uuid)
RETURNS TABLE (produto_id uuid, quantidade numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
  SELECT b.produto_id, round(sum(b.qtd), 3)
    FROM (
      SELECT i.produto_id, i.quantidade * i.unidades_estoque AS qtd
        FROM public.venda_itens i
       WHERE i.venda_id = _venda
      UNION ALL
      SELECT (o->>'produto_id')::uuid, i.quantidade * COALESCE((o->>'quantidade')::numeric, 1)
        FROM public.venda_itens i
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(i.escolhas->'grupos') = 'array'
                                                     THEN i.escolhas->'grupos' ELSE '[]'::jsonb END) g
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(g->'opcoes') = 'array'
                                                     THEN g->'opcoes' ELSE '[]'::jsonb END) o
       WHERE i.venda_id = _venda
         AND jsonb_typeof(o->'produto_id') = 'string'
         AND EXISTS (SELECT 1 FROM public.produtos p
                      WHERE p.id = (o->>'produto_id')::uuid AND p.deposito_id = i.deposito_id)
    ) b
   GROUP BY b.produto_id
   ORDER BY b.produto_id
$$;
REVOKE ALL ON FUNCTION public.venda_baixas_estoque(uuid) FROM PUBLIC, anon, authenticated;

-- 2) Item com escolhas, embalagem e observação. A assinatura antiga (Bloco 2) sai.
DROP FUNCTION IF EXISTS public.venda_item_adicionar(uuid, uuid, text, numeric);
CREATE OR REPLACE FUNCTION public.venda_item_adicionar(_venda uuid, _produto uuid, _modo_preco text DEFAULT 'deposito',
                                                       _quantidade numeric DEFAULT 1, _escolhas jsonb DEFAULT NULL,
                                                       _embalagem uuid DEFAULT NULL, _observacao text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v public.vendas%rowtype;
  c jsonb;
  v_preco numeric(12,2);
  v_unidades numeric;
  v_retrato jsonb;
  v_obs text;
  v_item uuid;
BEGIN
  -- Equipe, loja ativa e venda aberta, travada.
  v := public.venda_aberta_travar(_venda);
  IF _modo_preco IS NULL OR _modo_preco NOT IN ('deposito', 'loja') THEN
    RAISE EXCEPTION 'Modo de preço inválido.';
  END IF;
  IF _quantidade IS NULL OR _quantidade <= 0 THEN RAISE EXCEPTION 'Quantidade inválida.'; END IF;
  -- Observação: sem os espaços das pontas (como o trim do carrinho), vazia = nenhuma.
  v_obs := NULLIF(regexp_replace(COALESCE(_observacao, ''), '^\s+|\s+$', '', 'g'), '');
  IF char_length(v_obs) > 140 THEN RAISE EXCEPTION 'Observação muito longa (máximo 140 letras).'; END IF;
  -- Preço, conferências e retrato só no banco.
  c := public.item_preco_calcular(v.deposito_id, _produto, _modo_preco, _escolhas, _embalagem);
  v_preco := (c->>'preco_unitario')::numeric;
  v_unidades := (c->>'unidades_estoque')::numeric;
  v_retrato := NULLIF(c->'escolhas', 'null'::jsonb);
  -- Junta só na linha igual que ainda não foi para a cozinha.
  SELECT i.id INTO v_item FROM public.venda_itens i
   WHERE i.venda_id = v.id AND i.produto_id = _produto AND i.preco_unitario = v_preco
     AND i.embalagem_id IS NOT DISTINCT FROM _embalagem AND i.unidades_estoque = v_unidades
     AND i.escolhas IS NOT DISTINCT FROM v_retrato AND i.observacoes IS NOT DISTINCT FROM v_obs
     AND i.cozinha_qtd = 0
   ORDER BY i.created_at, i.id LIMIT 1;
  IF v_item IS NOT NULL THEN
    UPDATE public.venda_itens SET quantidade = quantidade + _quantidade WHERE id = v_item;
  ELSE
    INSERT INTO public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id,
                                    escolhas, embalagem_id, unidades_estoque, observacoes)
    VALUES (v.id, _produto, _quantidade, v_preco, v.deposito_id, v_retrato, _embalagem, v_unidades, v_obs)
    RETURNING id INTO v_item;
  END IF;
  RETURN v_item;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_item_adicionar(uuid, uuid, text, numeric, jsonb, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_item_adicionar(uuid, uuid, text, numeric, jsonb, uuid, text) TO authenticated;

-- 3) Observação de um item de venda aberta.
CREATE OR REPLACE FUNCTION public.venda_item_observacao(_item uuid, _observacao text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_venda uuid; v public.vendas%rowtype; v_obs text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  SELECT venda_id INTO v_venda FROM public.venda_itens WHERE id = _item;
  IF v_venda IS NULL THEN RAISE EXCEPTION 'Item não encontrado neste estabelecimento.'; END IF;
  v := public.venda_aberta_travar(v_venda);
  v_obs := NULLIF(regexp_replace(COALESCE(_observacao, ''), '^\s+|\s+$', '', 'g'), '');
  IF char_length(v_obs) > 140 THEN RAISE EXCEPTION 'Observação muito longa (máximo 140 letras).'; END IF;
  UPDATE public.venda_itens SET observacoes = v_obs WHERE id = _item AND venda_id = v.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item não encontrado neste estabelecimento.'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_item_observacao(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_item_observacao(uuid, text) TO authenticated;

-- 4) Baixa na finalização pelo retrato (mesma assinatura e corpo do Bloco 2, só o laço do estoque muda).
CREATE OR REPLACE FUNCTION public.venda_lancar(_venda uuid, _operador uuid, _sessao uuid, _pagamentos jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v public.vendas%rowtype;
  p jsonb;
  r record;
  v_pag uuid;
  v_na_rua boolean;
BEGIN
  SELECT * INTO v FROM public.vendas WHERE id = _venda;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste estabelecimento.'; END IF;
  IF v.tipo = 'entrega' AND EXISTS (SELECT 1 FROM public.entregas e WHERE e.venda_id = v.id AND e.status = 'cancelada') THEN
    RAISE EXCEPTION 'A entrega desta venda foi cancelada. Cancele a venda.';
  END IF;
  v_na_rua := public.venda_dinheiro_na_rua(v.id);
  FOR p IN SELECT value FROM jsonb_array_elements(COALESCE(_pagamentos, '[]'::jsonb)) WITH ORDINALITY AS t(value, ord) ORDER BY ord LOOP
    INSERT INTO public.venda_pagamentos (venda_id, deposito_id, forma, valor, valor_recebido, created_by)
    VALUES (v.id, v.deposito_id, p->>'forma', (p->>'valor')::numeric,
            CASE WHEN p->>'forma' = 'dinheiro' THEN NULLIF(p->>'recebido', '')::numeric END, _operador)
    RETURNING id INTO v_pag;
    IF p->>'forma' = 'fiado' THEN
      INSERT INTO public.cliente_lancamentos (cliente_id, tipo, valor, descricao, venda_id, forma_pagamento, created_by, deposito_id)
      VALUES (v.cliente_id, 'debito', (p->>'valor')::numeric, 'Venda #' || v.numero || ' no fiado', v.id, 'fiado', _operador, v.deposito_id);
    ELSE
      INSERT INTO public.caixa_movimentos (sessao_id, tipo, forma, valor, descricao, venda_id, venda_pagamento_id, na_rua, created_by, deposito_id)
      VALUES (_sessao, 'venda', p->>'forma', (p->>'valor')::numeric, 'Venda #' || v.numero, v.id, v_pag,
              p->>'forma' = 'dinheiro' AND v_na_rua, _operador, v.deposito_id);
    END IF;
  END LOOP;
  -- Estoque pelo retrato (Bloco 3): unidades do item e produtos das opções, por produto em ordem de id.
  FOR r IN SELECT b.produto_id, b.quantidade AS qtd FROM public.venda_baixas_estoque(v.id) b
            ORDER BY b.produto_id LOOP
    PERFORM public.estoque_mover(r.produto_id, -r.qtd, 'venda', 'Venda finalizada', _operador, v.id);
  END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION public.venda_lancar(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- 5) Devolução pelo retrato (mesma assinatura e corpo do Bloco 2, só o laço do estoque muda).
CREATE OR REPLACE FUNCTION public.venda_estornar(_venda uuid, _sessao_destino uuid, _operador uuid, _motivo_estoque text, _descricao text, _conferir_gaveta boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v public.vendas%rowtype;
  p public.venda_pagamentos%rowtype;
  o public.caixa_movimentos%rowtype;
  d public.cliente_lancamentos%rowtype;
  r record;
  v_na_rua boolean;
  v_esperado numeric(12,2);
BEGIN
  SELECT * INTO v FROM public.vendas WHERE id = _venda;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste estabelecimento.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.caixa_sessoes
                  WHERE id = _sessao_destino AND deposito_id = v.deposito_id AND status = 'aberta') THEN
    RAISE EXCEPTION 'Abra o caixa para desfazer a venda.';
  END IF;

  FOR p IN SELECT * FROM public.venda_pagamentos
            WHERE venda_id = v.id AND estornado_em IS NULL
            ORDER BY created_at, id
            FOR UPDATE LOOP
    UPDATE public.venda_pagamentos SET estornado_em = now(), estorno_motivo = _descricao WHERE id = p.id;

    IF p.forma = 'fiado' THEN
      -- O débito da venda ainda não compensado (o desta finalização primeiro).
      SELECT l.* INTO d FROM public.cliente_lancamentos l
       WHERE l.venda_id = v.id AND l.tipo = 'debito' AND l.deposito_id = v.deposito_id
         AND NOT EXISTS (SELECT 1 FROM public.cliente_lancamentos c WHERE c.estorno_de = l.id)
       ORDER BY (l.created_at = p.created_at) DESC, (l.valor = p.valor) DESC, l.created_at DESC, l.id DESC
       LIMIT 1;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'O débito do fiado da venda #% não foi encontrado para estornar.', v.numero;
      END IF;
      INSERT INTO public.cliente_lancamentos (cliente_id, tipo, valor, descricao, venda_id, forma_pagamento, estorno_de, created_by, deposito_id)
      VALUES (d.cliente_id, 'credito', p.valor, _descricao, v.id, 'fiado', d.id, _operador, v.deposito_id);
    ELSE
      -- O movimento desta parte (ou o movimento antigo, sem ligação, de antes da 0059).
      SELECT m.* INTO o FROM public.caixa_movimentos m
       WHERE m.venda_id = v.id AND m.tipo = 'venda'
         AND (m.venda_pagamento_id = p.id OR m.venda_pagamento_id IS NULL)
         AND NOT EXISTS (SELECT 1 FROM public.caixa_movimentos e WHERE e.estorno_de = m.id)
       ORDER BY (m.venda_pagamento_id IS NOT NULL) DESC, m.created_at DESC, m.id DESC
       LIMIT 1
       FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'O movimento de caixa da venda #% não foi encontrado para estornar.', v.numero;
      END IF;
      v_na_rua := public.venda_estorno_na_rua(o.id);
      IF _conferir_gaveta AND COALESCE(o.forma, p.forma) = 'dinheiro' AND NOT v_na_rua THEN
        v_esperado := (public.caixa_calcular(_sessao_destino)->>'esperado_gaveta')::numeric;
        IF o.valor > v_esperado THEN
          RAISE EXCEPTION 'O caixa não tem dinheiro suficiente para devolver R$ %.',
            replace(to_char(o.valor, 'FM999999999990.00'), '.', ',');
        END IF;
      END IF;
      INSERT INTO public.caixa_movimentos (sessao_id, tipo, forma, valor, descricao, venda_id, venda_pagamento_id,
                                           estorno_de, na_rua, created_by, deposito_id)
      VALUES (_sessao_destino, 'estorno', COALESCE(o.forma, p.forma), o.valor, _descricao, v.id, p.id,
              o.id, v_na_rua, _operador, v.deposito_id);
    END IF;
  END LOOP;

  -- Estoque de volta pelo retrato (Bloco 3), por produto, em ordem de id: o que saiu na baixa,
  -- mesmo que a embalagem ou a opção tenham mudado depois.
  FOR r IN SELECT b.produto_id, b.quantidade AS qtd FROM public.venda_baixas_estoque(v.id) b
            ORDER BY b.produto_id LOOP
    PERFORM public.estoque_mover(r.produto_id, r.qtd, _motivo_estoque, _descricao, _operador, v.id);
  END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION public.venda_estornar(uuid, uuid, uuid, text, text, boolean) FROM PUBLIC, anon, authenticated;

-- 6) Avisos de estoque em unidades, pelo retrato (mesma assinatura e corpo final do Bloco 2, com o
--    motivo total_menor_que_original e o total_original da 0059).
CREATE OR REPLACE FUNCTION public.venda_calcular(_venda uuid, _pagamentos jsonb, _desconto numeric, _taxa_entrega numeric, _cobrar_servico boolean, _operador uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v public.vendas%rowtype;
  p jsonb;
  v_itens int;
  v_subtotal numeric(12,2); v_desconto numeric(12,2); v_taxa numeric(12,2); v_servico numeric(12,2) := 0;
  v_total numeric(12,2); v_pago numeric(12,2) := 0; v_troco numeric(12,2) := 0; v_fiado numeric(12,2) := 0;
  v_tem_fiado boolean := false;
  v_reducao numeric(12,2) := 0; v_efetivo numeric(12,2); v_limite numeric(12,2); v_pct numeric;
  v_valor numeric; v_recebido numeric;
  v_motivos text[] := '{}';
  v_saldo numeric(12,2); v_limite_fiado numeric(12,2);
  v_fiado_json jsonb := 'null'::jsonb;
  v_avisos jsonb;
  v_original numeric(12,2);
BEGIN
  SELECT * INTO v FROM public.vendas WHERE id = _venda;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste estabelecimento.'; END IF;

  SELECT count(*), round(COALESCE(sum(quantidade * preco_unitario), 0), 2) INTO v_itens, v_subtotal
    FROM public.venda_itens WHERE venda_id = v.id;
  IF v_itens = 0 OR v_subtotal <= 0 THEN RAISE EXCEPTION 'Venda sem itens.'; END IF;

  v_desconto := round(COALESCE(_desconto, 0), 2);
  IF v_desconto < 0 THEN RAISE EXCEPTION 'O desconto não pode ser negativo.'; END IF;
  IF v_desconto >= v_subtotal THEN RAISE EXCEPTION 'O desconto precisa ser menor que o subtotal.'; END IF;

  v_taxa := round(COALESCE(_taxa_entrega, 0), 2);
  IF v_taxa < 0 OR (v.tipo <> 'entrega' AND v_taxa <> 0) THEN RAISE EXCEPTION 'Taxa de entrega inválida.'; END IF;

  IF v.tipo = 'mesa' AND COALESCE(_cobrar_servico, false) THEN
    v_servico := round((v_subtotal - v_desconto) * 0.10, 2);
  END IF;
  v_total := v_subtotal - v_desconto + v_taxa + v_servico;
  IF v_total <= 0 THEN RAISE EXCEPTION 'Venda com valor zerado.'; END IF;

  -- Partes do pagamento.
  IF _pagamentos IS NOT NULL AND jsonb_typeof(_pagamentos) <> 'array' THEN
    RAISE EXCEPTION 'Forma de pagamento inválida.';
  END IF;
  FOR p IN SELECT value FROM jsonb_array_elements(COALESCE(_pagamentos, '[]'::jsonb)) LOOP
    IF jsonb_typeof(p) <> 'object' OR COALESCE(p->>'forma', '') NOT IN ('dinheiro','pix','debito','credito','fiado') THEN
      RAISE EXCEPTION 'Forma de pagamento inválida.';
    END IF;
    IF jsonb_typeof(p->'valor') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Valor de pagamento inválido.'; END IF;
    v_valor := (p->>'valor')::numeric;
    IF v_valor <= 0 OR v_valor <> round(v_valor, 2) THEN RAISE EXCEPTION 'Valor de pagamento inválido.'; END IF;
    IF p ? 'recebido' AND jsonb_typeof(p->'recebido') <> 'null' THEN
      IF jsonb_typeof(p->'recebido') <> 'number' OR p->>'forma' <> 'dinheiro' THEN
        RAISE EXCEPTION 'Valor recebido só vale para dinheiro e não pode ser menor que a parte.';
      END IF;
      v_recebido := (p->>'recebido')::numeric;
      IF v_recebido < v_valor OR v_recebido <> round(v_recebido, 2) THEN
        RAISE EXCEPTION 'Valor recebido só vale para dinheiro e não pode ser menor que a parte.';
      END IF;
      v_troco := v_troco + (v_recebido - v_valor);
    END IF;
    v_pago := v_pago + v_valor;
    IF p->>'forma' = 'fiado' THEN
      v_tem_fiado := true;
      v_fiado := v_fiado + v_valor;
    END IF;
  END LOOP;

  IF v_tem_fiado THEN
    SELECT c.limite_fiado INTO v_limite_fiado FROM public.clientes c
     WHERE c.id = v.cliente_id AND c.deposito_id = v.deposito_id AND c.ativo AND c.pode_comprar_fiado;
    IF NOT FOUND THEN RAISE EXCEPTION 'Fiado exige cliente autorizado.'; END IF;
    v_saldo := public.cliente_saldo_fiado(v.cliente_id);
    v_fiado_json := jsonb_build_object('saldo', v_saldo, 'limite', COALESCE(v_limite_fiado, 0), 'depois', v_saldo + v_fiado);
  END IF;

  -- Desconto efetivo: o desconto mais a redução da taxa calculada pela faixa (quando há cálculo).
  IF v.taxa_entrega_calculada IS NOT NULL THEN
    v_reducao := greatest(v.taxa_entrega_calculada - v_taxa, 0);
  END IF;
  v_efetivo := v_desconto + v_reducao;
  SELECT desconto_limite_pct INTO v_pct FROM public.empresa_config WHERE deposito_id = v.deposito_id LIMIT 1;
  v_limite := round(v_subtotal * COALESCE(v_pct, 10) / 100, 2);
  IF v_efetivo > v_limite AND NOT public.sou_responsavel(_operador, v.deposito_id) THEN
    IF v_desconto > 0 THEN v_motivos := v_motivos || 'desconto_acima_limite'::text; END IF;
    IF v_reducao > 0 THEN v_motivos := v_motivos || 'taxa_entrega_reduzida'::text; END IF;
  END IF;
  IF v_tem_fiado AND COALESCE(v_limite_fiado, 0) > 0 AND v_saldo + v_fiado > v_limite_fiado THEN
    v_motivos := v_motivos || 'fiado_acima_limite'::text;
  END IF;

  -- Total menor que o da última finalização: a venda aberta reaberta (total_original gravado
  -- pelo Voltar ou pela correção "reabrir") ou a finalizada que a correção "editar" refaz (o
  -- total dela). Vale para o responsável também: autorizacao_consumir aprova e audita.
  v_original := CASE WHEN v.status = 'finalizada' THEN v.total
                     WHEN v.status = 'aberta' THEN v.total_original END;
  IF v_original IS NOT NULL AND v_total < v_original THEN
    v_motivos := v_motivos || 'total_menor_que_original'::text;
  END IF;

  -- Avisos de estoque: o pedido passa do estoque do sistema (não bloqueia). Em unidades, pelo
  -- retrato (Bloco 3): o engradado conta as unidades dele e a opção ligada a produto conta junto.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('produto_id', pr.id, 'descricao', pr.descricao,
                                               'pedido', q.qtd, 'estoque', pr.estoque_atual) ORDER BY pr.descricao, pr.id), '[]'::jsonb)
    INTO v_avisos
    FROM (SELECT b.produto_id, b.quantidade AS qtd FROM public.venda_baixas_estoque(v.id) b) q
    JOIN public.produtos pr ON pr.id = q.produto_id
   WHERE q.qtd > pr.estoque_atual;

  RETURN jsonb_build_object(
    'subtotal', v_subtotal, 'desconto', v_desconto, 'taxa_entrega', v_taxa, 'taxa_servico', v_servico,
    'total', v_total, 'pago', v_pago, 'falta', v_total - v_pago, 'troco', v_troco,
    'limite_desconto', v_limite, 'desconto_efetivo', v_efetivo, 'motivos', to_jsonb(v_motivos),
    'fiado', v_fiado_json, 'avisos_estoque', v_avisos, 'total_original', v_original);
END;
$function$;
REVOKE ALL ON FUNCTION public.venda_calcular(uuid, jsonb, numeric, numeric, boolean, uuid) FROM PUBLIC, anon, authenticated;

-- 7) Correção autorizada: a edição da venda preserva o retrato das linhas existentes.
--    Corpo final da 0062 (com a trava do cliente do fiado depois do caixa, a recusa dos motivos que o
--    código da correção não cobre e o total_original do "reabrir", residuais e polimento do Bloco 2).
CREATE OR REPLACE FUNCTION public.caixa_corrigir_autorizado(_token_hash text, _operador_id uuid, _deposito_id uuid, _dados jsonb, _motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_variable
DECLARE a public.caixa_autorizacoes%rowtype; v public.vendas%rowtype; m public.caixa_movimentos%rowtype;
 s public.caixa_sessoes%rowtype; l public.cliente_lancamentos%rowtype; j jsonb; oldjson jsonb; newjson jsonb;
 v_tipo text; v_registro uuid; v_sessao uuid; cliente uuid; c jsonb; v_total numeric(12,2); v_pago numeric(12,2);
 v_formas text[]; v_recebido numeric; v_descricao text; v_forma text; v_novo_lanc uuid; v_novo_mov uuid;
 v_esperado numeric(12,2); v_motivos text[]; v_barrados text; v_fiado_antes numeric(12,2); v_fiado_novo numeric(12,2);
 v_pct numeric; v_efetivo_antes numeric(12,2); v_reducao_antes numeric(12,2); v_acima_antes boolean;
 it public.venda_itens%rowtype; pc jsonb; v_novos jsonb:='[]'::jsonb; v_usados uuid[]:='{}'; v_obs text;
BEGIN
 -- 1) Qual registro o código cobre (sem travar o código ainda).
 SELECT tipo, registro_id INTO v_tipo, v_registro FROM public.caixa_autorizacoes WHERE token_hash=_token_hash;
 IF NOT FOUND THEN RAISE EXCEPTION 'Autorização inválida ou expirada. Solicite uma nova autorização.'; END IF;
 -- 2) Trava o registro e o caixa dele.
 IF v_tipo='venda' THEN
  -- Venda (FOR NO KEY UPDATE), entrega e caixa: a ordem de cancelar_venda (sem deadlock com o
  -- gatilho da entrega concluída, que trava entrega → caixa → FOR KEY SHARE da venda).
  SELECT * INTO v FROM public.vendas WHERE id=v_registro AND deposito_id=_deposito_id FOR NO KEY UPDATE;
  IF FOUND THEN
   PERFORM 1 FROM public.entregas WHERE venda_id=v.id ORDER BY id FOR UPDATE;
   -- A exclusão cancela a entrega: a trava global da fila de avisos (0036) antes do caixa,
   -- na ordem do entregador (entrega → aviso → caixa).
   IF FOUND THEN PERFORM pg_advisory_xact_lock(87321451); END IF;
   SELECT * INTO s FROM public.caixa_sessoes WHERE id=v.sessao_caixa_id AND deposito_id=_deposito_id FOR UPDATE;
   -- Correção para o fiado: o cliente novo travado depois do caixa (a ordem de finalizar_venda),
   -- antes de ler o saldo em venda_calcular.
   IF jsonb_typeof(_dados->'pagamentos')='array'
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(_dados->'pagamentos') x WHERE x->>'forma'='fiado') THEN
     PERFORM 1 FROM public.clientes WHERE id=NULLIF(_dados->>'cliente_id','')::uuid AND deposito_id=_deposito_id FOR NO KEY UPDATE;
   END IF;
  END IF;
 ELSIF v_tipo='movimento' THEN
  SELECT sessao_id INTO v_sessao FROM public.caixa_movimentos WHERE id=v_registro AND deposito_id=_deposito_id;
  SELECT * INTO s FROM public.caixa_sessoes WHERE id=v_sessao AND deposito_id=_deposito_id FOR UPDATE;
  SELECT * INTO m FROM public.caixa_movimentos WHERE id=v_registro AND deposito_id=_deposito_id FOR UPDATE;
 END IF;
 -- 3) O código, travado, com as mesmas conferências de antes.
 SELECT * INTO a FROM public.caixa_autorizacoes WHERE token_hash=_token_hash FOR UPDATE;
 IF NOT FOUND OR a.operador_id<>_operador_id OR a.deposito_id<>_deposito_id OR a.usado_em IS NOT NULL OR a.expira_em<=now() OR a.acao NOT IN ('editar','excluir','reabrir') OR cardinality(a.motivos)>0 OR a.tipo NOT IN ('venda','movimento') THEN RAISE EXCEPTION 'Autorização inválida ou expirada. Solicite uma nova autorização.'; END IF;
 IF public.deposito_ativo(_operador_id) IS DISTINCT FROM _deposito_id THEN RAISE EXCEPTION 'O depósito ativo mudou. Solicite uma nova autorização.'; END IF;
 IF NOT public.sou_responsavel(a.responsavel_id, _deposito_id) THEN RAISE EXCEPTION 'O responsável não está mais autorizado neste depósito.'; END IF;
 IF length(trim(COALESCE(_motivo,'')))<3 THEN RAISE EXCEPTION 'Informe o motivo da correção.'; END IF;
 IF a.tipo='venda' THEN
  IF v.id IS NULL OR v.status<>'finalizada' THEN RAISE EXCEPTION 'Venda não encontrada ou já cancelada.'; END IF;
 ELSE
  IF m.id IS NULL THEN RAISE EXCEPTION 'Movimento não encontrado.'; END IF;
 END IF;
 IF s.id IS NULL OR s.status<>'aberta' THEN RAISE EXCEPTION 'Este caixa já foi fechado. Não é possível alterar seus movimentos.'; END IF;
 IF public.caixa_registro_versao(a.tipo,a.registro_id,_deposito_id) IS DISTINCT FROM a.versao THEN RAISE EXCEPTION 'O registro foi alterado por outro usuário. Atualize e solicite nova autorização.'; END IF;

 IF a.tipo='venda' THEN
  IF EXISTS(SELECT 1 FROM public.nfce_notas WHERE venda_id=v.id AND status NOT IN ('cancelada','cancelado','erro','rejeitada','erro_autorizacao')) THEN RAISE EXCEPTION 'A venda possui NFC-e em processamento ou autorizada. Cancele a nota fiscal antes de corrigir a venda.'; END IF;
  IF a.acao='reabrir' AND EXISTS(SELECT 1 FROM public.entregas WHERE venda_id=v.id AND deposito_id=_deposito_id AND status IN ('entregue','cancelada')) THEN RAISE EXCEPTION 'A entrega desta venda já foi concluída ou cancelada. Não é possível voltar para a venda.'; END IF;
  oldjson:=to_jsonb(v)||jsonb_build_object('itens',(SELECT jsonb_agg(to_jsonb(i)) FROM public.venda_itens i WHERE venda_id=v.id),
                                           'pagamentos',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at, p.id) FROM public.venda_pagamentos p WHERE p.venda_id=v.id));
  IF a.acao='editar' THEN
    IF jsonb_typeof(_dados->'itens') IS DISTINCT FROM 'array' OR jsonb_array_length(_dados->'itens')=0 THEN RAISE EXCEPTION 'Adicione ao menos um item.'; END IF;
    FOR j IN SELECT * FROM jsonb_array_elements(_dados->'itens') LOOP
      IF (j->>'quantidade')::numeric<=0 OR (j->>'preco_unitario')::numeric<0 THEN RAISE EXCEPTION 'Quantidade ou preço inválido.'; END IF;
      IF NOT EXISTS(SELECT 1 FROM public.produtos WHERE id=(j->>'produto_id')::uuid AND deposito_id=_deposito_id) THEN RAISE EXCEPTION 'Produto de outro depósito ou não encontrado.'; END IF;
      -- Bloco 3: observação do item (pontas sem espaço, vazia = nenhuma, até 140 letras).
      v_obs:=NULLIF(regexp_replace(COALESCE(j->>'observacao',''),'^\s+|\s+$','','g'),'');
      IF char_length(v_obs)>140 THEN RAISE EXCEPTION 'Observação muito longa (máximo 140 letras).'; END IF;
      IF NULLIF(j->>'item_id','') IS NOT NULL THEN
        -- Linha existente: o retrato, a embalagem e as unidades vêm da linha, no banco; o que veio
        -- de escolhas e embalagem é ignorado. Sem a chave observacao, a observação da linha fica.
        SELECT * INTO it FROM public.venda_itens WHERE id=(j->>'item_id')::uuid AND venda_id=v.id AND deposito_id=_deposito_id;
        IF NOT FOUND OR it.produto_id<>(j->>'produto_id')::uuid THEN RAISE EXCEPTION 'Item não encontrado nesta venda.'; END IF;
        IF it.id=ANY(v_usados) THEN RAISE EXCEPTION 'Item repetido na correção.'; END IF;
        v_usados:=v_usados||it.id;
        v_novos:=v_novos||jsonb_build_array(jsonb_build_object('id',it.id,'produto_id',it.produto_id,
          'quantidade',(j->>'quantidade')::numeric,'preco_unitario',round((j->>'preco_unitario')::numeric,2),
          'escolhas',it.escolhas,'embalagem_id',it.embalagem_id,'unidades_estoque',it.unidades_estoque,
          'observacoes',CASE WHEN j ? 'observacao' THEN v_obs ELSE it.observacoes END,
          -- Baixar a linha enviada baixa junto o cozinha_qtd (como venda_item_quantidade, 0071):
          -- aumentar de novo depois do Voltar volta a separar a diferença para a cozinha.
          'cozinha_qtd',LEAST(it.cozinha_qtd,(j->>'quantidade')::numeric),'created_at',it.created_at));
      ELSE
        -- Item novo: o retrato e as unidades saem de item_preco_calcular (as mesmas conferências do balcão).
        pc:=public.item_preco_calcular(_deposito_id,(j->>'produto_id')::uuid,COALESCE(NULLIF(j->>'modo_preco',''),'deposito'),
                                       j->'escolhas',NULLIF(j->>'embalagem_id','')::uuid);
        v_novos:=v_novos||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'produto_id',(j->>'produto_id')::uuid,
          'quantidade',(j->>'quantidade')::numeric,'preco_unitario',round((j->>'preco_unitario')::numeric,2),
          'escolhas',NULLIF(pc->'escolhas','null'::jsonb),'embalagem_id',NULLIF(j->>'embalagem_id','')::uuid,
          'unidades_estoque',(pc->>'unidades_estoque')::numeric,'observacoes',v_obs,'cozinha_qtd',0,'created_at',now()));
      END IF;
    END LOOP;
    IF jsonb_typeof(_dados->'pagamentos') IS DISTINCT FROM 'array' OR jsonb_array_length(_dados->'pagamentos')=0 THEN RAISE EXCEPTION 'Informe a forma de pagamento.'; END IF;
    cliente:=NULLIF(_dados->>'cliente_id','')::uuid;
    IF cliente IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.clientes WHERE id=cliente AND deposito_id=_deposito_id) THEN RAISE EXCEPTION 'Cliente de outro depósito ou não encontrado.'; END IF;
    IF cliente IS NULL AND EXISTS(SELECT 1 FROM jsonb_array_elements(_dados->'pagamentos') x WHERE x->>'forma'='fiado') THEN RAISE EXCEPTION 'Selecione o cliente para a venda no fiado.'; END IF;
    -- A venda como estava: fiado ativo e se o desconto efetivo já passava do limite.
    SELECT COALESCE(sum(valor),0) INTO v_fiado_antes FROM public.venda_pagamentos
     WHERE venda_id=v.id AND forma='fiado' AND estornado_em IS NULL;
    SELECT desconto_limite_pct INTO v_pct FROM public.empresa_config WHERE deposito_id=_deposito_id LIMIT 1;
    v_reducao_antes:=CASE WHEN v.taxa_entrega_calculada IS NULL THEN 0 ELSE greatest(v.taxa_entrega_calculada-COALESCE(v.taxa_entrega,0),0) END;
    v_efetivo_antes:=COALESCE(v.desconto,0)+v_reducao_antes;
    v_acima_antes:=v_efetivo_antes > round(COALESCE(v.subtotal,0)*COALESCE(v_pct,10)/100,2);
    -- Desfaz o lançado, troca os itens e lança de novo.
    -- Sem a conferência por parte: a venda é relançada logo abaixo e só o resultado final conta.
    PERFORM public.venda_estornar(v.id, s.id, _operador_id, 'correcao', 'Correção autorizada da venda #'||v.numero||': '||_motivo, false);
    DELETE FROM public.venda_itens WHERE venda_id=v.id AND deposito_id=_deposito_id;
    -- O preço unitário mandado pelo gerente vale (regra do Bloco 2); o retrato vem do banco.
    INSERT INTO public.venda_itens(id,venda_id,produto_id,quantidade,preco_unitario,deposito_id,escolhas,embalagem_id,
                                   unidades_estoque,observacoes,cozinha_qtd,created_at)
      SELECT x.id,v.id,x.produto_id,x.quantidade,x.preco_unitario,_deposito_id,NULLIF(x.escolhas,'null'::jsonb),x.embalagem_id,
             x.unidades_estoque,x.observacoes,x.cozinha_qtd,x.created_at
        FROM jsonb_to_recordset(v_novos) AS x(id uuid,produto_id uuid,quantidade numeric,preco_unitario numeric,escolhas jsonb,
                                              embalagem_id uuid,unidades_estoque numeric,observacoes text,cozinha_qtd numeric,
                                              created_at timestamptz);
    SELECT array_agg(DISTINCT x->>'forma') INTO v_formas FROM jsonb_array_elements(_dados->'pagamentos') x;
    SELECT sum((x->>'recebido')::numeric) INTO v_recebido FROM jsonb_array_elements(_dados->'pagamentos') x
     WHERE x->>'forma'='dinheiro' AND jsonb_typeof(x->'recebido')='number';
    UPDATE public.vendas SET cliente_id=cliente, observacoes=_dados->>'observacoes',
           forma_pagamento=CASE WHEN cardinality(v_formas)=1 THEN v_formas[1] ELSE 'misto' END, updated_at=now()
     WHERE id=v.id;
    c:=public.venda_calcular(v.id,_dados->'pagamentos',(_dados->>'desconto')::numeric,(_dados->>'taxa_entrega')::numeric,
                             COALESCE((_dados->>'servico')::boolean,false),_operador_id);
    v_total:=(c->>'total')::numeric; v_pago:=(c->>'pago')::numeric;
    IF v_pago<>v_total THEN
      RAISE EXCEPTION 'A soma dos pagamentos (R$ %) não bate com o total (R$ %).',
        replace(to_char(v_pago, 'FM999999999990.00'), '.', ','), replace(to_char(v_total, 'FM999999999990.00'), '.', ',');
    END IF;
    -- Motivos que o código da correção não cobre (ele não traz valores): só o responsável, ou o
    -- mesmo motivo que a venda já tinha, com valor não pior.
    IF NOT public.sou_responsavel(_operador_id,_deposito_id) THEN
      v_motivos:=ARRAY(SELECT jsonb_array_elements_text(c->'motivos'));
      SELECT COALESCE(sum((x->>'valor')::numeric),0) INTO v_fiado_novo FROM jsonb_array_elements(_dados->'pagamentos') x WHERE x->>'forma'='fiado';
      IF 'fiado_acima_limite'=ANY(v_motivos) AND cliente IS NOT DISTINCT FROM v.cliente_id AND v_fiado_novo<=v_fiado_antes THEN
        v_motivos:=array_remove(v_motivos,'fiado_acima_limite');
      END IF;
      IF 'desconto_acima_limite'=ANY(v_motivos) AND v_acima_antes AND COALESCE(v.desconto,0)>0
         AND (c->>'desconto')::numeric<=COALESCE(v.desconto,0) THEN
        v_motivos:=array_remove(v_motivos,'desconto_acima_limite');
      END IF;
      IF 'taxa_entrega_reduzida'=ANY(v_motivos) AND v_acima_antes AND v_reducao_antes>0
         AND (c->>'taxa_entrega')::numeric>=COALESCE(v.taxa_entrega,0) THEN
        v_motivos:=array_remove(v_motivos,'taxa_entrega_reduzida');
      END IF;
      SELECT string_agg(CASE t.mot
               WHEN 'desconto_acima_limite' THEN 'Desconto acima do limite'
               WHEN 'taxa_entrega_reduzida' THEN 'Taxa de entrega reduzida'
               WHEN 'fiado_acima_limite' THEN 'Fiado acima do limite'
               WHEN 'total_menor_que_original' THEN 'Total menor que o da venda original' END, ', ' ORDER BY t.ord)
        INTO v_barrados
        FROM unnest(ARRAY['desconto_acima_limite','taxa_entrega_reduzida','fiado_acima_limite','total_menor_que_original']) WITH ORDINALITY AS t(mot, ord)
       WHERE t.mot=ANY(v_motivos);
      IF v_barrados IS NOT NULL THEN
        RAISE EXCEPTION 'Esta correção precisa do gerente para o valor (%). Use "Voltar" no cupom e finalize de novo com a autorização do gerente, ou peça ao gerente para fazer a correção.', v_barrados;
      END IF;
    END IF;
    UPDATE public.vendas SET subtotal=(c->>'subtotal')::numeric, desconto=(c->>'desconto')::numeric,
           taxa_entrega=(c->>'taxa_entrega')::numeric, taxa_servico=(c->>'taxa_servico')::numeric,
           total=v_total, valor_recebido=v_recebido, updated_at=now()
     WHERE id=v.id;
    PERFORM public.venda_lancar(v.id, _operador_id, s.id, _dados->'pagamentos');
    IF (public.caixa_calcular(s.id)->>'esperado_gaveta')::numeric < 0 THEN
      RAISE EXCEPTION 'O caixa não tem dinheiro suficiente para esta correção (a gaveta ficaria com R$ %).',
        replace(to_char((public.caixa_calcular(s.id)->>'esperado_gaveta')::numeric, 'FM999999999990.00'), '.', ',');
    END IF;
  ELSIF a.acao='excluir' THEN
    PERFORM public.venda_estornar(v.id, s.id, _operador_id, 'correcao', 'Exclusão autorizada da venda #'||v.numero||': '||_motivo);
    UPDATE public.vendas SET status='cancelada',cancelada_em=now(),cancelada_sessao_id=s.id,updated_at=now() WHERE id=v.id;
    PERFORM set_config('app.venda_desfazendo','1',true);
    UPDATE public.entregas SET status='cancelada',updated_at=now() WHERE venda_id=v.id AND deposito_id=_deposito_id AND status<>'cancelada';
    PERFORM set_config('app.venda_desfazendo','0',true);
  ELSE
    -- A venda volta à tela de venda: os itens permanecem, os valores lançados são estornados.
    PERFORM public.venda_estornar(v.id, s.id, _operador_id, 'reabertura', 'Reabertura autorizada da venda #'||v.numero||': '||_motivo);
    UPDATE public.vendas SET status='aberta',total_original=v.total,subtotal=0,total=0,taxa_servico=0,finalizada_em=NULL,valor_recebido=NULL,updated_at=now() WHERE id=v.id;
  END IF;
  SELECT to_jsonb(vs)||jsonb_build_object('itens',(SELECT jsonb_agg(to_jsonb(i)) FROM public.venda_itens i WHERE venda_id=vs.id),
                                          'pagamentos',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at, p.id) FROM public.venda_pagamentos p WHERE p.venda_id=vs.id))
    INTO newjson FROM public.vendas vs WHERE vs.id=v.id;
 ELSE
  IF m.tipo IN ('venda','entrega_recebida') OR m.venda_id IS NOT NULL THEN RAISE EXCEPTION 'Edite a venda, não o movimento de venda isolado.'; END IF;
  IF m.tipo='estorno' THEN RAISE EXCEPTION 'Este movimento já é um estorno e não pode ser corrigido.'; END IF;
  IF EXISTS(SELECT 1 FROM public.caixa_movimentos e WHERE e.estorno_de=m.id) THEN RAISE EXCEPTION 'Este movimento já foi estornado.'; END IF;
  IF m.descricao LIKE 'Pagamento de fiado%' AND m.cliente_lancamento_id IS NULL THEN RAISE EXCEPTION 'Este recebimento antigo não tem vínculo seguro com o fiado. A correção foi bloqueada para evitar divergências.'; END IF;
  oldjson:=to_jsonb(m);
  IF m.cliente_lancamento_id IS NOT NULL THEN
    SELECT * INTO l FROM public.cliente_lancamentos WHERE id=m.cliente_lancamento_id AND deposito_id=_deposito_id AND tipo='credito' AND venda_id IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Recebimento de fiado não encontrado.'; END IF;
  END IF;
  IF a.acao='editar' THEN
    IF (_dados->>'valor')::numeric IS NULL OR round((_dados->>'valor')::numeric,2)<=0 OR (_dados->>'tipo') NOT IN ('entrada','saida','sangria','suprimento') THEN RAISE EXCEPTION 'Movimento inválido.'; END IF;
    IF m.cliente_lancamento_id IS NOT NULL AND (_dados->>'tipo')<>'entrada' THEN RAISE EXCEPTION 'Recebimento de fiado deve continuar como entrada.'; END IF;
  ELSIF a.acao<>'excluir' THEN
    RAISE EXCEPTION 'Autorização inválida ou expirada. Solicite uma nova autorização.';
  END IF;
  v_descricao:=CASE WHEN a.acao='excluir' THEN 'Exclusão autorizada: ' ELSE 'Correção autorizada: ' END||_motivo;
  v_forma:=COALESCE(m.forma, CASE WHEN m.cliente_lancamento_id IS NOT NULL THEN 'sem_forma' ELSE 'dinheiro' END);
  -- Estorno do movimento e, se era recebimento de fiado, o débito que compensa o crédito.
  INSERT INTO public.caixa_movimentos(sessao_id,tipo,forma,valor,descricao,estorno_de,created_by,deposito_id)
  VALUES(s.id,'estorno',v_forma,m.valor,v_descricao,m.id,_operador_id,_deposito_id);
  IF l.id IS NOT NULL THEN
    INSERT INTO public.cliente_lancamentos(cliente_id,tipo,valor,descricao,forma_pagamento,estorno_de,created_by,deposito_id)
    VALUES(l.cliente_id,'debito',l.valor,v_descricao,l.forma_pagamento,l.id,_operador_id,_deposito_id);
  END IF;
  IF a.acao='excluir' THEN
    newjson:='null'::jsonb;
  ELSE
    -- Saída de dinheiro nova (sangria ou saída): como em caixa_movimentar, não passa do esperado
    -- na gaveta, já contando o que o estorno acima devolveu (efeito líquido).
    IF (_dados->>'tipo') IN ('sangria','saida') AND v_forma='dinheiro' THEN
      v_esperado:=(public.caixa_calcular(s.id)->>'esperado_gaveta')::numeric;
      IF round((_dados->>'valor')::numeric,2) > v_esperado THEN
        RAISE EXCEPTION '% passa do dinheiro esperado na gaveta (R$ %).',
          CASE WHEN _dados->>'tipo'='sangria' THEN 'A sangria' ELSE 'A saída' END,
          replace(to_char(v_esperado, 'FM999999999990.00'), '.', ',');
      END IF;
    END IF;
    IF l.id IS NOT NULL THEN
      INSERT INTO public.cliente_lancamentos(cliente_id,tipo,valor,descricao,forma_pagamento,created_by,deposito_id)
      VALUES(l.cliente_id,'credito',round((_dados->>'valor')::numeric,2),COALESCE(NULLIF(btrim(_dados->>'descricao'),''),l.descricao),l.forma_pagamento,_operador_id,_deposito_id)
      RETURNING id INTO v_novo_lanc;
    END IF;
    INSERT INTO public.caixa_movimentos(sessao_id,tipo,forma,valor,descricao,cliente_lancamento_id,created_by,deposito_id)
    VALUES(s.id,_dados->>'tipo',v_forma,round((_dados->>'valor')::numeric,2),_dados->>'descricao',v_novo_lanc,_operador_id,_deposito_id)
    RETURNING id INTO v_novo_mov;
    SELECT to_jsonb(cm) INTO newjson FROM public.caixa_movimentos cm WHERE cm.id=v_novo_mov;
  END IF;
  -- Excluir uma entrada/suprimento em dinheiro, ou baixar o valor dela, não deixa a gaveta negativa.
  IF v_forma='dinheiro' AND (public.caixa_calcular(s.id)->>'esperado_gaveta')::numeric < 0 THEN
    RAISE EXCEPTION 'O caixa não tem dinheiro suficiente para esta correção (a gaveta ficaria com R$ %).',
      replace(to_char((public.caixa_calcular(s.id)->>'esperado_gaveta')::numeric, 'FM999999999990.00'), '.', ',');
  END IF;
 END IF;
 UPDATE public.caixa_autorizacoes SET usado_em=now() WHERE id=a.id;
 INSERT INTO public.caixa_auditoria(deposito_id,operador_id,responsavel_id,registro_id,tipo,acao,motivo,antes,depois) VALUES(_deposito_id,_operador_id,a.responsavel_id,a.registro_id,a.tipo,a.acao,_motivo,oldjson,newjson);
 RETURN a.registro_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.caixa_corrigir_autorizado(text, uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_corrigir_autorizado(text, uuid, uuid, jsonb, text) TO service_role;
