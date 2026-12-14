-- Bloco 1: script de VOLTA. Desfaz as migrações 0049 a 0056 no banco.
--
-- Quando usar: só se o Bloco 1 já foi aplicado e deu problema (passo "Se der problema" do
-- runbook 2026-12-14-bloco1-aplicar-lovable.md). Se o código novo já está na main,
-- reverta o merge na main ANTES de rodar este script: o código novo chama funções que
-- este script apaga (meu_nivel, sou_master, equipe_resumo...).
--
-- Como foi gerado: o estado de antes (políticas, grants, funções, gatilhos, colunas,
-- índices, restrições, visões e tipos) foi exportado do banco local recriado só até a
-- 0048 e comparado com o banco local completo (até a 0056); cada diferença virou um
-- comando abaixo. Nenhuma linha é escrita à mão, exceto a guarda do passo 0 (a mesma da 0056).
--
-- O que faz, em ordem:
--   0. devolve a execução padrão das funções novas do postgres (a 0056 a tirou de PUBLIC,
--      anon e authenticated);
--   1. tira as políticas e os gatilhos criados ou alterados pelo bloco (inclusive as de
--      imagens no storage, da 0055);
--   2. tira a visão acessos_pendentes, a restrição e os índices novos;
--   3. devolve a definição antiga das funções redefinidas (has_role, is_admin_or_manager,
--      is_caixa, is_super_admin, handle_new_user, atualizar_meu_cadastro, funções do
--      caixa, do fiado, do entregador, do GPS e do Traccar, registrar_auditoria...);
--   4. apaga as funções novas (nivel_usuario, meu_nivel, sou_*, equipe_resumo,
--      cliente_historico, empresa_config_publica, consumir_limite, gatilhos novos...);
--   5. apaga as tabelas super_admins e limites_consulta, a coluna cargos.nivel e o tipo
--      nivel_acesso, e devolve o NOT NULL de profiles.deposito_id (se não houver perfil vazio);
--   6. recria as políticas de antes (inclusive as do storage) e devolve os grants de tabela,
--      coluna e função de antes;
--   7. tira do histórico do drizzle as linhas da 0049 a 0056, se existirem.
--
-- Dados: só se perdem o que o código novo grava (Master em super_admins, que volta a ser
-- reconhecido pelo CPF; contagens de limites_consulta; o nível escolhido em cada cargo).
-- Vendas, clientes, caixa, entregas, fiado e o resto dos dados do negócio ficam intactos.
-- O vínculo funcionarios.user_id preenchido pela 0049 também fica (é correto e inofensivo).
--
-- Roda numa transação: se qualquer comando falhar, nada muda. Pode rodar de novo.
BEGIN;
SET LOCAL search_path = public;

-- 0. Mesma guarda da 0056: só o postgres (ou quem é membro dele) muda os privilégios padrão dele.
DO $voltar$
BEGIN
  IF NOT pg_has_role(current_user, 'postgres', 'MEMBER') THEN
    RAISE WARNING 'Privilégios padrão do postgres não devolvidos: rode este script como postgres.';
  ELSE
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO authenticated;
  END IF;
