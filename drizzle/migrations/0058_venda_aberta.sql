-- Bloco 2, Task 3: a venda aberta (balcão, mesa e entrega) só muda por função do banco. O
-- preço do item vem do produto, pelo modo de preço da tag; a tela não manda preço. A taxa da
-- entrega da equipe é calculada no servidor (calcularTaxaEntregaVenda, mesma regra do R24) e
-- gravada por uma função só do service_role. vincular_pedido_app vira SECURITY DEFINER, com a
-- conferência de equipe e loja que antes vinha da RLS. Idempotente.

-- 1) Taxa calculada pelo servidor: só o servidor grava as duas colunas.
ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS taxa_entrega_calculada numeric(12,2);
ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS taxa_calculada_em timestamptz;

-- 2) Interna: trava a venda aberta da loja ativa de quem chama, depois de conferir a equipe.
--    Toda função da venda aberta passa por aqui antes de gravar.
CREATE OR REPLACE FUNCTION public.venda_aberta_travar(_venda uuid)
RETURNS public.vendas
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v public.vendas%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v FROM public.vendas WHERE id = _venda FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste estabelecimento.'; END IF;
  PERFORM public.exigir_deposito_ativo(v.deposito_id);
  IF v.status <> 'aberta' THEN RAISE EXCEPTION 'A venda já foi finalizada ou cancelada.'; END IF;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_aberta_travar(uuid) FROM PUBLIC, anon, authenticated;

-- 3) Criar a venda. O caixa aberto da loja entra agora (ou NULL); ele é refeito ao finalizar.
CREATE OR REPLACE FUNCTION public.venda_criar(_tipo text, _cliente_id uuid DEFAULT NULL,
                                              _mesa_numero int DEFAULT NULL, _taxa_entrega numeric DEFAULT 0)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_dep uuid; v_caixa uuid; v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  v_dep := public.deposito_ativo(auth.uid());
  IF v_dep IS NULL THEN RAISE EXCEPTION 'Selecione um estabelecimento antes de continuar.'; END IF;
  PERFORM public.exigir_deposito_ativo(v_dep);
  IF _tipo IS NULL OR _tipo NOT IN ('balcao', 'mesa', 'entrega') THEN
    RAISE EXCEPTION 'Tipo de venda inválido.';
  END IF;
  IF _taxa_entrega IS NOT NULL AND _taxa_entrega < 0 THEN
    RAISE EXCEPTION 'Taxa de entrega inválida.';
  END IF;
  IF _cliente_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.clientes WHERE id = _cliente_id AND deposito_id = v_dep AND ativo) THEN
    RAISE EXCEPTION 'Cliente não encontrado neste estabelecimento.';
  END IF;
  SELECT id INTO v_caixa FROM public.caixa_sessoes
   WHERE deposito_id = v_dep AND status = 'aberta'
   ORDER BY aberto_em DESC LIMIT 1;
  INSERT INTO public.vendas (tipo, status, cliente_id, mesa_numero, sessao_caixa_id, vendedor_id, taxa_entrega, deposito_id)
  VALUES (_tipo, 'aberta', _cliente_id,
          CASE WHEN _tipo = 'mesa' THEN _mesa_numero END,
          v_caixa, auth.uid(),
          CASE WHEN _tipo = 'entrega' THEN round(COALESCE(_taxa_entrega, 0), 2) ELSE 0 END,
          v_dep)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_criar(text, uuid, int, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_criar(text, uuid, int, numeric) TO authenticated;

-- 4) Lançar item. O preço é o do produto: preco_loja no modo 'loja' (quando > 0), senão
--    preco_venda. Soma na linha do mesmo produto e preço (sem observação), ou cria outra.
CREATE OR REPLACE FUNCTION public.venda_item_adicionar(_venda uuid, _produto uuid,
                                                       _modo_preco text DEFAULT 'deposito', _quantidade numeric DEFAULT 1)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v public.vendas%rowtype; p public.produtos%rowtype; v_preco numeric(12,2); v_item uuid;
