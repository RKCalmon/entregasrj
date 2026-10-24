CREATE TABLE public.caixa_autorizacoes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text NOT NULL UNIQUE,
 operador_id uuid NOT NULL, responsavel_id uuid NOT NULL, deposito_id uuid NOT NULL REFERENCES public.depositos(id) ON DELETE CASCADE,
 registro_id uuid NOT NULL, tipo text NOT NULL, acao text NOT NULL,
 versao text NOT NULL, expira_em timestamptz NOT NULL DEFAULT now() + interval '5 minutes', usado_em timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.caixa_autorizacoes TO service_role;
ALTER TABLE public.caixa_autorizacoes ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.caixa_auditoria (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), deposito_id uuid NOT NULL REFERENCES public.depositos(id) ON DELETE CASCADE,
 operador_id uuid NOT NULL, responsavel_id uuid NOT NULL, registro_id uuid NOT NULL, tipo text NOT NULL, acao text NOT NULL,
 motivo text NOT NULL, antes jsonb NOT NULL, depois jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.caixa_auditoria TO authenticated;
GRANT ALL ON public.caixa_auditoria TO service_role;
ALTER TABLE public.caixa_auditoria ENABLE ROW LEVEL SECURITY;
CREATE POLICY caixa_auditoria_leitura ON public.caixa_auditoria FOR SELECT TO authenticated USING (public.pertence_deposito(auth.uid(), deposito_id) AND public.is_admin_or_manager(auth.uid()));
ALTER TABLE public.caixa_movimentos ADD COLUMN IF NOT EXISTS cliente_lancamento_id uuid REFERENCES public.cliente_lancamentos(id) ON DELETE SET NULL;
CREATE INDEX caixa_movimentos_cliente_lancamento_idx ON public.caixa_movimentos(cliente_lancamento_id);
UPDATE public.caixa_movimentos m SET cliente_lancamento_id=l.id
FROM public.cliente_lancamentos l
WHERE m.cliente_lancamento_id IS NULL AND m.tipo='entrada' AND l.tipo='credito' AND l.venda_id IS NULL
 AND m.deposito_id=l.deposito_id AND m.valor=l.valor AND m.created_at=l.created_at
 AND m.created_by IS NOT DISTINCT FROM l.created_by
 AND m.descricao='Pagamento de fiado — cliente '||l.cliente_id::text
 AND (SELECT count(*) FROM public.cliente_lancamentos x WHERE x.deposito_id=l.deposito_id AND x.tipo='credito' AND x.venda_id IS NULL AND x.valor=m.valor AND x.created_at=m.created_at AND x.created_by IS NOT DISTINCT FROM m.created_by)=1;
