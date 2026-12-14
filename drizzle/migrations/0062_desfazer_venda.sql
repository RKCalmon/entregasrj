-- Bloco 2, Task 9: cancelar, reabrir e corrigir desfazem tudo junto, só com lançamentos novos.
-- Cada parte do pagamento é estornada (venda_pagamentos.estornado_em); a parte que não é fiado
-- ganha um movimento "estorno" no caixa ligado ao original (estorno_de); a parte fiado ganha um
-- crédito que compensa o débito da venda (cliente_lancamentos.estorno_de); o estoque volta com o
-- motivo. Nada é apagado nem alterado em caixa_movimentos ou cliente_lancamentos. Idempotente.

-- 1) Interna: o estorno de um movimento de venda fica "na rua" (fora da gaveta) só quando o
--    original estava na rua e o dinheiro dessa entrega nunca entrou no caixa (sem
--    entrega_recebida). Vale também com a entrega já cancelada: o dinheiro não veio, então o
--    estorno não sai da gaveta. Com a entrega concluída e o dinheiro recebido, sai da gaveta.
CREATE OR REPLACE FUNCTION public.venda_estorno_na_rua(_movimento uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT m.na_rua AND NOT EXISTS (SELECT 1 FROM public.caixa_movimentos r
                                     WHERE r.venda_id = m.venda_id AND r.tipo = 'entrega_recebida')
      FROM public.caixa_movimentos m WHERE m.id = _movimento), false)
$$;
REVOKE ALL ON FUNCTION public.venda_estorno_na_rua(uuid) FROM PUBLIC, anon, authenticated;

