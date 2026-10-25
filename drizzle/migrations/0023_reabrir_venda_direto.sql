-- Botão "Voltar" na tela do cupom: reabre a venda finalizada direto, sem autorização do
-- responsável (pedido do usuário). Continua revertendo, em uma única transação, os deltas
-- lançados pela finalização (estoque, caixa e fiado) e guarda a auditoria da reabertura.
CREATE OR REPLACE FUNCTION public.venda_reabrir_direto(_venda uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v public.vendas%rowtype; s public.caixa_sessoes%rowtype; r record;
 user_id uuid; deposito uuid; oldjson jsonb; newjson jsonb;
BEGIN
 user_id := auth.uid();
 IF user_id IS NULL THEN RAISE EXCEPTION 'Faça login para voltar para a venda.'; END IF;
 deposito := public.deposito_ativo(user_id);
 IF deposito IS NULL THEN RAISE EXCEPTION 'Selecione um depósito antes de continuar.'; END IF;
 SELECT * INTO v FROM public.vendas WHERE id=_venda AND deposito_id=deposito FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste depósito.'; END IF;
 IF v.status<>'finalizada' THEN RAISE EXCEPTION 'A venda já está aberta ou cancelada.'; END IF;
 IF EXISTS(SELECT 1 FROM public.nfce_notas WHERE venda_id=v.id AND status NOT IN ('cancelada','cancelado','erro','rejeitada','erro_autorizacao')) THEN RAISE EXCEPTION 'A venda possui NFC-e em processamento ou autorizada. Cancele a nota fiscal antes de voltar para a venda.'; END IF;
 IF EXISTS(SELECT 1 FROM public.entregas WHERE venda_id=v.id AND deposito_id=deposito AND status IN ('entregue','cancelada')) THEN RAISE EXCEPTION 'A entrega desta venda já foi concluída ou cancelada. Não é possível voltar para a venda.'; END IF;
 SELECT * INTO s FROM public.caixa_sessoes WHERE id=v.sessao_caixa_id AND deposito_id=deposito FOR UPDATE;
 IF s.id IS NULL OR s.status<>'aberta' THEN RAISE EXCEPTION 'Este caixa já foi fechado. Não é possível voltar a venda para a tela de venda.'; END IF;
 oldjson := to_jsonb(v)||jsonb_build_object('itens',(SELECT jsonb_agg(to_jsonb(i)) FROM public.venda_itens i WHERE venda_id=v.id));
 -- Devolve o estoque vendido, em ordem determinística.
 FOR r IN SELECT p.id, COALESCE((SELECT sum(i.quantidade) FROM public.venda_itens i WHERE i.venda_id=v.id AND i.produto_id=p.id),0) AS devolver
   FROM public.produtos p WHERE p.deposito_id=deposito AND p.id IN (SELECT produto_id FROM public.venda_itens WHERE venda_id=v.id) ORDER BY p.id FOR UPDATE OF p LOOP
   IF r.devolver>0 THEN
     UPDATE public.produtos SET estoque_atual=estoque_atual+r.devolver,updated_at=now() WHERE id=r.id AND deposito_id=deposito;
     INSERT INTO public.estoque_movimentos(produto_id,tipo,quantidade,venda_id,descricao,created_by,deposito_id) VALUES(r.id,'entrada',r.devolver,v.id,'Reabertura da venda para edição (botão Voltar)',user_id,deposito);
   END IF;
 END LOOP;
 -- Estorna o fiado lançado pela venda com lançamentos compensatórios, preservando o histórico.
 FOR r IN SELECT c.id FROM public.clientes c WHERE c.deposito_id=deposito AND (c.id=v.cliente_id OR c.id IN (SELECT cliente_id FROM public.cliente_lancamentos WHERE venda_id=v.id)) ORDER BY c.id FOR UPDATE OF c LOOP
   DECLARE saldo numeric; delta numeric;
   BEGIN
     SELECT COALESCE(sum(CASE WHEN tipo='debito' THEN valor ELSE -valor END),0) INTO saldo FROM public.cliente_lancamentos WHERE venda_id=v.id AND cliente_id=r.id AND deposito_id=deposito;
     delta := -saldo;
     IF delta<>0 THEN INSERT INTO public.cliente_lancamentos(cliente_id,tipo,valor,descricao,venda_id,forma_pagamento,created_by,deposito_id) VALUES(r.id,CASE WHEN delta>0 THEN 'debito' ELSE 'credito' END,abs(delta),'Reabertura da venda #'||v.numero,v.id,'fiado',user_id,deposito); END IF;
   END;
 END LOOP;
 DELETE FROM public.caixa_movimentos WHERE venda_id=v.id AND tipo='venda' AND deposito_id=deposito;
 UPDATE public.vendas SET status='aberta',subtotal=0,total=0,taxa_servico=0,finalizada_em=NULL,valor_recebido=NULL,updated_at=now() WHERE id=v.id;
 SELECT to_jsonb(vs)||jsonb_build_object('itens',(SELECT jsonb_agg(to_jsonb(i)) FROM public.venda_itens i WHERE venda_id=vs.id)) INTO newjson FROM public.vendas vs WHERE vs.id=v.id;
 INSERT INTO public.caixa_auditoria(deposito_id,operador_id,responsavel_id,registro_id,tipo,acao,motivo,antes,depois) VALUES(deposito,user_id,user_id,v.id,'venda','reabrir','Voltar no cupom: reabertura da venda para edição',oldjson,newjson);
 RETURN v.id;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.venda_reabrir_direto(uuid) TO authenticated;