CREATE OR REPLACE FUNCTION public.caixa_responsaveis(_deposito_id uuid)
RETURNS TABLE(id uuid, nome text, cargo text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public
AS $$
 SELECT DISTINCT p.id, COALESCE(f.nome,p.nome), COALESCE(fc.nome,pc.nome)
 FROM public.profiles p
 LEFT JOIN public.cargos pc ON pc.id=p.cargo_id
 LEFT JOIN public.funcionarios f ON f.deposito_id=_deposito_id AND f.ativo AND (f.user_id=p.id OR (f.user_id IS NULL AND f.cpf=p.cpf))
 LEFT JOIN public.cargos fc ON fc.id=f.cargo_id
 WHERE public.pertence_deposito(auth.uid(),_deposito_id)
 AND (EXISTS (SELECT 1 FROM public.funcionarios ofi WHERE ofi.deposito_id=_deposito_id AND ofi.ativo AND (ofi.user_id=auth.uid() OR ofi.cpf=(SELECT cpf FROM public.profiles WHERE id=auth.uid()))) OR public.is_super_admin(auth.uid()) OR public.is_admin_or_manager(auth.uid()))
 AND (public.is_super_admin(p.id) OR EXISTS(SELECT 1 FROM public.usuario_depositos ud WHERE ud.user_id=p.id AND ud.deposito_id=_deposito_id))
 AND (lower(fc.nome) IN ('gestor','diretor','gerente') OR (f.id IS NULL AND p.deposito_id=_deposito_id AND lower(pc.nome) IN ('gestor','diretor','gerente')) OR public.is_super_admin(p.id))
 ORDER BY 2;
$$;
REVOKE ALL ON FUNCTION public.caixa_responsaveis(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.caixa_responsaveis(uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.caixa_registro_versao(_tipo text,_id uuid,_deposito_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT md5(CASE WHEN _tipo='venda' THEN
 (SELECT (to_jsonb(v)::text || COALESCE((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id)::text FROM public.venda_itens i WHERE i.venda_id=v.id),'[]')) FROM public.vendas v WHERE v.id=_id AND v.deposito_id=_deposito_id)
 ELSE (SELECT to_jsonb(m)::text FROM public.caixa_movimentos m WHERE m.id=_id AND m.deposito_id=_deposito_id) END);
$$;
REVOKE ALL ON FUNCTION public.caixa_registro_versao(text,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_registro_versao(text,uuid,uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.caixa_corrigir_autorizado(_token_hash text,_operador_id uuid,_deposito_id uuid,_dados jsonb,_motivo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.caixa_autorizacoes%rowtype; v public.vendas%rowtype; m public.caixa_movimentos%rowtype;
 s public.caixa_sessoes%rowtype; r record; j jsonb; oldjson jsonb; newjson jsonb;
 subtotal numeric; total numeric; servico numeric; cliente uuid; fp text; saldo numeric; alvo numeric; delta numeric;
BEGIN
 SELECT * INTO a FROM public.caixa_autorizacoes WHERE token_hash=_token_hash FOR UPDATE;
 IF NOT FOUND OR a.operador_id<>_operador_id OR a.deposito_id<>_deposito_id OR a.usado_em IS NOT NULL OR a.expira_em<=now() THEN RAISE EXCEPTION 'Autorização inválida ou expirada. Solicite uma nova autorização.'; END IF;
 IF public.deposito_ativo(_operador_id) IS DISTINCT FROM _deposito_id THEN RAISE EXCEPTION 'O depósito ativo mudou. Solicite uma nova autorização.'; END IF;
 IF NOT (public.is_super_admin(a.responsavel_id) OR EXISTS (
 SELECT 1 FROM public.funcionarios f JOIN public.cargos c ON c.id=f.cargo_id JOIN public.profiles p ON (f.user_id=p.id OR (f.user_id IS NULL AND f.cpf=p.cpf))
 JOIN public.usuario_depositos ud ON ud.user_id=p.id AND ud.deposito_id=f.deposito_id
 WHERE p.id=a.responsavel_id AND f.deposito_id=_deposito_id AND f.ativo AND lower(c.nome) IN ('gestor','diretor','gerente')
 ) OR EXISTS (SELECT 1 FROM public.profiles p JOIN public.cargos c ON c.id=p.cargo_id JOIN public.usuario_depositos ud ON ud.user_id=p.id AND ud.deposito_id=_deposito_id WHERE p.id=a.responsavel_id AND p.deposito_id=_deposito_id AND lower(c.nome) IN ('gestor','diretor','gerente') AND NOT EXISTS(SELECT 1 FROM public.funcionarios f WHERE f.deposito_id=_deposito_id AND (f.user_id=p.id OR f.cpf=p.cpf)))) THEN RAISE EXCEPTION 'O responsável não está mais autorizado neste depósito.'; END IF;
 IF length(trim(_motivo))<3 THEN RAISE EXCEPTION 'Informe o motivo da correção.'; END IF;
 IF a.tipo='venda' THEN
 SELECT * INTO v FROM public.vendas WHERE id=a.registro_id AND deposito_id=_deposito_id FOR UPDATE;
 IF NOT FOUND OR v.status<>'finalizada' THEN RAISE EXCEPTION 'Venda não encontrada ou já cancelada.'; END IF;
 SELECT * INTO s FROM public.caixa_sessoes WHERE id=v.sessao_caixa_id AND deposito_id=_deposito_id FOR UPDATE;
 ELSE
 SELECT * INTO m FROM public.caixa_movimentos WHERE id=a.registro_id AND deposito_id=_deposito_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Movimento não encontrado.'; END IF;
 SELECT * INTO s FROM public.caixa_sessoes WHERE id=m.sessao_id AND deposito_id=_deposito_id FOR UPDATE;
 END IF;
 IF s.id IS NULL OR s.status<>'aberta' THEN RAISE EXCEPTION 'Este caixa já foi fechado. Não é possível alterar seus movimentos.'; END IF;
 IF public.caixa_registro_versao(a.tipo,a.registro_id,_deposito_id) IS DISTINCT FROM a.versao THEN RAISE EXCEPTION 'O registro foi alterado por outro usuário. Atualize e solicite nova autorização.'; END IF;
 IF a.tipo='venda' THEN
 IF EXISTS(SELECT 1 FROM public.nfce_notas WHERE venda_id=v.id AND status NOT IN ('cancelada','erro','rejeitada')) THEN RAISE EXCEPTION 'A venda possui NFC-e em processamento ou autorizada. Cancele a nota fiscal antes de corrigir a venda.'; END IF;
 oldjson:=to_jsonb(v)||jsonb_build_object('itens',(SELECT jsonb_agg(to_jsonb(i)) FROM public.venda_itens i WHERE venda_id=v.id));
 IF a.acao='editar' THEN
 IF jsonb_typeof(_dados->'itens') IS DISTINCT FROM 'array' OR jsonb_array_length(_dados->'itens')=0 THEN RAISE EXCEPTION 'Adicione ao menos um item.'; END IF;
 subtotal:=0;
 FOR j IN SELECT * FROM jsonb_array_elements(_dados->'itens') LOOP
 IF (j->>'quantidade')::numeric<=0 OR (j->>'preco_unitario')::numeric<0 THEN RAISE EXCEPTION 'Quantidade ou preço inválido.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.produtos WHERE id=(j->>'produto_id')::uuid AND deposito_id=_deposito_id) THEN RAISE EXCEPTION 'Produto de outro depósito ou não encontrado.'; END IF;
 subtotal:=subtotal+(j->>'quantidade')::numeric*(j->>'preco_unitario')::numeric;
 END LOOP;
 subtotal:=round(subtotal,2); total:=round(subtotal-(_dados->>'desconto')::numeric+(_dados->>'taxa_entrega')::numeric,2);
 IF total IS NULL OR total<=0 OR (_dados->>'desconto')::numeric<0 OR (_dados->>'taxa_entrega')::numeric<0 THEN RAISE EXCEPTION 'Valores inválidos para a venda.'; END IF;
 cliente:=NULLIF(_dados->>'cliente_id','')::uuid; fp:=_dados->>'forma_pagamento';
 IF fp NOT IN ('dinheiro','pix','debito','credito','fiado') OR (fp='fiado' AND cliente IS NULL) THEN RAISE EXCEPTION 'Forma de pagamento inválida ou fiado sem cliente.'; END IF;
 IF cliente IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.clientes WHERE id=cliente AND deposito_id=_deposito_id) THEN RAISE EXCEPTION 'Cliente de outro depósito ou não encontrado.'; END IF;
 servico:=CASE WHEN v.tipo='mesa' AND COALESCE((_dados->>'servico')::boolean,false) THEN round(total*0.1,2) ELSE 0 END;
 END IF;
 -- Lock products in deterministic order; post only the net stock change.
 FOR r IN SELECT p.id,p.estoque_atual, COALESCE((SELECT sum(i.quantidade) FROM public.venda_itens i WHERE i.venda_id=v.id AND i.produto_id=p.id),0) AS antiga,
 CASE WHEN a.acao='excluir' THEN 0 ELSE COALESCE((SELECT sum((x->>'quantidade')::numeric) FROM jsonb_array_elements(_dados->'itens') x WHERE (x->>'produto_id')::uuid=p.id),0) END AS nova
 FROM public.produtos p WHERE p.deposito_id=_deposito_id AND (p.id IN (SELECT produto_id FROM public.venda_itens WHERE venda_id=v.id) OR (a.acao='editar' AND p.id IN (SELECT (x->>'produto_id')::uuid FROM jsonb_array_elements(_dados->'itens') x))) ORDER BY p.id FOR UPDATE OF p LOOP
 delta:=r.antiga-r.nova;
 IF delta<>0 THEN
 UPDATE public.produtos SET estoque_atual=estoque_atual+delta,updated_at=now() WHERE id=r.id AND deposito_id=_deposito_id;
 INSERT INTO public.estoque_movimentos(produto_id,tipo,quantidade,venda_id,descricao,created_by,deposito_id) VALUES(r.id,CASE WHEN delta>0 THEN 'entrada' ELSE 'saida' END,abs(delta),v.id,'Correção autorizada: '||_motivo,_operador_id,_deposito_id);
 END IF;
 END LOOP;
 -- Preserve original debts and payments; reconcile linked sale debt by compensating entries.
 FOR r IN SELECT c.id FROM public.clientes c WHERE c.deposito_id=_deposito_id AND (c.id=v.cliente_id OR c.id=cliente OR c.id IN (SELECT cliente_id FROM public.cliente_lancamentos WHERE venda_id=v.id)) ORDER BY c.id FOR UPDATE LOOP
 SELECT COALESCE(sum(CASE WHEN tipo='debito' THEN valor ELSE -valor END),0) INTO saldo FROM public.cliente_lancamentos WHERE venda_id=v.id AND cliente_id=r.id AND deposito_id=_deposito_id;
 alvo:=CASE WHEN a.acao='editar' AND fp='fiado' AND cliente=r.id THEN total+servico ELSE 0 END; delta:=alvo-saldo;
 IF delta<>0 THEN INSERT INTO public.cliente_lancamentos(cliente_id,tipo,valor,descricao,venda_id,forma_pagamento,created_by,deposito_id) VALUES(r.id,CASE WHEN delta>0 THEN 'debito' ELSE 'credito' END,abs(delta),'Correção autorizada da venda #'||v.numero||': '||_motivo,v.id,'fiado',_operador_id,_deposito_id); END IF;
 END LOOP;
 DELETE FROM public.caixa_movimentos WHERE venda_id=v.id AND tipo='venda' AND deposito_id=_deposito_id;
 IF a.acao='excluir' THEN
 UPDATE public.vendas SET status='cancelada',updated_at=now() WHERE id=v.id;
 UPDATE public.entregas SET status='cancelada',updated_at=now() WHERE venda_id=v.id AND deposito_id=_deposito_id;
 ELSE
 DELETE FROM public.venda_itens WHERE venda_id=v.id AND deposito_id=_deposito_id;
 INSERT INTO public.venda_itens(venda_id,produto_id,quantidade,preco_unitario,deposito_id)
 SELECT v.id,(x->>'produto_id')::uuid,(x->>'quantidade')::numeric,(x->>'preco_unitario')::numeric,_deposito_id FROM jsonb_array_elements(_dados->'itens') x;
 UPDATE public.vendas SET subtotal=subtotal, total=total, desconto=(_dados->>'desconto')::numeric,taxa_entrega=(_dados->>'taxa_entrega')::numeric,taxa_servico=servico,cliente_id=cliente,forma_pagamento=fp,valor_recebido=CASE WHEN fp='dinheiro' THEN NULLIF(_dados->>'valor_recebido','')::numeric ELSE NULL END,observacoes=_dados->>'observacoes',updated_at=now() WHERE id=v.id;
 IF fp<>'fiado' THEN INSERT INTO public.caixa_movimentos(sessao_id,tipo,valor,descricao,venda_id,created_by,deposito_id) VALUES(s.id,'venda',total+servico,'Venda #'||v.numero,v.id,_operador_id,_deposito_id); END IF;
 END IF;
 SELECT to_jsonb(vs)||jsonb_build_object('itens',(SELECT jsonb_agg(to_jsonb(i)) FROM public.venda_itens i WHERE venda_id=vs.id)) INTO newjson FROM public.vendas vs WHERE vs.id=v.id;
 ELSE
 IF m.tipo='venda' OR m.venda_id IS NOT NULL THEN RAISE EXCEPTION 'Edite a venda, não o movimento de venda isolado.'; END IF;
 IF m.descricao LIKE 'Pagamento de fiado%' AND m.cliente_lancamento_id IS NULL THEN RAISE EXCEPTION 'Este recebimento antigo não tem vínculo seguro com o fiado. A correção foi bloqueada para evitar divergências.'; END IF;
 oldjson:=to_jsonb(m);
 IF m.cliente_lancamento_id IS NOT NULL THEN
 PERFORM 1 FROM public.cliente_lancamentos WHERE id=m.cliente_lancamento_id AND deposito_id=_deposito_id AND tipo='credito' AND venda_id IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Recebimento de fiado não encontrado.'; END IF;
 END IF;
 IF a.acao='excluir' THEN
 DELETE FROM public.caixa_movimentos WHERE id=m.id AND deposito_id=_deposito_id;
 IF m.cliente_lancamento_id IS NOT NULL THEN DELETE FROM public.cliente_lancamentos WHERE id=m.cliente_lancamento_id AND deposito_id=_deposito_id; END IF;
 newjson:='null'::jsonb;
 ELSE
 IF (_dados->>'valor')::numeric IS NULL OR (_dados->>'valor')::numeric<=0 OR (_dados->>'tipo') NOT IN ('entrada','saida','sangria','suprimento') THEN RAISE EXCEPTION 'Movimento inválido.'; END IF;
 IF m.cliente_lancamento_id IS NOT NULL AND (_dados->>'tipo')<>'entrada' THEN RAISE EXCEPTION 'Recebimento de fiado deve continuar como entrada.'; END IF;
 UPDATE public.caixa_movimentos SET tipo=_dados->>'tipo',valor=(_dados->>'valor')::numeric,descricao=_dados->>'descricao' WHERE id=m.id;
 IF m.cliente_lancamento_id IS NOT NULL THEN UPDATE public.cliente_lancamentos SET valor=(_dados->>'valor')::numeric,descricao=_dados->>'descricao' WHERE id=m.cliente_lancamento_id AND deposito_id=_deposito_id; END IF;
 SELECT to_jsonb(cm) INTO newjson FROM public.caixa_movimentos cm WHERE cm.id=m.id;
 END IF;
 END IF;
 UPDATE public.caixa_autorizacoes SET usado_em=now() WHERE id=a.id;
 INSERT INTO public.caixa_auditoria(deposito_id,operador_id,responsavel_id,registro_id,tipo,acao,motivo,antes,depois) VALUES(_deposito_id,_operador_id,a.responsavel_id,a.registro_id,a.tipo,a.acao,_motivo,oldjson,newjson);
 RETURN a.registro_id;
END;
$$;
REVOKE ALL ON FUNCTION public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text) TO service_role;
CREATE OR REPLACE FUNCTION public.registrar_pagamento_fiado(_cliente_id uuid,_valor numeric,_forma_pagamento text,_descricao text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_id uuid; v_sessao uuid; v_dep uuid;
BEGIN
 IF _valor IS NULL OR _valor<=0 THEN RAISE EXCEPTION 'Valor inválido'; END IF;
 SELECT deposito_id INTO v_dep FROM public.clientes WHERE id=_cliente_id;
 PERFORM public.exigir_deposito_ativo(v_dep);
 INSERT INTO public.cliente_lancamentos(cliente_id,tipo,valor,descricao,forma_pagamento,created_by,deposito_id) VALUES(_cliente_id,'credito',_valor,COALESCE(_descricao,'Pagamento de fiado'),_forma_pagamento,auth.uid(),v_dep) RETURNING id INTO v_id;
 SELECT id INTO v_sessao FROM public.caixa_sessoes WHERE status='aberta' AND deposito_id=v_dep LIMIT 1;
 IF v_sessao IS NOT NULL THEN INSERT INTO public.caixa_movimentos(sessao_id,tipo,valor,descricao,created_by,deposito_id,cliente_lancamento_id) VALUES(v_sessao,'entrada',_valor,'Pagamento de fiado — cliente '||_cliente_id,auth.uid(),v_dep,v_id); END IF;
 RETURN v_id;
END;
$$;