-- 2) Interna: estorna os lançamentos ainda ativos da venda (já travada por quem chama) em
--    _sessao_destino (aberta). Com _conferir_gaveta, uma parte em dinheiro que sai da gaveta não
--    passa do esperado; a correção "editar" desliga e confere só o resultado final (>= 0), porque
--    relança a venda logo depois. Parte sem o lançamento original para compensar é recusada.
DROP FUNCTION IF EXISTS public.venda_estornar(uuid, uuid, uuid, text, text);
CREATE OR REPLACE FUNCTION public.venda_estornar(_venda uuid, _sessao_destino uuid, _operador uuid,
                                                 _motivo_estoque text, _descricao text,
                                                 _conferir_gaveta boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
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

  -- Estoque de volta, por produto, em ordem de id.
  FOR r IN SELECT produto_id, sum(quantidade) AS qtd FROM public.venda_itens
            WHERE venda_id = v.id GROUP BY produto_id ORDER BY produto_id LOOP
    PERFORM public.estoque_mover(r.produto_id, r.qtd, _motivo_estoque, _descricao, _operador, v.id);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_estornar(uuid, uuid, uuid, text, text, boolean) FROM PUBLIC, anon, authenticated;

-- 3) venda_lancar (mesma assinatura): igual à 0059, mas recusa a venda de entrega cuja entrega
--    já foi cancelada. O dinheiro dela nunca viria para a gaveta (a entrega cancelada não está
--    na rua nem vira entrega_recebida); lançar como recebido deixaria o caixa com dinheiro que
--    não existe. Vale para finalizar_venda e para a correção autorizada.
CREATE OR REPLACE FUNCTION public.venda_lancar(_venda uuid, _operador uuid, _sessao uuid, _pagamentos jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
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
  FOR r IN SELECT produto_id, sum(quantidade) AS qtd FROM public.venda_itens
            WHERE venda_id = v.id GROUP BY produto_id ORDER BY produto_id LOOP
    PERFORM public.estoque_mover(r.produto_id, -r.qtd, 'venda', 'Venda finalizada', _operador, v.id);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_lancar(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- 4) Cancelar a venda (assinatura nova). Aberta e sem nenhum lançamento: a equipe cancela.
--    Aberta que já teve pagamento (reaberta pelo "Voltar" ou pela correção, com os estornos já
--    feitos): conta como finalizada para a autorização — motivo e código do gerente (o gerente
--    não precisa) e caixa_auditoria —, sem estornar de novo. Finalizada: motivo, sem NFC-e
--    ativa, caixa aberto e o código do gerente; os estornos vão para o caixa aberto agora.
--    Cancelada: devolve o id e não faz nada.
--    Ordem das travas: a venda, depois o caixa aberto (a mesma de finalizar_venda).
DROP FUNCTION IF EXISTS public.cancelar_venda(uuid);
CREATE OR REPLACE FUNCTION public.cancelar_venda(_venda_id uuid, _motivo text DEFAULT NULL, _autorizacao text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v public.vendas%rowtype;
  v_sessao uuid;
  v_motivo text;
  v_responsavel uuid;
  v_antes jsonb;
  v_depois jsonb;
  v_reaberta boolean := false;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  -- 1) Trava a venda: o segundo cancelamento espera o primeiro e não grava nada. FOR NO KEY
  --    UPDATE: o gatilho da entrega concluída (que grava entrega_recebida com FK para a venda,
  --    FOR KEY SHARE) não fica preso nesta trava. Depois a entrega, e só então o caixa: a mesma
  --    ordem do gatilho (entrega → caixa), sem deadlock com o entregador.
  SELECT * INTO v FROM public.vendas WHERE id = _venda_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste estabelecimento.'; END IF;
  PERFORM public.exigir_deposito_ativo(v.deposito_id);
  PERFORM 1 FROM public.entregas WHERE venda_id = v.id ORDER BY id FOR UPDATE;
  -- Com entrega, a trava global da fila de avisos (0036, tomada por todo UPDATE de
  -- entregas.status) vem antes do caixa: o entregador de outra venda da loja trava
  -- entrega → aviso → caixa, e o cancelamento não pode segurar o caixa esperando o aviso.
  IF FOUND THEN PERFORM pg_advisory_xact_lock(87321451); END IF;
  IF v.status = 'cancelada' THEN RETURN v.id; END IF;

  IF v.status = 'aberta' THEN
    v_reaberta := EXISTS (SELECT 1 FROM public.venda_pagamentos WHERE venda_id = v.id)
               OR EXISTS (SELECT 1 FROM public.caixa_movimentos WHERE venda_id = v.id)
               OR EXISTS (SELECT 1 FROM public.cliente_lancamentos WHERE venda_id = v.id);
    IF v_reaberta THEN
      v_motivo := btrim(COALESCE(_motivo, ''));
      IF length(v_motivo) < 3 THEN RAISE EXCEPTION 'Informe o motivo do cancelamento.'; END IF;
      v_responsavel := public.autorizacao_consumir(_autorizacao, auth.uid(), v.deposito_id, 'venda', v.id, 'cancelar',
                                                   ARRAY['cancelamento']);
      v_antes := to_jsonb(v)
        || jsonb_build_object('itens', (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.venda_itens i WHERE i.venda_id = v.id),
                              'pagamentos', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at, p.id) FROM public.venda_pagamentos p WHERE p.venda_id = v.id));
    END IF;
    UPDATE public.vendas SET status = 'cancelada', cancelada_em = now() WHERE id = v.id;
    PERFORM set_config('app.venda_desfazendo', '1', true);
    UPDATE public.entregas SET status = 'cancelada', updated_at = now()
     WHERE venda_id = v.id AND deposito_id = v.deposito_id AND status <> 'cancelada';
    PERFORM set_config('app.venda_desfazendo', '0', true);
    IF v_reaberta THEN
      SELECT to_jsonb(vs)
        || jsonb_build_object('itens', (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.venda_itens i WHERE i.venda_id = vs.id),
                              'pagamentos', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at, p.id) FROM public.venda_pagamentos p WHERE p.venda_id = vs.id))
        INTO v_depois FROM public.vendas vs WHERE vs.id = v.id;
      INSERT INTO public.caixa_auditoria (deposito_id, operador_id, responsavel_id, registro_id, tipo, acao, motivo, antes, depois)
      VALUES (v.deposito_id, auth.uid(), COALESCE(v_responsavel, auth.uid()), v.id, 'venda', 'cancelar', v_motivo, v_antes, v_depois);
    END IF;
    RETURN v.id;
  END IF;
  IF v.status <> 'finalizada' THEN RAISE EXCEPTION 'Venda não encontrada neste estabelecimento.'; END IF;

  -- 2) Finalizada.
  v_motivo := btrim(COALESCE(_motivo, ''));
  IF length(v_motivo) < 3 THEN RAISE EXCEPTION 'Informe o motivo do cancelamento.'; END IF;
  IF EXISTS (SELECT 1 FROM public.nfce_notas WHERE venda_id = v.id
              AND status NOT IN ('cancelada','cancelado','erro','rejeitada','erro_autorizacao')) THEN
    RAISE EXCEPTION 'A venda possui NFC-e em processamento ou autorizada. Cancele a nota fiscal antes de voltar para a venda.';
  END IF;
  -- Caixa aberto travado (FOR UPDATE): o fechamento e a sangria esperam; o esperado na gaveta
  -- conferido no estorno não muda no meio.
  SELECT id INTO v_sessao FROM public.caixa_sessoes
   WHERE deposito_id = v.deposito_id AND status = 'aberta'
   LIMIT 1
   FOR UPDATE;
  IF v_sessao IS NULL THEN RAISE EXCEPTION 'Abra o caixa para cancelar uma venda finalizada.'; END IF;
  -- Código do gerente, com a venda e o caixa já travados.
  v_responsavel := public.autorizacao_consumir(_autorizacao, auth.uid(), v.deposito_id, 'venda', v.id, 'cancelar',
                                               ARRAY['cancelamento']);
  v_antes := to_jsonb(v)
    || jsonb_build_object('itens', (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.venda_itens i WHERE i.venda_id = v.id),
                          'pagamentos', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at, p.id) FROM public.venda_pagamentos p WHERE p.venda_id = v.id));
  PERFORM public.venda_estornar(v.id, v_sessao, auth.uid(), 'cancelamento',
                                'Cancelamento da venda #' || v.numero || ': ' || v_motivo);
  UPDATE public.vendas SET status = 'cancelada', cancelada_em = now(), cancelada_sessao_id = v_sessao WHERE id = v.id;
  PERFORM set_config('app.venda_desfazendo', '1', true);
  UPDATE public.entregas SET status = 'cancelada', updated_at = now()
   WHERE venda_id = v.id AND deposito_id = v.deposito_id AND status <> 'cancelada';
  PERFORM set_config('app.venda_desfazendo', '0', true);
  SELECT to_jsonb(vs)
    || jsonb_build_object('itens', (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.venda_itens i WHERE i.venda_id = vs.id),
                          'pagamentos', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at, p.id) FROM public.venda_pagamentos p WHERE p.venda_id = vs.id))
    INTO v_depois FROM public.vendas vs WHERE vs.id = v.id;
  INSERT INTO public.caixa_auditoria (deposito_id, operador_id, responsavel_id, registro_id, tipo, acao, motivo, antes, depois)
  VALUES (v.deposito_id, auth.uid(), COALESCE(v_responsavel, auth.uid()), v.id, 'venda', 'cancelar', v_motivo, v_antes, v_depois);
  RETURN v.id;
