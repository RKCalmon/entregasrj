-- Bloco 2, Task 2: autorização do gerente por motivo, de uso único, presa à ação e ao objeto
-- (venda, movimento ou sessão de caixa). As funções de finalizar, cancelar e fechar (tasks
-- seguintes) chamam autorizacao_consumir; o servidor grava o código com gravarAutorizacao.
-- O responsável é decidido pelo nível (nivel_usuario admin/gerente) ou pelo Master, nunca pelo
-- nome do cargo (AGENTS.md). Idempotente.

-- 1) Motivos cobertos pelo código e listas fechadas de tipo e ação. total_menor_que_original:
--    a venda reaberta (Voltar ou correção "reabrir") finalizada de novo com total menor que o
--    da última finalização (vendas.total_original, 0059).
ALTER TABLE public.caixa_autorizacoes ADD COLUMN IF NOT EXISTS motivos text[] NOT NULL DEFAULT '{}';
-- Valores que o gerente autorizou (desconto, taxa de entrega, o saldo devedor do fiado depois
-- da venda e o total mínimo da venda reaberta, quando há): finalizar_venda recusa um desconto
-- maior, uma taxa menor, um saldo devedor maior ou um total menor que estes.
ALTER TABLE public.caixa_autorizacoes ADD COLUMN IF NOT EXISTS valores jsonb NOT NULL DEFAULT '{}';
ALTER TABLE public.caixa_autorizacoes DROP CONSTRAINT IF EXISTS caixa_autorizacoes_valores_check;
ALTER TABLE public.caixa_autorizacoes ADD CONSTRAINT caixa_autorizacoes_valores_check
  CHECK (jsonb_typeof(valores) = 'object');
ALTER TABLE public.caixa_autorizacoes DROP CONSTRAINT IF EXISTS caixa_autorizacoes_tipo_check;
ALTER TABLE public.caixa_autorizacoes ADD CONSTRAINT caixa_autorizacoes_tipo_check
  CHECK (tipo IN ('venda','movimento','sessao'));
ALTER TABLE public.caixa_autorizacoes DROP CONSTRAINT IF EXISTS caixa_autorizacoes_acao_check;
ALTER TABLE public.caixa_autorizacoes ADD CONSTRAINT caixa_autorizacoes_acao_check
  CHECK (acao IN ('editar','excluir','reabrir','finalizar','cancelar','fechar'));
ALTER TABLE public.caixa_autorizacoes DROP CONSTRAINT IF EXISTS caixa_autorizacoes_motivos_check;
ALTER TABLE public.caixa_autorizacoes ADD CONSTRAINT caixa_autorizacoes_motivos_check
  CHECK (motivos <@ ARRAY['desconto_acima_limite','taxa_entrega_reduzida','fiado_acima_limite','cancelamento','fechamento_entrega_na_rua',
                          'total_menor_que_original']);

-- 2) Limite de desconto da loja, em % do subtotal (comparado em centavos nas tasks seguintes).
ALTER TABLE public.empresa_config ADD COLUMN IF NOT EXISTS desconto_limite_pct numeric(5,2) NOT NULL DEFAULT 10;
ALTER TABLE public.empresa_config DROP CONSTRAINT IF EXISTS empresa_config_desconto_limite_pct_check;
ALTER TABLE public.empresa_config ADD CONSTRAINT empresa_config_desconto_limite_pct_check
  CHECK (desconto_limite_pct BETWEEN 0 AND 100);

