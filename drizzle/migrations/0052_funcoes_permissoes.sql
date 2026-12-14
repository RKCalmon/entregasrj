-- Bloco 1, Task 5: permissões das funções do banco e conferência de nível dentro delas.
--   * Ninguém sem login executa função sensível; anon só as públicas (cardápio, rastreio,
--     disponibilidade de entrega, configuração pública da loja e o helper da política do
--     realtime). authenticated só o que o navegador chama e os helpers das políticas.
--     As exclusivas do servidor ficam só com service_role.
--   * Funções do caixa e do fiado exigem equipe da loja ativa (sou_equipe()).
--   * Funções do entregador e do GPS conferem o nível na loja DA ENTREGA
--     (nivel_usuario(uid, entrega.deposito_id) = 'entregador'), não a loja ativa (decisão 0032).
--   * registrar_auditoria com sessão de usuário grava sempre o próprio usuário; ninguém
--     insere direto em auditoria. Perfis só nascem pelo handle_new_user.
--   * handle_new_user ignora role, deposito_id e cpf dos metadados (quem cria a pessoa grava
--     os vínculos e o CPF do perfil no servidor).
--   * Aviso de catálogo não dispara por mudança só de estoque, salvo quando cruza o zero.
-- Recusas de permissão: ERRCODE 42501, 'Você não tem permissão para isso.'
-- Idempotente: pode rodar de novo sem estragar nada.

-- 1) Cadastro de usuário: perfil sem loja até o servidor gravar os vínculos.
--    profiles.deposito_id deixa de ser obrigatório (antes vinha dos metadados ou de "deposito-10").
ALTER TABLE public.profiles ALTER COLUMN deposito_id DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Metadados só alimentam nome e troca de senha. role, deposito_id e cpf são ignorados:
  -- nível vem de funcionarios/clientes, a loja de usuario_depositos e o CPF do perfil é
  -- gravado pelo servidor (chave de serviço) logo depois de criar a conta. Assim um
  -- cadastro aberto não consegue se apropriar do CPF (e da identidade) de outra pessoa.
  INSERT INTO public.profiles (id, nome, email, cpf, must_change_password, deposito_id, deposito_ativo_id)
    VALUES (NEW.id,
            COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'nome'), ''), split_part(NEW.email, '@', 1)),
            NEW.email,
            NULL,
            COALESCE((NEW.raw_user_meta_data->>'must_change_password')::boolean, true),
            NULL,
            NULL);
  RETURN NEW;
END;
$$;

-- 2) Perfis só nascem pelo handle_new_user (dono da tabela): sem INSERT pelo navegador.
DO $$
DECLARE pol record;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd IN ('INSERT', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', pol.policyname);
  END LOOP;
END $$;
REVOKE INSERT ON public.profiles FROM anon, authenticated;

-- 3) Auditoria: só os gatilhos (tg_auditoria) e registrar_auditoria gravam.
REVOKE INSERT, UPDATE, DELETE ON public.auditoria FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.registrar_auditoria(_deposito_id uuid, _user_id uuid, _acao text, _entidade text, _descricao text, _registro_id uuid DEFAULT NULL::uuid, _valor numeric DEFAULT NULL::numeric, _detalhes jsonb DEFAULT NULL::jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_nome text;
  v_id uuid;
  v_user uuid := _user_id;
BEGIN
  -- Com sessão de usuário o autor é sempre quem chama; o servidor (service_role) e as
  -- migrações (sem claim) continuam informando o autor das ações privilegiadas.
  IF auth.role() IN ('authenticated', 'anon') THEN
    v_user := auth.uid();
  END IF;
  IF v_user IS NOT NULL AND NOT (public.pertence_deposito(v_user, _deposito_id) OR public.is_super_admin(v_user)) THEN
    RAISE EXCEPTION 'Usuário não pertence a este depósito.';
  END IF;
  IF v_user IS NOT NULL THEN
    SELECT nome INTO v_nome FROM public.profiles WHERE id = v_user;
  END IF;
  INSERT INTO public.auditoria (deposito_id, user_id, user_nome, acao, entidade, registro_id, descricao, valor, detalhes)
  VALUES (_deposito_id, v_user, v_nome, _acao, _entidade, _registro_id, COALESCE(_descricao, ''), _valor, _detalhes)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- 4) Loja ativa exigida sempre com usuário logado.