END;
$$;
REVOKE ALL ON FUNCTION public.cancelar_venda(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancelar_venda(uuid, text, text) TO authenticated;

-- 5) "Voltar" no cupom (mesma assinatura, mesmas conferências e mensagens, sem autorização): os
--    laços de estoque e fiado e o DELETE do caixa dão lugar a venda_estornar no caixa da venda.
--    Guarda o total estornado em vendas.total_original: finalizar de novo com total menor pede
--    o gerente (venda_calcular), e o caixa não fecha com a venda reaberta pendente (fechar_caixa).
CREATE OR REPLACE FUNCTION public.venda_reabrir_direto(_venda uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE v public.vendas%rowtype; s public.caixa_sessoes%rowtype;
 user_id uuid; deposito uuid; oldjson jsonb; newjson jsonb;
BEGIN
 user_id := auth.uid();
 IF user_id IS NULL THEN RAISE EXCEPTION 'Faça login para voltar para a venda.'; END IF;
 IF NOT public.sou_equipe() THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 deposito := public.deposito_ativo(user_id);
 IF deposito IS NULL THEN RAISE EXCEPTION 'Selecione um depósito antes de continuar.'; END IF;
 -- Travas: venda (FOR NO KEY UPDATE), entrega, caixa — a ordem de cancelar_venda.
 SELECT * INTO v FROM public.vendas WHERE id=_venda AND deposito_id=deposito FOR NO KEY UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste depósito.'; END IF;
 PERFORM 1 FROM public.entregas WHERE venda_id=v.id ORDER BY id FOR UPDATE;
 IF v.status<>'finalizada' THEN RAISE EXCEPTION 'A venda já está aberta ou cancelada.'; END IF;
 IF EXISTS(SELECT 1 FROM public.nfce_notas WHERE venda_id=v.id AND status NOT IN ('cancelada','cancelado','erro','rejeitada','erro_autorizacao')) THEN RAISE EXCEPTION 'A venda possui NFC-e em processamento ou autorizada. Cancele a nota fiscal antes de voltar para a venda.'; END IF;
 IF EXISTS(SELECT 1 FROM public.entregas WHERE venda_id=v.id AND deposito_id=deposito AND status IN ('entregue','cancelada')) THEN RAISE EXCEPTION 'A entrega desta venda já foi concluída ou cancelada. Não é possível voltar para a venda.'; END IF;
 SELECT * INTO s FROM public.caixa_sessoes WHERE id=v.sessao_caixa_id AND deposito_id=deposito FOR UPDATE;
 IF s.id IS NULL OR s.status<>'aberta' THEN RAISE EXCEPTION 'Este caixa já foi fechado. Não é possível voltar a venda para a tela de venda.'; END IF;
 oldjson := to_jsonb(v)||jsonb_build_object('itens',(SELECT jsonb_agg(to_jsonb(i)) FROM public.venda_itens i WHERE venda_id=v.id));
 BEGIN
   PERFORM public.venda_estornar(v.id, s.id, user_id, 'reabertura', 'Reabertura da venda #' || v.numero || ' (botão Voltar)');
 EXCEPTION WHEN raise_exception THEN
   -- Sem dinheiro na gaveta para devolver: o caminho é a correção autorizada, feita pelo próprio
   -- gerente (a correção do caixa recusa total menor e fiado acima do limite).
   IF SQLERRM LIKE 'O caixa não tem dinheiro suficiente%' THEN
     RAISE EXCEPTION '% Para voltar esta venda, o gerente faz a correção autorizada (Editar venda) no login dele: a correção que baixa o total ou passa valor para o fiado só passa com o gerente.', SQLERRM;
   END IF;
   RAISE;
 END;
 UPDATE public.vendas SET status='aberta',total_original=v.total,subtotal=0,total=0,taxa_servico=0,finalizada_em=NULL,valor_recebido=NULL,updated_at=now() WHERE id=v.id;
 SELECT to_jsonb(vs)||jsonb_build_object('itens',(SELECT jsonb_agg(to_jsonb(i)) FROM public.venda_itens i WHERE venda_id=vs.id)) INTO newjson FROM public.vendas vs WHERE vs.id=v.id;
 INSERT INTO public.caixa_auditoria(deposito_id,operador_id,responsavel_id,registro_id,tipo,acao,motivo,antes,depois) VALUES(deposito,user_id,user_id,v.id,'venda','reabrir','Voltar no cupom: reabertura da venda para edição',oldjson,newjson);
 RETURN v.id;
END;
$function$;
REVOKE ALL ON FUNCTION public.venda_reabrir_direto(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_reabrir_direto(uuid) TO authenticated;

-- 6) Correção autorizada (mesma assinatura e conferências). Só lançamentos novos:
--    - venda excluir/reabrir/editar: venda_estornar no caixa da venda (aberto);
--    - editar: troca os itens (o preço do gerente vale só aqui), recalcula com venda_calcular,
--      confere a soma e chama venda_lancar. O código da correção não traz valores (o gerente
--      autoriza antes dos dados novos existirem): fiado acima do limite, desconto acima do
--      limite, taxa de entrega reduzida ou total menor que o da venda só passam com o operador
--      responsável, ou quando a venda já tinha o mesmo motivo com valor não pior (desconto não
--      maior, taxa não menor, fiado do mesmo cliente não maior). Total menor, só o responsável.
--      Fora disso, o caminho é "Voltar" e finalizar, onde o código do gerente fica preso ao valor;
--    - reabrir: como o "Voltar", guarda o total estornado em vendas.total_original;
--    - movimento excluir/editar: estorno com estorno_de (e o débito que compensa o recebimento
--      de fiado); editar grava também o movimento novo (e o crédito novo).
--    Travas: o registro (venda, ou o caixa do movimento e depois o movimento), o caixa, e só
--    então o código (conferir e consumir na mesma transação, com o registro já travado).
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
    INSERT INTO public.venda_itens(venda_id,produto_id,quantidade,preco_unitario,deposito_id)
      SELECT v.id,(x->>'produto_id')::uuid,(x->>'quantidade')::numeric,round((x->>'preco_unitario')::numeric,2),_deposito_id FROM jsonb_array_elements(_dados->'itens') x;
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
