ALTER TABLE public.pedidos_app ADD COLUMN venda_id uuid REFERENCES public.vendas(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX pedidos_app_venda_unica ON public.pedidos_app(venda_id) WHERE venda_id IS NOT NULL;
CREATE OR REPLACE FUNCTION public.vincular_pedido_app(_pedido uuid, _venda uuid, _endereco jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE p public.pedidos_app%ROWTYPE; v public.vendas%ROWTYPE; e uuid; item jsonb;
BEGIN
 IF auth.uid() IS NULL OR public.has_role(auth.uid(),'cliente') THEN RAISE EXCEPTION 'Apenas a equipe pode atender pedidos'; END IF;
 SELECT * INTO p FROM public.pedidos_app WHERE id=_pedido FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado neste estabelecimento'; END IF;
 PERFORM public.exigir_deposito_ativo(p.deposito_id);
 IF p.venda_id IS NOT NULL THEN
   IF p.venda_id<>_venda THEN RAISE EXCEPTION 'Este pedido já está em atendimento'; END IF;
   SELECT id INTO e FROM public.entregas WHERE venda_id=_venda;
   RETURN e;
 END IF;
 IF p.status<>'pendente' THEN RAISE EXCEPTION 'Este pedido não está pendente'; END IF;
 SELECT * INTO v FROM public.vendas WHERE id=_venda FOR UPDATE;
 IF NOT FOUND OR v.deposito_id<>p.deposito_id OR v.status<>'aberta' OR v.tipo<>'entrega' THEN RAISE EXCEPTION 'Venda de entrega inválida'; END IF;
 IF EXISTS(SELECT 1 FROM public.venda_itens WHERE venda_id=_venda) OR EXISTS(SELECT 1 FROM public.entregas WHERE venda_id=_venda) THEN RAISE EXCEPTION 'Venda já possui itens ou entrega'; END IF;
 IF jsonb_typeof(p.itens)<>'array' OR jsonb_array_length(p.itens)=0 THEN RAISE EXCEPTION 'Pedido sem itens'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p.itens) LOOP
   IF (item->>'quantidade')::numeric<=0 OR (item->>'preco')::numeric<0 OR item->>'produto_id' IS NULL THEN RAISE EXCEPTION 'Item do pedido inválido'; END IF;
   INSERT INTO public.venda_itens(venda_id,produto_id,quantidade,preco_unitario,observacoes,deposito_id)
   VALUES(_venda,(item->>'produto_id')::uuid,(item->>'quantidade')::numeric,(item->>'preco')::numeric,CASE WHEN item->>'sem_gelo'='true' THEN '(sem gelo)' END,p.deposito_id);
 END LOOP;
 UPDATE public.vendas SET cliente_id=p.cliente_id,forma_pagamento=p.forma_pagamento,taxa_entrega=p.taxa_entrega,valor_recebido=CASE WHEN p.forma_pagamento='dinheiro' THEN p.troco_para END WHERE id=_venda;
 INSERT INTO public.entregas(venda_id,destinatario,telefone,referencia,cep,logradouro,numero,complemento,bairro,cidade,uf,deposito_id)
 VALUES(_venda,COALESCE(_endereco->>'destinatario',p.cliente_nome),COALESCE(_endereco->>'telefone',p.cliente_telefone),COALESCE(_endereco->>'referencia',p.cliente_ponto_referencia),COALESCE(_endereco->>'cep',p.cliente_cep),COALESCE(_endereco->>'logradouro',p.cliente_logradouro),COALESCE(_endereco->>'numero',p.cliente_numero),COALESCE(_endereco->>'complemento',p.cliente_complemento),COALESCE(_endereco->>'bairro',p.cliente_bairro),COALESCE(_endereco->>'cidade',p.cliente_cidade),COALESCE(_endereco->>'uf',p.cliente_uf),p.deposito_id) RETURNING id INTO e;
 UPDATE public.pedidos_app SET status='convertido',venda_id=_venda WHERE id=_pedido;
 RETURN e;
END; $$;
REVOKE ALL ON FUNCTION public.vincular_pedido_app(uuid,uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.vincular_pedido_app(uuid,uuid,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';