END $voltar$;
DROP POLICY IF EXISTS "Gerente lê a auditoria da loja ativa" ON public.auditoria;
DROP POLICY IF EXISTS "Gerente lê a auditoria da loja ativa" ON public.caixa_auditoria;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.caixa_movimentos;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.caixa_sessoes;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.cargos;
DROP POLICY IF EXISTS "Gerente gerencia a loja ativa" ON public.cargos;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.categorias;
DROP POLICY IF EXISTS "Cliente grava os próprios endereços" ON public.cliente_enderecos;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.cliente_enderecos;
DROP POLICY IF EXISTS "Cliente lê as próprias linhas" ON public.cliente_lancamentos;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.cliente_lancamentos;
DROP POLICY IF EXISTS "Cliente lê o próprio cadastro" ON public.clientes;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.clientes;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.cortesia_itens;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.cortesias;
DROP POLICY IF EXISTS "Lê as próprias lojas" ON public.depositos;
DROP POLICY IF EXISTS "Master gerencia lojas" ON public.depositos;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.empresa_config;
DROP POLICY IF EXISTS "Gerente gerencia a loja ativa" ON public.empresa_config;
DROP POLICY IF EXISTS "Cliente lê as próprias linhas" ON public.entregas;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.entregas;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.estoque_movimentos;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.fornecedores;
DROP POLICY IF EXISTS "Gerente gerencia a loja ativa" ON public.funcionarios;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.nfce_notas;
DROP POLICY IF EXISTS "Equipe altera na loja ativa" ON public.notificacoes;
DROP POLICY IF EXISTS "Equipe apaga na loja ativa" ON public.notificacoes;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.notificacoes;
DROP POLICY IF EXISTS "Gerente gerencia a loja ativa" ON public.pagamentos;
DROP POLICY IF EXISTS "Gerente gerencia a loja ativa" ON public.pagamentos_recorrentes;
DROP POLICY IF EXISTS "Cliente lê as próprias linhas" ON public.pedidos_app;
DROP POLICY IF EXISTS "Equipe altera na loja ativa" ON public.pedidos_app;
DROP POLICY IF EXISTS "Equipe apaga na loja ativa" ON public.pedidos_app;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.pedidos_app;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.produto_tags;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.produtos;
DROP POLICY IF EXISTS "Atualiza próprio profile" ON public.profiles;
DROP POLICY IF EXISTS "Ver próprio profile" ON public.profiles;
DROP POLICY IF EXISTS "own push delete" ON public.push_subscriptions;
DROP POLICY IF EXISTS "own push insert" ON public.push_subscriptions;
DROP POLICY IF EXISTS "own push select" ON public.push_subscriptions;
DROP POLICY IF EXISTS "own push update" ON public.push_subscriptions;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.subcategorias;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.tags;
DROP POLICY IF EXISTS "Lê os próprios vínculos" ON public.usuario_depositos;
DROP POLICY IF EXISTS "Cliente lê as próprias linhas" ON public.venda_itens;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.venda_itens;
DROP POLICY IF EXISTS "Cliente lê as próprias linhas" ON public.vendas;
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.vendas;
DROP POLICY IF EXISTS "Equipe atualiza imagens da loja ativa" ON storage.objects;
DROP POLICY IF EXISTS "Equipe envia imagens da loja ativa" ON storage.objects;
DROP POLICY IF EXISTS "Equipe remove imagens da loja ativa" ON storage.objects;
DROP POLICY IF EXISTS "Gerente gerencia anexos de contas a pagar" ON storage.objects;
DROP TRIGGER IF EXISTS tg_catalogo_aviso ON public.caixa_sessoes;
DROP TRIGGER IF EXISTS cargos_proteger_admin ON public.cargos;
DROP TRIGGER IF EXISTS tg_catalogo_aviso ON public.categorias;
DROP TRIGGER IF EXISTS clientes_proteger_identidade ON public.clientes;
DROP TRIGGER IF EXISTS empresa_config_proteger_bloqueio ON public.empresa_config;
DROP TRIGGER IF EXISTS tg_catalogo_aviso ON public.empresa_config;
DROP TRIGGER IF EXISTS funcionarios_proteger_admin ON public.funcionarios;
DROP TRIGGER IF EXISTS funcionarios_proteger_identidade ON public.funcionarios;
DROP TRIGGER IF EXISTS tg_catalogo_aviso ON public.produto_tags;
DROP TRIGGER IF EXISTS tg_catalogo_aviso ON public.produtos;
DROP TRIGGER IF EXISTS profiles_proteger_campos ON public.profiles;
DROP TRIGGER IF EXISTS tg_catalogo_aviso ON public.subcategorias;
DROP TRIGGER IF EXISTS tg_catalogo_aviso ON public.tags;
DROP VIEW IF EXISTS public.acessos_pendentes;
ALTER TABLE public.cargos DROP CONSTRAINT IF EXISTS cargos_nivel_nao_cliente;
DROP INDEX IF EXISTS public.clientes_portal_usuario_deposito_idx;
DROP INDEX IF EXISTS public.funcionarios_user_deposito_idx;
CREATE OR REPLACE FUNCTION public.abrir_caixa(_valor_abertura numeric, _observacoes text DEFAULT NULL::text, _deposito_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_id UUID; v_aberta UUID; v_dep UUID;
BEGIN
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
END; $function$
;
CREATE OR REPLACE FUNCTION public.atualizar_meu_cadastro(_dados jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.clientes%ROWTYPE; p public.profiles%ROWTYPE; celular text; novo public.clientes%ROWTYPE; dep uuid; ids uuid[]; telefones text[]; campos text[] := ARRAY['nome','telefone','whatsapp','email','cep','logradouro','numero','complemento','bairro','cidade','uf','ponto_referencia']; houve_alteracao boolean; destino record;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'cliente') THEN RAISE EXCEPTION 'Acesso não autorizado.'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=auth.uid();
 dep := public.deposito_ativo(auth.uid());
 celular := substring(p.email from '^tel([0-9]{10,11})@gestao\.local$');
 SELECT * INTO c FROM public.clientes WHERE deposito_id=dep AND (portal_usuario_id=auth.uid() OR (portal_usuario_id IS NULL AND ((p.cpf IS NOT NULL AND cpf=p.cpf) OR (p.cpf IS NULL AND celular IS NOT NULL AND (telefone=celular OR whatsapp=celular))))) ORDER BY (portal_usuario_id=auth.uid()) DESC NULLS LAST LIMIT 1 FOR UPDATE;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Cadastro não encontrado neste depósito.'; END IF;
 IF _dados IS NULL OR jsonb_typeof(_dados)<>'object' THEN RAISE EXCEPTION 'Confira os dados informados.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(_dados) k WHERE NOT k=ANY(campos)) THEN RAISE EXCEPTION 'Campo não permitido.'; END IF;
 IF length(trim(coalesce(_dados->>'nome',''))) < 2 THEN RAISE EXCEPTION 'Informe o nome.'; END IF;
 IF coalesce(_dados->>'telefone','') !~ '^[0-9]{10,11}$' THEN RAISE EXCEPTION 'Informe um telefone com DDD.'; END IF;
 novo := jsonb_populate_record(c,_dados);
 -- Resolve a identidade pelos dados ANTERIORES, nunca pelo telefone recém-informado.
 telefones := array_remove(ARRAY[celular,c.telefone,c.whatsapp],NULL);
 SELECT array_agg(id ORDER BY id) INTO ids FROM public.clientes alvo WHERE
 alvo.id=c.id OR alvo.portal_usuario_id=auth.uid() OR
 (alvo.portal_usuario_id IS NULL AND
  ((coalesce(p.cpf,c.cpf) IS NOT NULL AND alvo.cpf=coalesce(p.cpf,c.cpf)) OR
   (coalesce(p.cpf,c.cpf) IS NULL AND alvo.cpf IS NULL AND (alvo.telefone=ANY(telefones) OR alvo.whatsapp=ANY(telefones)))));
 PERFORM id FROM public.clientes WHERE id=ANY(ids) ORDER BY id FOR UPDATE;
 SELECT EXISTS(SELECT 1 FROM public.clientes alvo WHERE alvo.id=ANY(ids) AND EXISTS(SELECT 1 FROM unnest(campos) campo WHERE to_jsonb(alvo)->campo IS DISTINCT FROM to_jsonb(novo)->campo)) INTO houve_alteracao;
 IF NOT houve_alteracao THEN RETURN false; END IF;
 -- Só os campos pessoais são sincronizados. Fiado, permissões e histórico ficam locais.
 UPDATE public.clientes SET nome=novo.nome,telefone=novo.telefone,whatsapp=novo.whatsapp,email=novo.email,cep=novo.cep,logradouro=novo.logradouro,numero=novo.numero,complemento=novo.complemento,bairro=novo.bairro,cidade=novo.cidade,uf=novo.uf,ponto_referencia=novo.ponto_referencia,portal_usuario_id=auth.uid() WHERE id=ANY(ids);
 FOR destino IN SELECT DISTINCT deposito_id FROM public.clientes WHERE id=ANY(ids) LOOP
  INSERT INTO public.notificacoes(tipo,titulo,mensagem,deposito_id) VALUES ('cliente_dados_atualizados','Cliente alterou o cadastro',novo.nome || ' alterou seus dados cadastrais pelo app. Os dados foram atualizados em todos os depósitos onde está cadastrado.',destino.deposito_id);
 END LOOP;
 RETURN true;
END; $function$
;
CREATE OR REPLACE FUNCTION public.cancelar_venda(_venda_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_item RECORD; v_status TEXT; v_dep UUID;
BEGIN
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
END; $function$
;
CREATE OR REPLACE FUNCTION public.cliente_telefone_cadastrado(_deposito uuid, _telefone text, _ignorar uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
SELECT length(regexp_replace(coalesce(_telefone,''),'[^0-9]','','g'))>=10 AND EXISTS(SELECT 1 FROM public.clientes c WHERE c.deposito_id=_deposito AND c.id IS DISTINCT FROM _ignorar AND regexp_replace(coalesce(c.telefone,''),'[^0-9]','','g')=regexp_replace(_telefone,'[^0-9]','','g'));
$function$
;
CREATE OR REPLACE FUNCTION public.definir_entregas_habilitadas(_deposito_id uuid, _habilitadas boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT public.pertence_deposito(auth.uid(), _deposito_id)
 OR NOT (public.is_super_admin(auth.uid()) OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text <> 'cliente')) THEN
  RAISE EXCEPTION 'Você não tem permissão para alterar as entregas deste depósito.';
 END IF;
 IF _habilitadas IS NULL THEN RAISE EXCEPTION 'Informe a disponibilidade das entregas.'; END IF;
 UPDATE public.empresa_config SET entregas_habilitadas = _habilitadas WHERE deposito_id = _deposito_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Configure a empresa deste depósito antes de alterar as entregas.'; END IF;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.entregador_alterar_status(_entrega uuid, _status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE e public.entregas%ROWTYPE;
BEGIN
 SELECT * INTO e FROM public.entregas WHERE id=_entrega FOR UPDATE;
 IF NOT public.entregador_da_entrega(_entrega) THEN RAISE EXCEPTION 'Você não é o entregador desta entrega.'; END IF;
 IF _status='em_rota' AND e.status IN ('pendente','recebido','preparando') THEN
 UPDATE public.entregas SET status='em_rota',saiu_em=now() WHERE id=_entrega;
 ELSIF _status='entregue' AND e.status='em_rota' THEN
 UPDATE public.entregas SET status='entregue',entregue_em=now() WHERE id=_entrega;
 ELSE RAISE EXCEPTION 'Esta entrega não permite essa alteração de status.';
 END IF;
END; $function$
;
CREATE OR REPLACE FUNCTION public.entregador_atualizar_gps(_entrega uuid, _lat double precision, _lng double precision, _precisao double precision)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF NOT public.entregador_da_entrega(_entrega) THEN RAISE EXCEPTION 'Você não é o entregador desta entrega.'; END IF;
 IF _lat IS NULL OR _lng IS NULL OR _precisao IS NULL OR NOT (_lat BETWEEN -90 AND 90) OR NOT (_lng BETWEEN -180 AND 180) OR NOT (_precisao BETWEEN 0 AND 100000) THEN RAISE EXCEPTION 'Localização inválida.'; END IF;
 UPDATE public.entrega_rastreios r SET latitude=_lat,longitude=_lng,precisao=_precisao,atualizado_em=now() WHERE entrega_id=_entrega AND ativo AND expira_em>now() AND EXISTS(SELECT 1 FROM public.entregas e WHERE e.id=_entrega AND e.status='em_rota');
 IF NOT FOUND THEN RAISE EXCEPTION 'Rastreamento encerrado.'; END IF;
END; $function$
;
CREATE OR REPLACE FUNCTION public.entregador_da_entrega(_entrega uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id JOIN public.cargos c ON c.id=f.cargo_id WHERE e.id=_entrega AND f.deposito_id=e.deposito_id AND f.user_id=auth.uid() AND f.ativo AND lower(c.nome)='entregador' AND NOT public.has_role(auth.uid(),'cliente'));
$function$
;
CREATE OR REPLACE FUNCTION public.entregador_minhas_entregas(_historico boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT coalesce(jsonb_agg(x ORDER BY CASE WHEN _historico THEN -extract(epoch FROM coalesce(x.entregue_em, x.created_at)) ELSE extract(epoch FROM x.created_at) END), '[]'::jsonb)
 FROM (
  SELECT e.id,e.status,e.destinatario,e.telefone,e.logradouro,e.numero,e.complemento,e.bairro,e.cidade,e.uf,e.referencia,e.entregue_em,e.created_at,e.aceite,
         e.deposito_id, d.nome AS deposito_nome, jsonb_build_object('numero', v.numero) AS venda
  FROM public.entregas e
  JOIN public.funcionarios f ON f.id=e.entregador_id AND f.deposito_id=e.deposito_id
  JOIN public.cargos c ON c.id=f.cargo_id
  LEFT JOIN public.depositos d ON d.id=e.deposito_id
  LEFT JOIN public.vendas v ON v.id=e.venda_id
  WHERE auth.uid() IS NOT NULL AND f.user_id=auth.uid() AND f.ativo AND lower(c.nome)='entregador'
    AND NOT public.has_role(auth.uid(),'cliente')
    AND (CASE WHEN _historico THEN e.status::text = 'entregue' ELSE e.status::text IN ('pendente','recebido','preparando','em_rota') END)
 ) x;
$function$
;
CREATE OR REPLACE FUNCTION public.entregador_responder_entrega(_entrega uuid, _aceita boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE e public.entregas%ROWTYPE; _nome text;
BEGIN
  SELECT * INTO e FROM public.entregas WHERE id = _entrega FOR UPDATE;
  -- Vale em qualquer depósito onde a pessoa é entregador ativo (não depende do depósito selecionado).
  IF NOT FOUND OR auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.funcionarios f JOIN public.cargos c ON c.id = f.cargo_id
    WHERE f.id = e.entregador_id AND f.deposito_id = e.deposito_id AND f.user_id = auth.uid()
      AND f.ativo AND lower(c.nome) = 'entregador'
  ) THEN
    RAISE EXCEPTION 'Você não é o entregador desta entrega.';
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
END $function$
;
CREATE OR REPLACE FUNCTION public.exigir_deposito_ativo(_deposito_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF _deposito_id IS NULL THEN RAISE EXCEPTION 'Registro não encontrado'; END IF;
  IF auth.uid() IS NOT NULL AND _deposito_id IS DISTINCT FROM public.deposito_ativo(auth.uid()) THEN
    RAISE EXCEPTION 'Este registro pertence a outro depósito';
  END IF;
END; $function$
;
CREATE OR REPLACE FUNCTION public.fechar_caixa(_sessao_id uuid, _valor_fechamento numeric, _observacoes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_esperado NUMERIC; v_numero INT; v_dep UUID;
  v_data DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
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
END; $function$
;
CREATE OR REPLACE FUNCTION public.finalizar_venda(_venda_id uuid, _forma_pagamento text, _desconto numeric DEFAULT 0, _taxa_entrega numeric DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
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
END; $function$
;
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count INT;
  v_cargo_id UUID;
  v_cpf TEXT;
  v_is_master BOOLEAN;
  v_role public.app_role;
  v_must_change BOOLEAN;
  v_dep_id UUID;
BEGIN
  v_cpf := regexp_replace(COALESCE(NEW.raw_user_meta_data->>'cpf',''), '\D', '', 'g');
  v_is_master := v_cpf = '12553244738';

  SELECT COUNT(*) INTO v_count FROM public.profiles;

  IF NEW.raw_user_meta_data ? 'role' THEN
    v_role := (NEW.raw_user_meta_data->>'role')::public.app_role;
  ELSIF v_count = 0 OR v_is_master THEN
    v_role := 'admin';
  ELSE
    v_role := 'staff';
  END IF;

  v_must_change := COALESCE((NEW.raw_user_meta_data->>'must_change_password')::BOOLEAN, true);
  IF v_count = 0 OR v_is_master THEN v_must_change := false; END IF;

  IF NEW.raw_user_meta_data ? 'deposito_id' THEN
    v_dep_id := (NEW.raw_user_meta_data->>'deposito_id')::uuid;
  ELSE
    SELECT id INTO v_dep_id FROM public.depositos WHERE slug = 'deposito-10';
  END IF;

  IF v_role = 'admin' THEN
    SELECT id INTO v_cargo_id FROM public.cargos WHERE nome = 'Diretor' AND deposito_id = v_dep_id LIMIT 1;
  END IF;

  INSERT INTO public.profiles (id, nome, email, cpf, cargo_id, must_change_password, deposito_id, deposito_ativo_id)
    VALUES (NEW.id,
            COALESCE(NEW.raw_user_meta_data->>'nome', split_part(NEW.email,'@',1)),
            NEW.email,
            NULLIF(v_cpf,''),
            v_cargo_id,
            v_must_change,
            v_dep_id,
            v_dep_id);

  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_role);
  INSERT INTO public.usuario_depositos (user_id, deposito_id) VALUES (NEW.id, v_dep_id) ON CONFLICT DO NOTHING;

  RETURN NEW;
END; $function$
;
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$function$
;
CREATE OR REPLACE FUNCTION public.inicializar_cargos_deposito()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.cargos (deposito_id, nome, is_system)
  SELECT NEW.id, padrao.nome, true
  FROM (VALUES ('Atendente'), ('Auxiliar de Serviços Gerais'), ('Caixa'), ('Diretor'), ('Entregador'), ('Gerente')) AS padrao(nome)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.cargos existente
    WHERE existente.deposito_id = NEW.id
      AND lower(btrim(existente.nome)) = lower(padrao.nome)
  );
  RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.is_admin_or_manager(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role IN ('admin','manager')
  )
$function$
;
CREATE OR REPLACE FUNCTION public.is_caixa(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.cargos c ON c.id = p.cargo_id
    WHERE p.id = _user_id AND lower(c.nome) = 'caixa'
  ) OR EXISTS (
    SELECT 1 FROM public.funcionarios f
    JOIN public.cargos c ON c.id = f.cargo_id
    WHERE (f.user_id = _user_id OR f.cpf = (SELECT cpf FROM public.profiles WHERE id = _user_id))
      AND lower(c.nome) = 'caixa'
  )
$function$
;
CREATE OR REPLACE FUNCTION public.is_super_admin(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = _user_id AND regexp_replace(COALESCE(cpf,''), '\D', '', 'g') = '12553244738'
  )
$function$
;
CREATE OR REPLACE FUNCTION public.registrar_auditoria(_deposito_id uuid, _user_id uuid, _acao text, _entidade text, _descricao text, _registro_id uuid DEFAULT NULL::uuid, _valor numeric DEFAULT NULL::numeric, _detalhes jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_nome text;
  v_id uuid;
BEGIN
  IF _user_id IS NOT NULL AND NOT (public.pertence_deposito(_user_id, _deposito_id) OR public.is_super_admin(_user_id)) THEN
    RAISE EXCEPTION 'Usuário não pertence a este depósito.';
  END IF;
  IF _user_id IS NOT NULL THEN
    SELECT nome INTO v_nome FROM public.profiles WHERE id = _user_id;
  END IF;
  INSERT INTO public.auditoria (deposito_id, user_id, user_nome, acao, entidade, registro_id, descricao, valor, detalhes)
  VALUES (_deposito_id, _user_id, v_nome, _acao, _entidade, _registro_id, COALESCE(_descricao, ''), _valor, _detalhes)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.registrar_pagamento_fiado(_cliente_id uuid, _valor numeric, _forma_pagamento text, _descricao text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION public.traccar_configurar(_acao text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE uid uuid:=auth.uid(); segredo text; dep uuid;
BEGIN
 SELECT f.deposito_id INTO dep FROM public.funcionarios f JOIN public.cargos c ON c.id=f.cargo_id WHERE f.user_id=uid AND f.ativo AND lower(c.nome)='entregador' AND NOT public.has_role(uid,'cliente') LIMIT 1;
 IF uid IS NULL OR dep IS NULL THEN RAISE EXCEPTION 'Acesso exclusivo do entregador.'; END IF;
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
END; $function$
;
CREATE OR REPLACE FUNCTION public.traccar_receber(_hash text, _lat double precision DEFAULT NULL::double precision, _lng double precision DEFAULT NULL::double precision, _precisao double precision DEFAULT NULL::double precision, _coleta timestamp with time zone DEFAULT NULL::timestamp with time zone, _notification text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE uid uuid;
BEGIN
 SELECT user_id INTO uid FROM public.entregador_traccar WHERE token_hash=_hash AND enabled FOR UPDATE;
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM public.funcionarios f JOIN public.cargos c ON c.id=f.cargo_id WHERE f.user_id=uid AND f.ativo AND lower(c.nome)='entregador') OR public.has_role(uid,'cliente') THEN RETURN false; END IF;
 IF _notification IS NOT NULL THEN
 IF length(_notification) NOT BETWEEN 10 AND 4096 THEN RETURN false; END IF;
 UPDATE public.entregador_traccar SET notification_token=_notification,updated_at=now() WHERE user_id=uid;
 RETURN true;
 END IF;
 IF _lat IS NULL OR _lng IS NULL OR _coleta IS NULL OR NOT (_lat BETWEEN -90 AND 90) OR NOT (_lng BETWEEN -180 AND 180) OR _precisao IS NULL OR NOT (_precisao BETWEEN 0 AND 100000) OR _coleta>now()+interval '30 seconds' OR _coleta<now()-interval '2 minutes' THEN RETURN false; END IF;
 -- Serialize with delivery completion/reassignment before writing GPS.
 PERFORM e.id FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id JOIN public.cargos c ON c.id=f.cargo_id WHERE f.user_id=uid AND f.ativo AND lower(c.nome)='entregador' AND f.deposito_id=e.deposito_id AND e.status='em_rota' FOR UPDATE OF e;
 UPDATE public.entrega_rastreios r SET latitude=_lat,longitude=_lng,precisao=_precisao,atualizado_em=LEAST(_coleta,now()) FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id JOIN public.cargos c ON c.id=f.cargo_id WHERE r.entrega_id=e.id AND r.deposito_id=e.deposito_id AND f.deposito_id=e.deposito_id AND f.user_id=uid AND f.ativo AND lower(c.nome)='entregador' AND e.status='em_rota' AND e.saiu_em IS NOT NULL AND _coleta>=e.saiu_em AND r.ativo AND r.expira_em>now() AND (r.atualizado_em IS NULL OR _coleta>r.atualizado_em);
 IF FOUND THEN UPDATE public.entregador_traccar SET last_contact_at=now() WHERE user_id=uid; END IF;
 -- Acknowledge inactive/old points without storing them or exposing delivery data.
 RETURN true;
END; $function$
;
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
$function$
;
CREATE OR REPLACE FUNCTION public.vincular_pedido_app(_pedido uuid, _venda uuid, _endereco jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
END; $function$
;
DROP FUNCTION IF EXISTS public.cadastros_por_identificador(text,uuid[],text[],text[]);
DROP FUNCTION IF EXISTS public.cliente_historico();
DROP FUNCTION IF EXISTS public.consumir_limite(text,integer,integer);
DROP FUNCTION IF EXISTS public.empresa_config_publica(uuid);
DROP FUNCTION IF EXISTS public.equipe_resumo();
DROP FUNCTION IF EXISTS public.ligado_a_minha_loja(uuid);
DROP FUNCTION IF EXISTS public.meu_nivel();
DROP FUNCTION IF EXISTS public.nivel_na_loja_ativa(uuid);
DROP FUNCTION IF EXISTS public.nivel_usuario(uuid,uuid);
DROP FUNCTION IF EXISTS public.pode_mexer_em_admin(uuid);
DROP FUNCTION IF EXISTS public.sou_entregador();
DROP FUNCTION IF EXISTS public.sou_equipe();
DROP FUNCTION IF EXISTS public.sou_gerente();
DROP FUNCTION IF EXISTS public.sou_master();
DROP FUNCTION IF EXISTS public.tg_cargos_proteger_admin();
DROP FUNCTION IF EXISTS public.tg_catalogo_aviso();
DROP FUNCTION IF EXISTS public.tg_empresa_config_proteger_bloqueio();
DROP FUNCTION IF EXISTS public.tg_funcionarios_proteger_admin();
DROP FUNCTION IF EXISTS public.tg_profiles_proteger_campos();
DROP FUNCTION IF EXISTS public.tg_proteger_identidade_cadastro();
DROP TABLE IF EXISTS public.limites_consulta;
DROP TABLE IF EXISTS public.super_admins;
ALTER TABLE public.cargos DROP COLUMN IF EXISTS nivel;
DO $voltar$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE deposito_id IS NULL) THEN
    RAISE WARNING 'profiles.deposito_id tem linhas sem valor (criadas depois do bloco); a coluna continua aceitando vazio.';
  ELSE
    ALTER TABLE public.profiles ALTER COLUMN deposito_id SET NOT NULL;
  END IF;
END $voltar$;
DROP TYPE IF EXISTS public.nivel_acesso;
DROP POLICY IF EXISTS auditoria_insert ON public.auditoria;
CREATE POLICY auditoria_insert ON public.auditoria AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS auditoria_select ON public.auditoria;
CREATE POLICY auditoria_select ON public.auditoria AS PERMISSIVE FOR SELECT TO authenticated
  USING ((pertence_deposito(auth.uid(), deposito_id) OR is_super_admin(auth.uid())));
DROP POLICY IF EXISTS caixa_auditoria_leitura ON public.caixa_auditoria;
CREATE POLICY caixa_auditoria_leitura ON public.caixa_auditoria AS PERMISSIVE FOR SELECT TO authenticated
  USING ((pertence_deposito(auth.uid(), deposito_id) AND is_admin_or_manager(auth.uid())));
DROP POLICY IF EXISTS "Dep tenant all" ON public.caixa_movimentos;
CREATE POLICY "Dep tenant all" ON public.caixa_movimentos AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Dep tenant all" ON public.caixa_sessoes;
CREATE POLICY "Dep tenant all" ON public.caixa_sessoes AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Cargos gerenciados" ON public.cargos;
CREATE POLICY "Cargos gerenciados" ON public.cargos AS PERMISSIVE FOR ALL TO authenticated
  USING ((pertence_deposito(auth.uid(), deposito_id) AND (is_admin_or_manager(auth.uid()) OR is_super_admin(auth.uid()))))
  WITH CHECK ((pertence_deposito(auth.uid(), deposito_id) AND (is_admin_or_manager(auth.uid()) OR is_super_admin(auth.uid()))));
DROP POLICY IF EXISTS "Cargos visíveis" ON public.cargos;
CREATE POLICY "Cargos visíveis" ON public.cargos AS PERMISSIVE FOR SELECT TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Dep tenant all" ON public.categorias;
CREATE POLICY "Dep tenant all" ON public.categorias AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Dep tenant all" ON public.cliente_enderecos;
CREATE POLICY "Dep tenant all" ON public.cliente_enderecos AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Dep tenant all" ON public.cliente_lancamentos;
CREATE POLICY "Dep tenant all" ON public.cliente_lancamentos AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Clientes leitura deposito" ON public.clientes;
CREATE POLICY "Clientes leitura deposito" ON public.clientes AS PERMISSIVE FOR SELECT TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Equipe gerencia clientes" ON public.clientes;
CREATE POLICY "Equipe gerencia clientes" ON public.clientes AS PERMISSIVE FOR ALL TO authenticated
  USING ((pertence_deposito(auth.uid(), deposito_id) AND (NOT has_role(auth.uid(), 'cliente'::app_role))))
  WITH CHECK ((pertence_deposito(auth.uid(), deposito_id) AND (NOT has_role(auth.uid(), 'cliente'::app_role))));
DROP POLICY IF EXISTS "Dep tenant all" ON public.cortesia_itens;
CREATE POLICY "Dep tenant all" ON public.cortesia_itens AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Dep tenant all" ON public.cortesias;
CREATE POLICY "Dep tenant all" ON public.cortesias AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Master gerencia depósitos" ON public.depositos;
CREATE POLICY "Master gerencia depósitos" ON public.depositos AS PERMISSIVE FOR ALL TO authenticated
  USING (is_super_admin(auth.uid()))
  WITH CHECK (is_super_admin(auth.uid()));
DROP POLICY IF EXISTS "Ver depósitos aos quais pertence" ON public.depositos;
CREATE POLICY "Ver depósitos aos quais pertence" ON public.depositos AS PERMISSIVE FOR SELECT TO authenticated
  USING ((is_super_admin(auth.uid()) OR (EXISTS ( SELECT 1
   FROM usuario_depositos ud
  WHERE ((ud.user_id = auth.uid()) AND (ud.deposito_id = depositos.id))))));
DROP POLICY IF EXISTS "empresa gerenciada admin" ON public.empresa_config;
CREATE POLICY "empresa gerenciada admin" ON public.empresa_config AS PERMISSIVE FOR ALL TO authenticated
  USING ((pertence_deposito(auth.uid(), deposito_id) AND (has_role(auth.uid(), 'admin'::app_role) OR is_super_admin(auth.uid()))))
  WITH CHECK ((pertence_deposito(auth.uid(), deposito_id) AND (has_role(auth.uid(), 'admin'::app_role) OR is_super_admin(auth.uid()))));
DROP POLICY IF EXISTS "empresa leitura dados públicos" ON public.empresa_config;
CREATE POLICY "empresa leitura dados públicos" ON public.empresa_config AS PERMISSIVE FOR SELECT TO anon, authenticated
  USING ((deposito_id IS NOT NULL));
DROP POLICY IF EXISTS "Dep tenant all" ON public.entregas;
CREATE POLICY "Dep tenant all" ON public.entregas AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Dep tenant all" ON public.estoque_movimentos;
CREATE POLICY "Dep tenant all" ON public.estoque_movimentos AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Dep tenant all" ON public.fornecedores;
CREATE POLICY "Dep tenant all" ON public.fornecedores AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Dep tenant all" ON public.funcionarios;
CREATE POLICY "Dep tenant all" ON public.funcionarios AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "nfce por deposito" ON public.nfce_notas;
CREATE POLICY "nfce por deposito" ON public.nfce_notas AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Equipe avisos deposito" ON public.notificacoes;
CREATE POLICY "Equipe avisos deposito" ON public.notificacoes AS PERMISSIVE FOR ALL TO authenticated
  USING ((pertence_deposito(auth.uid(), deposito_id) AND (NOT has_role(auth.uid(), 'cliente'::app_role))))
  WITH CHECK ((pertence_deposito(auth.uid(), deposito_id) AND (NOT has_role(auth.uid(), 'cliente'::app_role))));
DROP POLICY IF EXISTS pagamentos_deposito ON public.pagamentos;
CREATE POLICY pagamentos_deposito ON public.pagamentos AS PERMISSIVE FOR ALL TO authenticated
  USING ((deposito_id = deposito_atual_usuario()))
  WITH CHECK ((deposito_id = deposito_atual_usuario()));
DROP POLICY IF EXISTS pag_rec_deposito ON public.pagamentos_recorrentes;
CREATE POLICY pag_rec_deposito ON public.pagamentos_recorrentes AS PERMISSIVE FOR ALL TO authenticated
  USING ((deposito_id = deposito_atual_usuario()))
  WITH CHECK ((deposito_id = deposito_atual_usuario()));
DROP POLICY IF EXISTS "Dep tenant all" ON public.pedidos_app;
CREATE POLICY "Dep tenant all" ON public.pedidos_app AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS produto_tags_deposito ON public.produto_tags;
CREATE POLICY produto_tags_deposito ON public.produto_tags AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Dep tenant all" ON public.produtos;
CREATE POLICY "Dep tenant all" ON public.produtos AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Atualiza próprio profile" ON public.profiles;
CREATE POLICY "Atualiza próprio profile" ON public.profiles AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((auth.uid() = id) OR is_super_admin(auth.uid()) OR is_admin_or_manager(auth.uid())));
DROP POLICY IF EXISTS "Insere próprio profile" ON public.profiles;
CREATE POLICY "Insere próprio profile" ON public.profiles AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK ((auth.uid() = id));
DROP POLICY IF EXISTS "Ver próprio profile" ON public.profiles;
CREATE POLICY "Ver próprio profile" ON public.profiles AS PERMISSIVE FOR SELECT TO authenticated
  USING (((auth.uid() = id) OR is_super_admin(auth.uid()) OR (EXISTS ( SELECT 1
   FROM (usuario_depositos ud1
     JOIN usuario_depositos ud2 ON ((ud1.deposito_id = ud2.deposito_id)))
  WHERE ((ud1.user_id = auth.uid()) AND (ud2.user_id = profiles.id))))));
DROP POLICY IF EXISTS "own push delete" ON public.push_subscriptions;
CREATE POLICY "own push delete" ON public.push_subscriptions AS PERMISSIVE FOR DELETE TO authenticated
  USING ((user_id = auth.uid()));
DROP POLICY IF EXISTS "own push insert" ON public.push_subscriptions;
CREATE POLICY "own push insert" ON public.push_subscriptions AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK ((user_id = auth.uid()));
DROP POLICY IF EXISTS "own push select" ON public.push_subscriptions;
CREATE POLICY "own push select" ON public.push_subscriptions AS PERMISSIVE FOR SELECT TO authenticated
  USING ((user_id = auth.uid()));
DROP POLICY IF EXISTS "own push update" ON public.push_subscriptions;
CREATE POLICY "own push update" ON public.push_subscriptions AS PERMISSIVE FOR UPDATE TO authenticated
  USING ((user_id = auth.uid()))
  WITH CHECK ((user_id = auth.uid()));
DROP POLICY IF EXISTS "Dep tenant all" ON public.subcategorias;
CREATE POLICY "Dep tenant all" ON public.subcategorias AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS tags_deposito ON public.tags;
CREATE POLICY tags_deposito ON public.tags AS PERMISSIVE FOR ALL TO authenticated
  USING ((deposito_id = deposito_atual_usuario()))
  WITH CHECK ((deposito_id = deposito_atual_usuario()));
DROP POLICY IF EXISTS "Master gerencia vínculos" ON public.usuario_depositos;
CREATE POLICY "Master gerencia vínculos" ON public.usuario_depositos AS PERMISSIVE FOR ALL TO authenticated
  USING (is_super_admin(auth.uid()))
  WITH CHECK (is_super_admin(auth.uid()));
DROP POLICY IF EXISTS "Ver próprios vínculos" ON public.usuario_depositos;
CREATE POLICY "Ver próprios vínculos" ON public.usuario_depositos AS PERMISSIVE FOR SELECT TO authenticated
  USING (((user_id = auth.uid()) OR is_super_admin(auth.uid())));
DROP POLICY IF EXISTS "Dep tenant all" ON public.venda_itens;
CREATE POLICY "Dep tenant all" ON public.venda_itens AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Dep tenant all" ON public.vendas;
CREATE POLICY "Dep tenant all" ON public.vendas AS PERMISSIVE FOR ALL TO authenticated
  USING (pertence_deposito(auth.uid(), deposito_id))
  WITH CHECK (pertence_deposito(auth.uid(), deposito_id));
DROP POLICY IF EXISTS "Equipe atualiza imagens de produtos" ON storage.objects;
CREATE POLICY "Equipe atualiza imagens de produtos" ON storage.objects AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((bucket_id = 'produtos'::text) AND (NOT has_role(auth.uid(), 'cliente'::app_role))));
DROP POLICY IF EXISTS "Equipe envia imagens de produtos" ON storage.objects;
CREATE POLICY "Equipe envia imagens de produtos" ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((bucket_id = 'produtos'::text) AND (NOT has_role(auth.uid(), 'cliente'::app_role))));
DROP POLICY IF EXISTS "Equipe remove imagens de produtos" ON storage.objects;
CREATE POLICY "Equipe remove imagens de produtos" ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated
  USING (((bucket_id = 'produtos'::text) AND (NOT has_role(auth.uid(), 'cliente'::app_role))));
DROP POLICY IF EXISTS "empresa bucket delete" ON storage.objects;
CREATE POLICY "empresa bucket delete" ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated
  USING (((bucket_id = 'empresa'::text) AND has_role(auth.uid(), 'admin'::app_role)));
DROP POLICY IF EXISTS "empresa bucket insert" ON storage.objects;
CREATE POLICY "empresa bucket insert" ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((bucket_id = 'empresa'::text) AND has_role(auth.uid(), 'admin'::app_role)));
DROP POLICY IF EXISTS "empresa bucket update" ON storage.objects;
CREATE POLICY "empresa bucket update" ON storage.objects AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((bucket_id = 'empresa'::text) AND has_role(auth.uid(), 'admin'::app_role)));
DROP POLICY IF EXISTS pagamentos_arquivos_rw ON storage.objects;
CREATE POLICY pagamentos_arquivos_rw ON storage.objects AS PERMISSIVE FOR ALL TO authenticated
  USING (((bucket_id = 'pagamentos'::text) AND ((storage.foldername(name))[1] = (deposito_atual_usuario())::text)))
  WITH CHECK (((bucket_id = 'pagamentos'::text) AND ((storage.foldername(name))[1] = (deposito_atual_usuario())::text)));
REVOKE ALL ON TABLE public.auditoria FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.auditoria TO anon;
GRANT ALL ON TABLE public.auditoria TO authenticated;
GRANT ALL ON TABLE public.auditoria TO service_role;
REVOKE ALL ON TABLE public.notificacoes FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.notificacoes TO anon;
GRANT ALL ON TABLE public.notificacoes TO authenticated;
GRANT ALL ON TABLE public.notificacoes TO service_role;
REVOKE ALL ON TABLE public.pedidos_app FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.pedidos_app TO anon;
GRANT ALL ON TABLE public.pedidos_app TO authenticated;
GRANT ALL ON TABLE public.pedidos_app TO service_role;
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.profiles TO anon;
GRANT ALL ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;
REVOKE ALL ON FUNCTION public.abrir_caixa(numeric,text,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.abrir_caixa(numeric,text,uuid) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.cancelar_venda(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.cancelar_venda(uuid) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.criar_deposito(text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.criar_deposito(text,text) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.definir_entregas_habilitadas(uuid,boolean) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.definir_entregas_habilitadas(uuid,boolean) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.deposito_ativo(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.deposito_ativo(uuid) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.deposito_atual_usuario() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.deposito_atual_usuario() TO PUBLIC, authenticated, service_role;
REVOKE ALL ON FUNCTION public.deposito_padrao_do_usuario(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.deposito_padrao_do_usuario(uuid) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.entregador_alterar_status(uuid,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.entregador_alterar_status(uuid,text) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.entregador_atualizar_gps(uuid,double precision,double precision,double precision) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.entregador_atualizar_gps(uuid,double precision,double precision,double precision) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.entregador_da_entrega(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.entregador_da_entrega(uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.exigir_deposito_ativo(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.exigir_deposito_ativo(uuid) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fechar_caixa(uuid,numeric,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.fechar_caixa(uuid,numeric,text) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.finalizar_venda(uuid,text,numeric,numeric) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.finalizar_venda(uuid,text,numeric,numeric) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.gerar_codigo_produto(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.gerar_codigo_produto(uuid) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.handle_new_user() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.has_role(uuid,app_role) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.has_role(uuid,app_role) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.inicializar_tags_deposito() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.inicializar_tags_deposito() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_admin_or_manager(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.is_admin_or_manager(uuid) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_caixa(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.is_caixa(uuid) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_super_admin(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.pertence_deposito(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.pertence_deposito(uuid,uuid) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.rastreio_avisar_atualizacao() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.rastreio_avisar_atualizacao() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.rastreio_sincronizar_entrega() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.rastreio_sincronizar_entrega() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.registrar_auditoria(uuid,uuid,text,text,text,uuid,numeric,jsonb) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.registrar_auditoria(uuid,uuid,text,text,text,uuid,numeric,jsonb) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.registrar_pagamento_fiado(uuid,numeric,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.registrar_pagamento_fiado(uuid,numeric,text,text) TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.tg_auditoria() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.tg_auditoria() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.tg_entregas_aceite() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.tg_entregas_aceite() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.tg_mesmo_deposito() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.tg_mesmo_deposito() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.tg_set_updated_at() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.tg_set_updated_at() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.tg_vendas_numero_por_deposito() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.tg_vendas_numero_por_deposito() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.traccar_configurar(text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.traccar_configurar(text) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.traccar_receber(text,double precision,double precision,double precision,timestamp with time zone,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.traccar_receber(text,double precision,double precision,double precision,timestamp with time zone,text) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.validar_autorizacao_debito_fiado() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.validar_autorizacao_debito_fiado() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.validar_autorizacao_fiado() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.validar_autorizacao_fiado() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.validar_disponibilidade_pedido_app() FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.validar_disponibilidade_pedido_app() TO PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.venda_reabrir_direto(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.venda_reabrir_direto(uuid) TO PUBLIC, anon, authenticated, service_role;

-- 7. Histórico do drizzle (só existe se o Lovable o usa): sem as linhas do bloco.
DO $voltar$
BEGIN
  IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
    DELETE FROM drizzle.__drizzle_migrations
     WHERE created_at IN (1797190000000, 1797190100000, 1797190200000, 1797190300000,
                          1797190400000, 1797190500000, 1797190600000, 1797190700000);
  END IF;
END $voltar$;

COMMIT;