BEGIN
  v := public.venda_aberta_travar(_venda);
  IF _modo_preco IS NULL OR _modo_preco NOT IN ('deposito', 'loja') THEN
    RAISE EXCEPTION 'Modo de preço inválido.';
  END IF;
  IF _quantidade IS NULL OR _quantidade <= 0 THEN RAISE EXCEPTION 'Quantidade inválida.'; END IF;
  SELECT * INTO p FROM public.produtos WHERE id = _produto AND deposito_id = v.deposito_id AND ativo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Produto não encontrado neste estabelecimento.'; END IF;
  v_preco := CASE WHEN _modo_preco = 'loja' AND COALESCE(p.preco_loja, 0) > 0 THEN p.preco_loja ELSE p.preco_venda END;
  SELECT id INTO v_item FROM public.venda_itens
   WHERE venda_id = v.id AND produto_id = p.id AND preco_unitario = v_preco AND observacoes IS NULL
   ORDER BY created_at, id LIMIT 1;
  IF v_item IS NOT NULL THEN
    UPDATE public.venda_itens SET quantidade = quantidade + _quantidade WHERE id = v_item;
  ELSE
    INSERT INTO public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id)
    VALUES (v.id, p.id, _quantidade, v_preco, v.deposito_id)
    RETURNING id INTO v_item;
  END IF;
  RETURN v_item;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_item_adicionar(uuid, uuid, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_item_adicionar(uuid, uuid, text, numeric) TO authenticated;

-- 5) Mudar a quantidade (<= 0 apaga a linha) e remover o item.
CREATE OR REPLACE FUNCTION public.venda_item_quantidade(_item uuid, _quantidade numeric)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_venda uuid; v public.vendas%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  IF _quantidade IS NULL THEN RAISE EXCEPTION 'Quantidade inválida.'; END IF;
  SELECT venda_id INTO v_venda FROM public.venda_itens WHERE id = _item;
  IF v_venda IS NULL THEN RAISE EXCEPTION 'Item não encontrado neste estabelecimento.'; END IF;
  v := public.venda_aberta_travar(v_venda);
  IF _quantidade <= 0 THEN
    DELETE FROM public.venda_itens WHERE id = _item AND venda_id = v.id;
  ELSE
    UPDATE public.venda_itens SET quantidade = _quantidade WHERE id = _item AND venda_id = v.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item não encontrado neste estabelecimento.'; END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_item_quantidade(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_item_quantidade(uuid, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.venda_item_remover(_item uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public.venda_item_quantidade(_item, 0);
END;
$$;
REVOKE ALL ON FUNCTION public.venda_item_remover(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_item_remover(uuid) TO authenticated;

-- 6) Cliente e observação da venda aberta. Nenhuma outra chave.
CREATE OR REPLACE FUNCTION public.venda_atualizar(_venda uuid, _dados jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v public.vendas%rowtype; v_cliente uuid;
BEGIN
  v := public.venda_aberta_travar(_venda);
  IF _dados IS NULL OR jsonb_typeof(_dados) <> 'object'
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(_dados) k WHERE k NOT IN ('cliente_id', 'observacoes')) THEN
    RAISE EXCEPTION 'Campo não permitido.';
  END IF;
  IF _dados ? 'cliente_id' THEN
    v_cliente := NULLIF(_dados->>'cliente_id', '')::uuid;
    IF v_cliente IS NOT NULL AND v_cliente IS DISTINCT FROM v.cliente_id AND NOT EXISTS (
         SELECT 1 FROM public.clientes WHERE id = v_cliente AND deposito_id = v.deposito_id AND ativo) THEN
      RAISE EXCEPTION 'Cliente não encontrado neste estabelecimento.';
    END IF;
  END IF;
  UPDATE public.vendas
     SET cliente_id = CASE WHEN _dados ? 'cliente_id' THEN v_cliente ELSE cliente_id END,
         observacoes = CASE WHEN _dados ? 'observacoes' THEN _dados->>'observacoes' ELSE observacoes END
   WHERE id = v.id;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_atualizar(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_atualizar(uuid, jsonb) TO authenticated;

-- 7) Descartar o rascunho vazio (a entrega pendente cai junto pelo ON DELETE CASCADE).
--    Com item, devolve false e não apaga. A venda que já teve pagamento (reaberta pelo "Voltar"
--    ou pela correção, e depois esvaziada) também não é apagada: o pagamento e os movimentos
--    dela ficam, e só o cancelamento com motivo e código do gerente a encerra (0062).
--    venda_pagamentos nasce na 0059; o corpo plpgsql só a lê ao rodar, depois do bloco inteiro.
CREATE OR REPLACE FUNCTION public.venda_descartar_rascunho(_venda uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v public.vendas%rowtype;
BEGIN
  v := public.venda_aberta_travar(_venda);
  IF EXISTS (SELECT 1 FROM public.venda_itens WHERE venda_id = v.id)
     OR EXISTS (SELECT 1 FROM public.venda_pagamentos WHERE venda_id = v.id)
     OR EXISTS (SELECT 1 FROM public.caixa_movimentos WHERE venda_id = v.id)
     OR EXISTS (SELECT 1 FROM public.cliente_lancamentos WHERE venda_id = v.id) THEN
    RETURN false;
  END IF;
  DELETE FROM public.vendas WHERE id = v.id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_descartar_rascunho(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_descartar_rascunho(uuid) TO authenticated;

-- 8) Taxa da entrega calculada pelo servidor. Só service_role (sem grant): o servidor confere
--    a equipe e a loja ativa antes de chamar. _calculada = false: a geocodificação falhou e a
--    taxa só é sugerida, sem comparação de desconto.
CREATE OR REPLACE FUNCTION public.venda_gravar_taxa_calculada(_venda uuid, _taxa numeric, _calculada boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v public.vendas%rowtype;
BEGIN
  IF _taxa IS NULL OR _taxa < 0 THEN RAISE EXCEPTION 'Taxa de entrega inválida.'; END IF;
  SELECT * INTO v FROM public.vendas WHERE id = _venda FOR UPDATE;
  IF NOT FOUND OR v.tipo <> 'entrega' THEN
    RAISE EXCEPTION 'Venda de entrega não encontrada neste estabelecimento.';
  END IF;
  IF v.status <> 'aberta' THEN RAISE EXCEPTION 'A venda já foi finalizada ou cancelada.'; END IF;
  UPDATE public.vendas
     SET taxa_entrega_calculada = CASE WHEN COALESCE(_calculada, true) THEN round(_taxa, 2) END,
         taxa_calculada_em = now(),
         taxa_entrega = CASE WHEN taxa_entrega = 0 THEN round(_taxa, 2) ELSE taxa_entrega END
   WHERE id = v.id;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_gravar_taxa_calculada(uuid, numeric, boolean) FROM PUBLIC, anon, authenticated;

-- 9) Endereço novo exige cálculo novo: na venda aberta, a taxa calculada é zerada.
CREATE OR REPLACE FUNCTION public.tg_entrega_endereco_mudou()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.cep, NEW.logradouro, NEW.numero, NEW.complemento, NEW.bairro, NEW.cidade, NEW.uf)
         IS NOT DISTINCT FROM (OLD.cep, OLD.logradouro, OLD.numero, OLD.complemento, OLD.bairro, OLD.cidade, OLD.uf) THEN
    RETURN NULL;
  END IF;
  UPDATE public.vendas
     SET taxa_entrega_calculada = NULL, taxa_calculada_em = NULL
   WHERE id = NEW.venda_id AND status = 'aberta'
     AND (taxa_entrega_calculada IS NOT NULL OR taxa_calculada_em IS NOT NULL);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_entrega_endereco_mudou() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tg_entrega_endereco_mudou ON public.entregas;