-- 3) Quem pode autorizar na loja: Master ou nível admin/gerente nela. Interna.
CREATE OR REPLACE FUNCTION public.sou_responsavel(_user uuid, _deposito uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT _user IS NOT NULL AND _deposito IS NOT NULL
     AND (COALESCE(public.is_super_admin(_user), false)
          OR COALESCE(public.nivel_usuario(_user, _deposito) IN ('admin', 'gerente'), false))
$$;
REVOKE ALL ON FUNCTION public.sou_responsavel(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sou_responsavel(uuid, uuid) TO service_role;

-- 4) Lista de responsáveis da loja (mesma assinatura e retorno). Quem chama tem de ser da
--    equipe dessa loja (por nível) ou Master. Nome e cargo vêm do cadastro de funcionário da
--    loja; o Master sem cadastro aparece como "Master".
CREATE OR REPLACE FUNCTION public.caixa_responsaveis(_deposito_id uuid)
RETURNS TABLE(id uuid, nome text, cargo text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.id,
         COALESCE(f.nome, p.nome),
         COALESCE(f.cargo, CASE WHEN public.is_super_admin(p.id) THEN 'Master' END)
    FROM public.profiles p
    LEFT JOIN LATERAL (
      SELECT fu.nome, c.nome AS cargo
        FROM public.funcionarios fu
        JOIN public.cargos c ON c.id = fu.cargo_id
       WHERE fu.user_id = p.id AND fu.deposito_id = _deposito_id AND fu.ativo
       ORDER BY CASE c.nivel WHEN 'admin' THEN 1 WHEN 'gerente' THEN 2 ELSE 3 END, fu.created_at
       LIMIT 1
    ) f ON true
   WHERE (public.is_super_admin(auth.uid())
          OR COALESCE(public.nivel_usuario(auth.uid(), _deposito_id) IN ('admin', 'gerente', 'equipe'), false))
     AND public.sou_responsavel(p.id, _deposito_id)
   ORDER BY 2;
$$;
REVOKE ALL ON FUNCTION public.caixa_responsaveis(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_responsaveis(uuid) TO authenticated, service_role;

-- 5) Versão do registro autorizado: venda (com itens), movimento ou sessão de caixa.
--    As duas primeiras ficam iguais às da 0006.
CREATE OR REPLACE FUNCTION public.caixa_registro_versao(_tipo text, _id uuid, _deposito_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT md5(CASE WHEN _tipo='venda' THEN
 (SELECT (to_jsonb(v)::text || COALESCE((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id)::text FROM public.venda_itens i WHERE i.venda_id=v.id),'[]')) FROM public.vendas v WHERE v.id=_id AND v.deposito_id=_deposito_id)
 WHEN _tipo='sessao' THEN (SELECT to_jsonb(s)::text FROM public.caixa_sessoes s WHERE s.id=_id AND s.deposito_id=_deposito_id)
 ELSE (SELECT to_jsonb(m)::text FROM public.caixa_movimentos m WHERE m.id=_id AND m.deposito_id=_deposito_id) END);
$$;
REVOKE ALL ON FUNCTION public.caixa_registro_versao(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_registro_versao(text, uuid, uuid) TO service_role;

-- 6) Consome o código do gerente para uma operação. Interna (chamada pelas funções do caixa).
--    Devolve NULL se não há motivo, o próprio operador se ele é responsável, ou o responsável
--    que autorizou. Grava o uso e a auditoria na mesma transação da operação; a aprovação do
--    próprio responsável (sem código) também fica na auditoria.
CREATE OR REPLACE FUNCTION public.autorizacao_consumir(_token text, _operador uuid, _deposito uuid, _tipo text,
                                                       _registro uuid, _acao text, _motivos text[])
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
#variable_conflict use_variable
DECLARE
  v_ordem constant text[] := ARRAY['desconto_acima_limite','taxa_entrega_reduzida','fiado_acima_limite','cancelamento','fechamento_entrega_na_rua',
                                    'total_menor_que_original'];
  v_rotulos text;
  a public.caixa_autorizacoes%rowtype;
BEGIN
  IF _motivos IS NULL OR cardinality(_motivos) = 0 THEN
    RETURN NULL;
  END IF;
  IF NOT (_motivos <@ v_ordem) THEN
    RAISE EXCEPTION 'Motivo de autorização inválido.';
  END IF;
  IF public.sou_responsavel(_operador, _deposito) THEN
    INSERT INTO public.auditoria (deposito_id, user_id, user_nome, acao, entidade, registro_id, descricao, detalhes)
    VALUES (_deposito, _operador, (SELECT nome FROM public.profiles WHERE id = _operador), 'autorizacao_gerente', _tipo, _registro,
            'Aprovado pelo próprio responsável: ' || _acao,
            jsonb_build_object('acao', _acao, 'motivos', to_jsonb(_motivos), 'responsavel_id', _operador, 'proprio_responsavel', true));
    RETURN _operador;
  END IF;
  IF _token IS NULL OR _token = '' THEN
    SELECT string_agg(CASE m
             WHEN 'desconto_acima_limite' THEN 'Desconto acima do limite'
             WHEN 'taxa_entrega_reduzida' THEN 'Taxa de entrega reduzida'
             WHEN 'fiado_acima_limite' THEN 'Fiado acima do limite'
             WHEN 'cancelamento' THEN 'Cancelamento de venda finalizada'
             WHEN 'fechamento_entrega_na_rua' THEN 'Fechamento com entrega na rua'
             WHEN 'total_menor_que_original' THEN 'Total menor que o da venda original' END, ', ' ORDER BY o)
      INTO v_rotulos
      FROM unnest(v_ordem) WITH ORDINALITY AS t(m, o)
     WHERE m = ANY(_motivos);
    RAISE EXCEPTION 'Esta operação precisa de autorização do gerente: %.', v_rotulos;
  END IF;
  SELECT * INTO a FROM public.caixa_autorizacoes
   WHERE token_hash = encode(extensions.digest(_token, 'sha256'), 'hex')
   FOR UPDATE;
  IF NOT FOUND
     OR a.operador_id IS DISTINCT FROM _operador
     OR a.deposito_id IS DISTINCT FROM _deposito
     OR a.tipo IS DISTINCT FROM _tipo
     OR a.registro_id IS DISTINCT FROM _registro
     OR a.acao IS DISTINCT FROM _acao
     OR NOT (_motivos <@ a.motivos)
     OR a.usado_em IS NOT NULL
     OR a.expira_em <= now()
     OR a.versao IS DISTINCT FROM public.caixa_registro_versao(_tipo, _registro, _deposito)
     OR NOT public.sou_responsavel(a.responsavel_id, _deposito) THEN
    RAISE EXCEPTION 'Autorização inválida ou expirada. Solicite uma nova autorização.';
  END IF;
  UPDATE public.caixa_autorizacoes SET usado_em = now() WHERE id = a.id;
  INSERT INTO public.auditoria (deposito_id, user_id, user_nome, acao, entidade, registro_id, descricao, detalhes)
  VALUES (_deposito, _operador, (SELECT nome FROM public.profiles WHERE id = _operador), 'autorizacao_gerente', _tipo, _registro,
          'Autorização do gerente usada: ' || _acao,
          jsonb_build_object('acao', _acao, 'motivos', to_jsonb(_motivos), 'responsavel_id', a.responsavel_id));
  RETURN a.responsavel_id;
END;
$$;
REVOKE ALL ON FUNCTION public.autorizacao_consumir(text, uuid, uuid, text, uuid, text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.autorizacao_consumir(text, uuid, uuid, text, uuid, text, text[]) TO service_role;

-- 7) Correção autorizada: só a conferência do responsável muda (por nível, via
--    sou_responsavel). O resto é igual à 0022 e muda na Task 9.
CREATE OR REPLACE FUNCTION public.caixa_corrigir_autorizado(_token_hash text, _operador_id uuid, _deposito_id uuid, _dados jsonb, _motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_variable
DECLARE a public.caixa_autorizacoes%rowtype; v public.vendas%rowtype; m public.caixa_movimentos%rowtype;
 s public.caixa_sessoes%rowtype; r record; j jsonb; oldjson jsonb; newjson jsonb;
 subtotal numeric; total numeric; servico numeric; cliente uuid; fp text; saldo numeric; alvo numeric; delta numeric;
BEGIN
 SELECT * INTO a FROM public.caixa_autorizacoes WHERE token_hash=_token_hash FOR UPDATE;
 IF NOT FOUND OR a.operador_id<>_operador_id OR a.deposito_id<>_deposito_id OR a.usado_em IS NOT NULL OR a.expira_em<=now() OR a.acao NOT IN ('editar','excluir','reabrir') OR cardinality(a.motivos)>0 THEN RAISE EXCEPTION 'Autorização inválida ou expirada. Solicite uma nova autorização.'; END IF;
 IF public.deposito_ativo(_operador_id) IS DISTINCT FROM _deposito_id THEN RAISE EXCEPTION 'O depósito ativo mudou. Solicite uma nova autorização.'; END IF;
 IF NOT public.sou_responsavel(a.responsavel_id, _deposito_id) THEN RAISE EXCEPTION 'O responsável não está mais autorizado neste depósito.'; END IF;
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
  IF EXISTS(SELECT 1 FROM public.nfce_notas WHERE venda_id=v.id AND status NOT IN ('cancelada','cancelado','erro','rejeitada','erro_autorizacao')) THEN RAISE EXCEPTION 'A venda possui NFC-e em processamento ou autorizada. Cancele a nota fiscal antes de corrigir a venda.'; END IF;
  IF a.acao='reabrir' AND EXISTS(SELECT 1 FROM public.entregas WHERE venda_id=v.id AND deposito_id=_deposito_id AND status IN ('entregue','cancelada')) THEN RAISE EXCEPTION 'A entrega desta venda já foi concluída ou cancelada. Não é possível voltar para a venda.'; END IF;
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
    CASE WHEN a.acao IN ('excluir','reabrir') THEN 0 ELSE COALESCE((SELECT sum((x->>'quantidade')::numeric) FROM jsonb_array_elements(_dados->'itens') x WHERE (x->>'produto_id')::uuid=p.id),0) END AS nova
    FROM public.produtos p WHERE p.deposito_id=_deposito_id AND (p.id IN (SELECT produto_id FROM public.venda_itens WHERE venda_id=v.id) OR (a.acao='editar' AND p.id IN (SELECT (x->>'produto_id')::uuid FROM jsonb_array_elements(_dados->'itens') x))) ORDER BY p.id FOR UPDATE OF p LOOP
    delta:=r.antiga-r.nova;
    IF delta<>0 THEN
      UPDATE public.produtos SET estoque_atual=estoque_atual+delta,updated_at=now() WHERE id=r.id AND deposito_id=_deposito_id;
      INSERT INTO public.estoque_movimentos(produto_id,tipo,quantidade,venda_id,descricao,created_by,deposito_id) VALUES(r.id,CASE WHEN delta>0 THEN 'entrada' ELSE 'saida' END,abs(delta),v.id,CASE WHEN a.acao='reabrir' THEN 'Reabertura autorizada: ' ELSE 'Correção autorizada: ' END||_motivo,_operador_id,_deposito_id);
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
  ELSIF a.acao='reabrir' THEN
    -- A venda volta à tela de venda: os itens permanecem, os valores lançados são desfeitos.
    UPDATE public.vendas SET status='aberta',subtotal=0,total=0,taxa_servico=0,finalizada_em=NULL,valor_recebido=NULL,updated_at=now() WHERE id=v.id;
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
$function$;
REVOKE ALL ON FUNCTION public.caixa_corrigir_autorizado(text, uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_corrigir_autorizado(text, uuid, uuid, jsonb, text) TO service_role;