CREATE OR REPLACE FUNCTION public.exigir_deposito_ativo(_deposito_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  IF _deposito_id IS NULL THEN RAISE EXCEPTION 'Registro não encontrado'; END IF;
  IF _deposito_id IS DISTINCT FROM public.deposito_ativo(auth.uid()) THEN
    RAISE EXCEPTION 'Este registro pertence a outro depósito';
  END IF;
END; $$;

-- 5) Caixa, vendas e fiado: só a equipe da loja ativa.
CREATE OR REPLACE FUNCTION public.finalizar_venda(_venda_id uuid, _forma_pagamento text, _desconto numeric DEFAULT 0, _taxa_entrega numeric DEFAULT 0)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item RECORD; v_subtotal NUMERIC := 0; v_total NUMERIC;
  v_sessao UUID; v_status TEXT; v_cliente UUID; v_numero INT; v_dep UUID;
BEGIN
  IF NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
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
END; $$;

CREATE OR REPLACE FUNCTION public.fechar_caixa(_sessao_id uuid, _valor_fechamento numeric, _observacoes text DEFAULT NULL::text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_esperado NUMERIC; v_numero INT; v_dep UUID;
  v_data DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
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
END; $$;

CREATE OR REPLACE FUNCTION public.abrir_caixa(_valor_abertura numeric, _observacoes text DEFAULT NULL::text, _deposito_id uuid DEFAULT NULL::uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID; v_aberta UUID; v_dep UUID;
BEGIN
  IF NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  v_dep := COALESCE(_deposito_id, public.deposito_ativo(auth.uid()));
  IF v_dep IS NULL THEN RAISE EXCEPTION 'Depósito não informado'; END IF;
  IF NOT (public.is_super_admin(auth.uid()) OR public.pertence_deposito(auth.uid(), v_dep)) THEN
    RAISE EXCEPTION 'Você não tem acesso a este depósito';
  END IF;
  SELECT id INTO v_aberta FROM public.caixa_sessoes WHERE status='aberta' AND deposito_id=v_dep LIMIT 1;
  IF v_aberta IS NOT NULL THEN RAISE EXCEPTION 'Já existe um caixa aberto neste depósito'; END IF;
  INSERT INTO public.caixa_sessoes (aberto_por, valor_abertura, observacoes, deposito_id)
    VALUES (auth.uid(), COALESCE(_valor_abertura,0), _observacoes, v_dep)
    RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.registrar_pagamento_fiado(_cliente_id uuid, _valor numeric, _forma_pagamento text, _descricao text DEFAULT NULL::text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id uuid; v_sessao uuid; v_dep uuid;
BEGIN
 IF NOT public.sou_equipe() THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 IF _valor IS NULL OR _valor<=0 THEN RAISE EXCEPTION 'Valor inválido'; END IF;
 SELECT deposito_id INTO v_dep FROM public.clientes WHERE id=_cliente_id;
 PERFORM public.exigir_deposito_ativo(v_dep);
 INSERT INTO public.cliente_lancamentos(cliente_id,tipo,valor,descricao,forma_pagamento,created_by,deposito_id) VALUES(_cliente_id,'credito',_valor,COALESCE(_descricao,'Pagamento de fiado'),_forma_pagamento,auth.uid(),v_dep) RETURNING id INTO v_id;
 SELECT id INTO v_sessao FROM public.caixa_sessoes WHERE status='aberta' AND deposito_id=v_dep LIMIT 1;
 IF v_sessao IS NOT NULL THEN INSERT INTO public.caixa_movimentos(sessao_id,tipo,valor,descricao,created_by,deposito_id,cliente_lancamento_id) VALUES(v_sessao,'entrada',_valor,'Pagamento de fiado — cliente '||_cliente_id,auth.uid(),v_dep,v_id); END IF;
 RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancelar_venda(_venda_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_item RECORD; v_status TEXT; v_dep UUID;
BEGIN
  IF NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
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
END; $$;

-- Continua SECURITY INVOKER (as gravações passam pelas políticas da equipe).
CREATE OR REPLACE FUNCTION public.vincular_pedido_app(_pedido uuid, _venda uuid, _endereco jsonb)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE p public.pedidos_app%ROWTYPE; v public.vendas%ROWTYPE; e uuid; item jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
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

-- "Voltar" no cupom: reverte estoque, caixa e fiado; um cliente não pode reabrir a própria compra.
CREATE OR REPLACE FUNCTION public.venda_reabrir_direto(_venda uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE v public.vendas%rowtype; s public.caixa_sessoes%rowtype; r record;
 user_id uuid; deposito uuid; oldjson jsonb; newjson jsonb;
BEGIN
 user_id := auth.uid();
 IF user_id IS NULL THEN RAISE EXCEPTION 'Faça login para voltar para a venda.'; END IF;
 IF NOT public.sou_equipe() THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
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

-- Liga/desliga entregas: equipe da loja ativa (antes lia user_roles, que não autoriza mais nada).
CREATE OR REPLACE FUNCTION public.definir_entregas_habilitadas(_deposito_id uuid, _habilitadas boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.pertence_deposito(auth.uid(), _deposito_id) OR NOT public.sou_equipe() THEN
  RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 IF _habilitadas IS NULL THEN RAISE EXCEPTION 'Informe a disponibilidade das entregas.'; END IF;
 UPDATE public.empresa_config SET entregas_habilitadas = _habilitadas WHERE deposito_id = _deposito_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Configure a empresa deste depósito antes de alterar as entregas.'; END IF;
END;
$$;

-- 6) Entregador e GPS: nível de entregador na loja DA ENTREGA, em qualquer loja dele,
--    independente da loja ativa (decisão 0032). Substitui "cargo chamado Entregador e não cliente".
CREATE OR REPLACE FUNCTION public.entregador_da_entrega(_entrega uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
   SELECT 1 FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id
    WHERE e.id=_entrega AND f.deposito_id=e.deposito_id AND f.user_id=auth.uid() AND f.ativo
      AND public.nivel_usuario(auth.uid(), e.deposito_id) = 'entregador');
$$;

CREATE OR REPLACE FUNCTION public.entregador_alterar_status(_entrega uuid, _status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE e public.entregas%ROWTYPE;
BEGIN
 SELECT * INTO e FROM public.entregas WHERE id=_entrega FOR UPDATE;
 IF NOT public.entregador_da_entrega(_entrega) THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 IF _status='em_rota' AND e.status IN ('pendente','recebido','preparando') THEN
 UPDATE public.entregas SET status='em_rota',saiu_em=now() WHERE id=_entrega;
 ELSIF _status='entregue' AND e.status='em_rota' THEN
 UPDATE public.entregas SET status='entregue',entregue_em=now() WHERE id=_entrega;
 ELSE RAISE EXCEPTION 'Esta entrega não permite essa alteração de status.';
 END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.entregador_atualizar_gps(_entrega uuid, _lat double precision, _lng double precision, _precisao double precision)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
 IF NOT public.entregador_da_entrega(_entrega) THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 IF _lat IS NULL OR _lng IS NULL OR _precisao IS NULL OR NOT (_lat BETWEEN -90 AND 90) OR NOT (_lng BETWEEN -180 AND 180) OR NOT (_precisao BETWEEN 0 AND 100000) THEN RAISE EXCEPTION 'Localização inválida.'; END IF;
 UPDATE public.entrega_rastreios r SET latitude=_lat,longitude=_lng,precisao=_precisao,atualizado_em=now() WHERE entrega_id=_entrega AND ativo AND expira_em>now() AND EXISTS(SELECT 1 FROM public.entregas e WHERE e.id=_entrega AND e.status='em_rota');
 IF NOT FOUND THEN RAISE EXCEPTION 'Rastreamento encerrado.'; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.entregador_responder_entrega(_entrega uuid, _aceita boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE e public.entregas%ROWTYPE; _nome text;
BEGIN
  SELECT * INTO e FROM public.entregas WHERE id = _entrega FOR UPDATE;
  -- Vale em qualquer depósito onde a pessoa é entregador ativo (não depende do depósito selecionado).
  IF NOT FOUND OR auth.uid() IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.funcionarios f
        WHERE f.id = e.entregador_id AND f.deposito_id = e.deposito_id AND f.user_id = auth.uid() AND f.ativo)
     OR public.nivel_usuario(auth.uid(), e.deposito_id) IS DISTINCT FROM 'entregador' THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  IF e.aceite IS DISTINCT FROM 'pendente' THEN
    RAISE EXCEPTION 'Esta entrega já foi respondida.';
  END IF;
  SELECT nome INTO _nome FROM public.funcionarios WHERE id = e.entregador_id;
  PERFORM set_config('app.aceite_rpc', '1', true);
  UPDATE public.entregas SET
    aceite = CASE WHEN _aceita THEN 'aceito' ELSE 'recusado' END,
    aceite_entregador_nome = _nome,
    aceite_respondido_em = now(),
    aceite_visto = false,
    entregador_id = CASE WHEN _aceita THEN entregador_id ELSE NULL END
  WHERE id = _entrega;
  PERFORM set_config('app.aceite_rpc', '0', true);
END $$;

CREATE OR REPLACE FUNCTION public.entregador_minhas_entregas(_historico boolean)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
 SELECT coalesce(jsonb_agg(x ORDER BY CASE WHEN _historico THEN -extract(epoch FROM coalesce(x.entregue_em, x.created_at)) ELSE extract(epoch FROM x.created_at) END), '[]'::jsonb)
 FROM (
  SELECT e.id,e.status,e.destinatario,e.telefone,e.logradouro,e.numero,e.complemento,e.bairro,e.cidade,e.uf,e.referencia,e.entregue_em,e.created_at,e.aceite,
         e.deposito_id, d.nome AS deposito_nome, jsonb_build_object('numero', v.numero) AS venda
  FROM public.entregas e
  JOIN public.funcionarios f ON f.id=e.entregador_id AND f.deposito_id=e.deposito_id
  LEFT JOIN public.depositos d ON d.id=e.deposito_id
  LEFT JOIN public.vendas v ON v.id=e.venda_id
  WHERE auth.uid() IS NOT NULL AND f.user_id=auth.uid() AND f.ativo
    AND public.nivel_usuario(auth.uid(), e.deposito_id) = 'entregador'
    AND (CASE WHEN _historico THEN e.status::text = 'entregue' ELSE e.status::text IN ('pendente','recebido','preparando','em_rota') END)
 ) x;
$$;

CREATE OR REPLACE FUNCTION public.traccar_configurar(_acao text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE uid uuid:=auth.uid(); segredo text; dep uuid;
BEGIN
 SELECT f.deposito_id INTO dep FROM public.funcionarios f
  WHERE f.user_id=uid AND f.ativo AND public.nivel_usuario(uid, f.deposito_id) = 'entregador' LIMIT 1;
 IF uid IS NULL OR dep IS NULL THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 INSERT INTO public.entregador_traccar(user_id) VALUES(uid) ON CONFLICT DO NOTHING;
 IF _acao='gerar' THEN
 segredo:=encode(extensions.gen_random_bytes(32),'hex');
 UPDATE public.entregador_traccar SET token_hash=encode(extensions.digest(segredo,'sha256'),'hex'),notification_token=NULL,enabled=true,guide_seen=true,last_contact_at=NULL,command_status='aguardando_celular',updated_at=now() WHERE user_id=uid;
 ELSIF _acao='desativar' THEN
 UPDATE public.entregador_traccar SET enabled=false,token_hash=NULL,notification_token=NULL,command_status='desativado',updated_at=now() WHERE user_id=uid;
 ELSIF _acao='guia' THEN
 UPDATE public.entregador_traccar SET guide_seen=true,updated_at=now() WHERE user_id=uid;
 ELSE RAISE EXCEPTION 'Opção inválida.'; END IF;
 -- Active employee identity already verified above; legacy couriers may lack usuario_depositos links.
 INSERT INTO public.auditoria(deposito_id,user_id,user_nome,acao,entidade,registro_id,descricao) SELECT dep,uid,p.nome,'update','entregador_traccar',uid,'Configuração do rastreador: '||_acao FROM public.profiles p WHERE p.id=uid;
 RETURN jsonb_build_object('identificador',segredo);
END; $$;

CREATE OR REPLACE FUNCTION public.traccar_receber(_hash text, _lat double precision DEFAULT NULL::double precision, _lng double precision DEFAULT NULL::double precision, _precisao double precision DEFAULT NULL::double precision, _coleta timestamp with time zone DEFAULT NULL::timestamp with time zone, _notification text DEFAULT NULL::text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE uid uuid;
BEGIN
 SELECT user_id INTO uid FROM public.entregador_traccar WHERE token_hash=_hash AND enabled FOR UPDATE;
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM public.funcionarios f WHERE f.user_id=uid AND f.ativo AND public.nivel_usuario(uid, f.deposito_id) = 'entregador') THEN RETURN false; END IF;
 IF _notification IS NOT NULL THEN
 IF length(_notification) NOT BETWEEN 10 AND 4096 THEN RETURN false; END IF;
 UPDATE public.entregador_traccar SET notification_token=_notification,updated_at=now() WHERE user_id=uid;
 RETURN true;
 END IF;
 IF _lat IS NULL OR _lng IS NULL OR _coleta IS NULL OR NOT (_lat BETWEEN -90 AND 90) OR NOT (_lng BETWEEN -180 AND 180) OR _precisao IS NULL OR NOT (_precisao BETWEEN 0 AND 100000) OR _coleta>now()+interval '30 seconds' OR _coleta<now()-interval '2 minutes' THEN RETURN false; END IF;
 -- Serialize with delivery completion/reassignment before writing GPS.
 PERFORM e.id FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id WHERE f.user_id=uid AND f.ativo AND public.nivel_usuario(uid, e.deposito_id) = 'entregador' AND f.deposito_id=e.deposito_id AND e.status='em_rota' FOR UPDATE OF e;
 UPDATE public.entrega_rastreios r SET latitude=_lat,longitude=_lng,precisao=_precisao,atualizado_em=LEAST(_coleta,now()) FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id WHERE r.entrega_id=e.id AND r.deposito_id=e.deposito_id AND f.deposito_id=e.deposito_id AND f.user_id=uid AND f.ativo AND public.nivel_usuario(uid, e.deposito_id) = 'entregador' AND e.status='em_rota' AND e.saiu_em IS NOT NULL AND _coleta>=e.saiu_em AND r.ativo AND r.expira_em>now() AND (r.atualizado_em IS NULL OR _coleta>r.atualizado_em);
 IF FOUND THEN UPDATE public.entregador_traccar SET last_contact_at=now() WHERE user_id=uid; END IF;
 -- Acknowledge inactive/old points without storing them or exposing delivery data.
 RETURN true;
END; $$;

-- 7) O cliente altera o próprio cadastro só com nível cliente na loja ativa
--    (has_role(..., 'cliente') também valia para quem não tem nível nenhum).
--    Os cadastros sincronizados saem só da identidade da CONTA: o vínculo salvo, o CPF do
--    perfil (ou o do e-mail de login <cpf>@) e o celular de login (tel<dígitos>@). Nunca do
--    telefone/whatsapp do cadastro, que o próprio cliente edita por esta função: senão bastava
--    trocar o whatsapp para o celular de outra pessoa e chamar de novo para puxar os cadastros
--    dela sem CPF e sem vínculo em outras lojas. Compara só os dígitos (R23).
CREATE OR REPLACE FUNCTION public.atualizar_meu_cadastro(_dados jsonb)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE c public.clientes%ROWTYPE; p public.profiles%ROWTYPE; celular text; cpf_conta text; novo public.clientes%ROWTYPE; dep uuid; ids uuid[]; campos text[] := ARRAY['nome','telefone','whatsapp','email','cep','logradouro','numero','complemento','bairro','cidade','uf','ponto_referencia']; houve_alteracao boolean; destino record; telefones_conta text[];
BEGIN
 IF auth.uid() IS NULL OR public.meu_nivel() IS DISTINCT FROM 'cliente' THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 SELECT * INTO p FROM public.profiles WHERE id=auth.uid();
 dep := public.deposito_ativo(auth.uid());
 celular := substring(p.email from '^tel([0-9]{10,11})@gestao\.local$');
 cpf_conta := coalesce(NULLIF(regexp_replace(coalesce(p.cpf,''),'\D','','g'),''), substring(p.email from '^([0-9]{11})@gestao\.local$'));
 SELECT * INTO c FROM public.clientes WHERE deposito_id=dep AND (portal_usuario_id=auth.uid() OR (portal_usuario_id IS NULL AND ((cpf_conta IS NOT NULL AND regexp_replace(coalesce(cpf,''),'\D','','g')=cpf_conta) OR (cpf_conta IS NULL AND celular IS NOT NULL AND (regexp_replace(coalesce(telefone,''),'\D','','g')=celular OR regexp_replace(coalesce(whatsapp,''),'\D','','g')=celular))))) ORDER BY (portal_usuario_id=auth.uid()) DESC NULLS LAST LIMIT 1 FOR UPDATE;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Cadastro não encontrado neste depósito.'; END IF;
 IF _dados IS NULL OR jsonb_typeof(_dados)<>'object' THEN RAISE EXCEPTION 'Confira os dados informados.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(_dados) k WHERE NOT k=ANY(campos)) THEN RAISE EXCEPTION 'Campo não permitido.'; END IF;
 IF length(trim(coalesce(_dados->>'nome',''))) < 2 THEN RAISE EXCEPTION 'Informe o nome.'; END IF;
 IF coalesce(_dados->>'telefone','') !~ '^[0-9]{10,11}$' THEN RAISE EXCEPTION 'Informe um telefone com DDD.'; END IF;
 novo := jsonb_populate_record(c,_dados);
 -- Identidade só da CONTA (CPF do perfil/login e celular de login), nunca dos telefones do
 -- cadastro, que este mesmo cliente edita aqui.
 -- D1: CPF sozinho não prova a identidade. O cadastro de outra loja com o CPF da conta só entra
 -- se não tem celular nenhum ou se o telefone/whatsapp dele (só dígitos) é um celular da
 -- conta: o do login e os de auth.users.raw_app_meta_data->'telefones' (I1: app_metadata só o
 -- servidor grava). Nunca os telefones dos cadastros, que o cliente edita aqui e a equipe edita
 -- na loja: um celular posto ali não amplia o que a conta reivindica. Com outro celular, pode
 -- ser de um estranho que usou o CPF: fica fora.
 -- D3: cadastro inativo sem vínculo (cliente desativado em vez de apagado) também fica fora.
 SELECT coalesce(array_agg(DISTINCT d), '{}') INTO telefones_conta FROM (
   SELECT celular AS d
   UNION ALL SELECT regexp_replace(coalesce(t.v,''),'\D','','g') FROM auth.users u,
     LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(u.raw_app_meta_data->'telefones')='array' THEN u.raw_app_meta_data->'telefones' ELSE '[]'::jsonb END) t(v)
     WHERE u.id=auth.uid()
 ) s WHERE length(d) >= 10;
 SELECT array_agg(id ORDER BY id) INTO ids FROM public.clientes alvo WHERE
 alvo.id=c.id OR alvo.portal_usuario_id=auth.uid() OR
 (alvo.portal_usuario_id IS NULL AND alvo.ativo IS NOT FALSE AND
  ((cpf_conta IS NOT NULL AND regexp_replace(coalesce(alvo.cpf,''),'\D','','g')=cpf_conta
    AND ((NULLIF(regexp_replace(coalesce(alvo.telefone,''),'\D','','g'),'') IS NULL AND NULLIF(regexp_replace(coalesce(alvo.whatsapp,''),'\D','','g'),'') IS NULL)
         OR regexp_replace(coalesce(alvo.telefone,''),'\D','','g')=ANY(telefones_conta)
         OR regexp_replace(coalesce(alvo.whatsapp,''),'\D','','g')=ANY(telefones_conta))) OR
   (cpf_conta IS NULL AND celular IS NOT NULL AND NULLIF(regexp_replace(coalesce(alvo.cpf,''),'\D','','g'),'') IS NULL
    AND (regexp_replace(coalesce(alvo.telefone,''),'\D','','g')=celular OR regexp_replace(coalesce(alvo.whatsapp,''),'\D','','g')=celular))));
 PERFORM id FROM public.clientes WHERE id=ANY(ids) ORDER BY id FOR UPDATE;
 SELECT EXISTS(SELECT 1 FROM public.clientes alvo WHERE alvo.id=ANY(ids) AND EXISTS(SELECT 1 FROM unnest(campos) campo WHERE to_jsonb(alvo)->campo IS DISTINCT FROM to_jsonb(novo)->campo)) INTO houve_alteracao;
 IF NOT houve_alteracao THEN RETURN false; END IF;
 -- Só os campos pessoais são sincronizados. Fiado, permissões e histórico ficam locais.
 UPDATE public.clientes SET nome=novo.nome,telefone=novo.telefone,whatsapp=novo.whatsapp,email=novo.email,cep=novo.cep,logradouro=novo.logradouro,numero=novo.numero,complemento=novo.complemento,bairro=novo.bairro,cidade=novo.cidade,uf=novo.uf,ponto_referencia=novo.ponto_referencia,portal_usuario_id=auth.uid() WHERE id=ANY(ids);
 FOR destino IN SELECT DISTINCT deposito_id FROM public.clientes WHERE id=ANY(ids) LOOP
  INSERT INTO public.notificacoes(tipo,titulo,mensagem,deposito_id) VALUES ('cliente_dados_atualizados','Cliente alterou o cadastro',novo.nome || ' alterou seus dados cadastrais pelo app. Os dados foram atualizados em todos os depósitos onde está cadastrado.',destino.deposito_id);
 END LOOP;
 RETURN true;
END; $$;

-- 7b) I1: celulares das contas que já existem, uma vez, em app_metadata.telefones (o servidor
--     grava os das contas novas). Só as contas ainda sem a chave: os telefones e whatsapps dos
--     cadastros de cliente e de funcionário ligados a cada conta no momento da aplicação, só
--     dígitos com DDD, ou a lista vazia (toda conta sai com a chave, então rodar de novo não
--     muda nada). Depois disso, editar um cadastro não muda mais os celulares da conta.
UPDATE auth.users u
   SET raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('telefones', coalesce((
     SELECT jsonb_agg(DISTINCT s.d ORDER BY s.d) FROM (
       SELECT regexp_replace(coalesce(x.v,''),'\D','','g') AS d
         FROM public.clientes c, LATERAL (VALUES (c.telefone),(c.whatsapp)) x(v) WHERE c.portal_usuario_id = u.id
       UNION ALL
       SELECT regexp_replace(coalesce(x.v,''),'\D','','g')
         FROM public.funcionarios f, LATERAL (VALUES (f.telefone),(f.whatsapp)) x(v) WHERE f.user_id = u.id
     ) s WHERE length(s.d) >= 10), '[]'::jsonb))
 WHERE NOT (coalesce(u.raw_app_meta_data, '{}'::jsonb) ? 'telefones');

-- 8) Aviso de catálogo (0051): baixa de estoque de cada venda não avisa as telas públicas.
--    Em produtos, uma alteração só de estoque_atual/updated_at não avisa, a não ser que o
--    estoque cruze o zero (pausar_sem_estoque esconde produto sem estoque).
CREATE OR REPLACE FUNCTION public.tg_catalogo_aviso()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_dep uuid;
  v_chave text;
  v_old jsonb;
  v_new jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'produtos' THEN
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    IF (v_new - 'estoque_atual' - 'updated_at') = (v_old - 'estoque_atual' - 'updated_at')
       AND (COALESCE((v_old->>'estoque_atual')::numeric, 0) > 0) = (COALESCE((v_new->>'estoque_atual')::numeric, 0) > 0) THEN
      RETURN NULL;
    END IF;
  END IF;
  FOREACH v_dep IN ARRAY ARRAY[
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN NEW.deposito_id END,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN OLD.deposito_id END]
  LOOP
    CONTINUE WHEN v_dep IS NULL;
    v_chave := 'catalogo_aviso.d' || replace(v_dep::text, '-', '');
    CONTINUE WHEN current_setting(v_chave, true) = '1';
    BEGIN
      PERFORM realtime.send('{}'::jsonb, 'mudou', 'catalogo:' || v_dep::text, false);
      PERFORM set_config(v_chave, '1', true);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
  RETURN NULL;
END;
$$;

-- 8b) I3 (revisão final): "este telefone já existe na loja?" é uma busca por celular. Quem
--     está logado só pergunta como equipe e só pela loja ativa (tela Clientes); o servidor
--     (service_role, cadastro público com limite de tentativas) e o SQL editor (sem claim)
--     perguntam por qualquer loja. Dentro de um gatilho (telefone único, inclusive no
--     atualizar_meu_cadastro do cliente) a pergunta é sobre a própria linha gravada: passa.
CREATE OR REPLACE FUNCTION public.cliente_telefone_cadastrado(_deposito uuid, _telefone text, _ignorar uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND coalesce(auth.role(), '') <> 'service_role' AND pg_trigger_depth() = 0
     AND NOT (public.sou_equipe() AND _deposito IS NOT DISTINCT FROM public.deposito_ativo(auth.uid())) THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  RETURN length(regexp_replace(coalesce(_telefone, ''), '[^0-9]', '', 'g')) >= 10
     AND EXISTS (SELECT 1 FROM public.clientes c
                  WHERE c.deposito_id = _deposito AND c.id IS DISTINCT FROM _ignorar
                    AND regexp_replace(coalesce(c.telefone, ''), '[^0-9]', '', 'g') = regexp_replace(_telefone, '[^0-9]', '', 'g'));
END;
$$;

-- 9) Execução das funções.
--    a) Tira tudo de PUBLIC, anon e authenticated em TODAS as funções do app em public
--       (fora as de extensões); service_role continua executando todas.
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS assinatura
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
       AND NOT EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.assinatura);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.assinatura);
  END LOOP;