CREATE TRIGGER tg_entrega_endereco_mudou
  AFTER INSERT OR UPDATE OF cep, logradouro, numero, complemento, bairro, cidade, uf ON public.entregas
  FOR EACH ROW EXECUTE FUNCTION public.tg_entrega_endereco_mudou();

-- 10) Pedido do app virando venda: mesmo corpo e retorno da 0052, agora SECURITY DEFINER.
--     Sem a RLS, a função confere a equipe e a loja do pedido. A taxa do pedido já foi
--     calculada no servidor (Bloco 1) e o cliente a viu: ela vira a taxa calculada da venda
--     (taxa_entrega_calculada, com taxa_calculada_em) depois de gravar a entrega. Manter essa
--     taxa não conta como desconto; baixar pede o código do gerente, como na entrega da equipe.
--     O sinal app.taxa_calculada libera a coluna no gatilho da 0064 só nesse UPDATE.
CREATE OR REPLACE FUNCTION public.vincular_pedido_app(_pedido uuid, _venda uuid, _endereco jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE p public.pedidos_app%ROWTYPE; v public.vendas%ROWTYPE; e uuid; item jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 SELECT * INTO p FROM public.pedidos_app WHERE id=_pedido FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado neste estabelecimento'; END IF;
 IF p.deposito_id IS DISTINCT FROM public.deposito_ativo(auth.uid()) THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 PERFORM public.exigir_deposito_ativo(p.deposito_id);
 IF p.venda_id IS NOT NULL THEN
   IF p.venda_id<>_venda THEN RAISE EXCEPTION 'Este pedido já está em atendimento'; END IF;
   SELECT id INTO e FROM public.entregas WHERE venda_id=_venda AND deposito_id=p.deposito_id;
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
 PERFORM set_config('app.taxa_calculada', '1', true);
 UPDATE public.vendas SET taxa_entrega_calculada=round(COALESCE(p.taxa_entrega,0),2),taxa_calculada_em=now() WHERE id=_venda;
 PERFORM set_config('app.taxa_calculada', '', true);
 UPDATE public.pedidos_app SET status='convertido',venda_id=_venda WHERE id=_pedido;
 RETURN e;
END; $$;
REVOKE ALL ON FUNCTION public.vincular_pedido_app(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vincular_pedido_app(uuid, uuid, jsonb) TO authenticated;

-- 11) Backfill: venda de pedido do app ainda aberta na aplicação mantém a taxa que o cliente
--     confirmou, que vira a taxa calculada (como no vincular_pedido_app acima). Com
--     taxa_calculada_em preenchido, a tela não recalcula a taxa. Só pega linhas ainda não migradas.
DO $$
BEGIN
  PERFORM set_config('app.taxa_calculada', '1', true);
  UPDATE public.vendas v
     SET taxa_entrega_calculada = round(COALESCE(p.taxa_entrega, 0), 2), taxa_calculada_em = now()
    FROM public.pedidos_app p
   WHERE p.venda_id = v.id AND v.status = 'aberta' AND v.tipo = 'entrega' AND v.taxa_calculada_em IS NULL;
  PERFORM set_config('app.taxa_calculada', '', true);
END $$;