END $$;

--    b) anon: só o que as telas públicas usam sem login, mais o helper da política anon do
--       realtime (rastreio). Ficam também com authenticated.
GRANT EXECUTE ON FUNCTION public.cardapio_publico(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rastreio_publico(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.entregas_disponiveis(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.empresa_config_publica(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rastreio_topico_ativo(text) TO anon, authenticated;  -- política "Link ativo recebe aviso sem dados" (realtime.messages)

--    c) authenticated: helpers das políticas (public, storage), do default deposito_id e da
--       função invoker vincular_pedido_app; e o que o navegador chama com a sessão do usuário
--       (.rpc no cliente do navegador ou no context.supabase das server functions).
GRANT EXECUTE ON FUNCTION public.nivel_usuario(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.nivel_na_loja_ativa(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.meu_nivel() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sou_master() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sou_equipe() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sou_gerente() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin_or_manager(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_caixa(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.deposito_ativo(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.deposito_atual_usuario() TO authenticated;
GRANT EXECUTE ON FUNCTION public.entregador_da_entrega(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.exigir_deposito_ativo(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ligado_a_minha_loja(uuid) TO authenticated;  -- política de SELECT de profiles (0051)

GRANT EXECUTE ON FUNCTION public.abrir_caixa(numeric, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.atualizar_meu_cadastro(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_responsaveis(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancelar_venda(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cardapio_salvar(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cliente_historico() TO authenticated;
GRANT EXECUTE ON FUNCTION public.cliente_telefone_cadastrado(uuid, text, uuid) TO authenticated;  -- só equipe e loja ativa (8b)
GRANT EXECUTE ON FUNCTION public.definir_entregas_habilitadas(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.empresa_config_email(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.entregador_alterar_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.entregador_atualizar_gps(uuid, double precision, double precision, double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.entregador_minhas_entregas(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.entregador_responder_entrega(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.equipe_resumo() TO authenticated;
GRANT EXECUTE ON FUNCTION public.fechar_caixa(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalizar_venda(uuid, text, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gerar_codigo_produto(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.produtos_importar(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_pagamento_fiado(uuid, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.traccar_configurar(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.venda_reabrir_direto(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vincular_pedido_app(uuid, uuid, jsonb) TO authenticated;

--    d) Só service_role (chamadas pelo servidor com supabaseAdmin, cron ou gatilhos):
--       registrar_auditoria, caixa_corrigir_autorizado, caixa_registro_versao, traccar_receber,
--       entrega_aviso_consumir, entrega_avisos_tick, criar_deposito, deposito_padrao_do_usuario,
--       pertence_deposito e todas as funções de gatilho. O job do pg_cron dos avisos roda como
--       o dono (postgres), que não depende destes grants.

-- 10) R23: cadastros (clientes ou funcionarios) das lojas pedidas cujo CPF ou telefone/whatsapp,
--     comparado só pelos dígitos, é um dos informados. Valores antigos formatados
--     ("123.456.789-00", "(21) 9…") também são achados. Usada pelo servidor (supabaseAdmin) no
--     reset de senha e na regra do cargo admin; só service_role executa. SECURITY INVOKER: o
--     service_role já lê as duas tabelas. _depositos nulo = todas as lojas (R21: a regra do
--     cargo admin conta cadastro admin em qualquer loja; o resultado só vira um sim/não).
CREATE OR REPLACE FUNCTION public.cadastros_por_identificador(_tabela text, _depositos uuid[], _cpfs text[], _celulares text[])
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT f.id FROM public.funcionarios f
   WHERE _tabela = 'funcionarios' AND (_depositos IS NULL OR f.deposito_id = ANY(_depositos))
     AND (NULLIF(regexp_replace(coalesce(f.cpf, ''), '\D', '', 'g'), '') = ANY(coalesce(_cpfs, '{}'))
       OR NULLIF(regexp_replace(coalesce(f.telefone, ''), '\D', '', 'g'), '') = ANY(coalesce(_celulares, '{}'))
       OR NULLIF(regexp_replace(coalesce(f.whatsapp, ''), '\D', '', 'g'), '') = ANY(coalesce(_celulares, '{}')))
  UNION ALL
  SELECT c.id FROM public.clientes c
   WHERE _tabela = 'clientes' AND (_depositos IS NULL OR c.deposito_id = ANY(_depositos))
     AND (NULLIF(regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g'), '') = ANY(coalesce(_cpfs, '{}'))
       OR NULLIF(regexp_replace(coalesce(c.telefone, ''), '\D', '', 'g'), '') = ANY(coalesce(_celulares, '{}'))
       OR NULLIF(regexp_replace(coalesce(c.whatsapp, ''), '\D', '', 'g'), '') = ANY(coalesce(_celulares, '{}')))
$$;
REVOKE ALL ON FUNCTION public.cadastros_por_identificador(text, uuid[], text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cadastros_por_identificador(text, uuid[], text[], text[]) TO service_role;
