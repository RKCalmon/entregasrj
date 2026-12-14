-- Bloco 2: script de VOLTA. Desfaz as migrações 0057 a 0064 no banco.
--
-- Quando usar: só se o Bloco 2 já foi aplicado e deu problema (seção "Se der problema" do
-- runbook 2026-12-14-bloco2-aplicar-lovable.md). Se o código novo já está na main, reverta o
-- merge na main ANTES de rodar este script: o código novo chama funções que este script apaga
-- (finalizar_venda nova, caixa_resumo, venda_criar, estoque_ajustar...).
--
-- Como foi gerado: o catálogo do banco local recriado só até a 0056 (o "antes", igual ao
-- Lovable depois do Bloco 1) foi comparado com o banco até a 0064; cada diferença virou um
-- comando abaixo. Fora da diferença, só três trechos foram escritos à mão: o passo 2 (dados),
-- a regra antiga de caixa_movimentos.tipo voltando como NOT VALID quando houver linha nova
-- fora dela, e o passo 13 (histórico do drizzle).
--
-- O que faz, em ordem:
--   1. tira os gatilhos criados ou alterados pelo bloco: tg_vendas_taxa_calculada_protegida,
--      tg_entrega_cancelada_fixa, tg_produtos_estoque_protegido, tg_produtos_estoque_inicial,
--      tg_entrega_dinheiro_recebido, tg_entrega_entregue_fixa, tg_entrega_endereco_mudou e os
--      trg_dep_* que ganharam colunas novas;
--   2. dados: devolve os números guardados em _bloco2_antes (vendas.total das vendas com taxa
--      de serviço, caixa_sessoes.valor_esperado dos caixas fechados antes do bloco) e volta para
--      vazio a forma "sem_forma" que o backfill deu aos pagamentos de fiado antigos; guarda em
--      _bloco2_pos_voltar (que fica) as vendas cujo total já inclui a taxa de serviço;
--   3. tira as políticas "Equipe lê a loja ativa" das tabelas de dinheiro e estoque;
--   4. tira as restrições e os índices novos ou alterados;
--   5. devolve a definição antiga de finalizar_venda(uuid,text,numeric,numeric),
--      fechar_caixa(uuid,numeric,text), cancelar_venda(uuid),
--      registrar_pagamento_fiado(uuid,numeric,text,text) e das outras funções redefinidas
--      (abrir_caixa, caixa_corrigir_autorizado, caixa_registro_versao, caixa_responsaveis,
--      produtos_importar, validar_autorizacao_debito_fiado, venda_reabrir_direto,
--      vincular_pedido_app);
--   6. apaga as funções novas do bloco (inclusive bloco2_migrar_* e as assinaturas novas);
--   7. apaga as colunas novas e as tabelas venda_pagamentos e _bloco2_antes;
--   8. devolve as restrições de antes: a FK cliente_lancamentos_cliente_id_fkey volta a
--      ON DELETE CASCADE, e a regra antiga de caixa_movimentos.tipo. O índice único da 0029
--      (um movimento de caixa por venda) NÃO volta: venda paga em partes tem um movimento por parte;
--   9. recria os gatilhos de antes;
--  10. recria as políticas "Equipe opera a loja ativa" exatamente como eram;
--  11. devolve os privilégios de gravação (INSERT, UPDATE, DELETE, TRUNCATE) das tabelas e a
--      execução das funções antigas como eram;
--  12. (sem mudança na publicação do realtime: venda_pagamentos sai junto com a tabela);
--  13. tira do histórico do drizzle as linhas da 0057 a 0064, se existirem.
--
-- Dados que ficam como o bloco deixou (o app antigo convive com eles):
--   * Vendas pagas em partes depois do bloco ficam com forma_pagamento = 'misto'. O app antigo
--     mostra esse texto como está e não as conta em nenhuma forma da totalização.
--   * Movimentos de caixa "estorno" e "entrega_recebida" gravados com o bloco no ar ficam. O
--     fechamento antigo não os soma. Se existir algum, a regra antiga de caixa_movimentos.tipo
--     volta como NOT VALID (aparece um WARNING) e o export mostra a restrição com "NOT VALID".
--   * O total das vendas finalizadas com o bloco no ar já inclui a taxa de serviço (só as de
--     antes do bloco voltam ao número antigo, pelo _bloco2_antes).
--   * Créditos de fiado que estornam débitos (cancelamento com o bloco no ar) e os movimentos
--     de estoque com motivo ficam, sem as colunas novas.
-- Nenhum dado do negócio é apagado: vendas, itens, caixa, fiado, estoque, cortesias e entregas
-- continuam inteiros. Perdem-se as colunas novas (forma e "na rua" dos movimentos, resumo
-- congelado do caixa, motivo do estoque, chave do pagamento de fiado...) e as linhas de
-- venda_pagamentos.
--
-- Fica também a tabela _bloco2_pos_voltar (só o dono lê): a lista das vendas com taxa de
-- serviço cujo total já a inclui. A 0059 a consulta para não somar a taxa de novo.
--
-- APLICAR O BLOCO DE NOVO depois deste script: só com o Claude antes. O total das vendas
-- gravadas com o bloco no ar já inclui a taxa; _bloco2_pos_voltar evita que a 0059 a some de
-- novo, mas os caixas fechados com o bloco no ar e os movimentos sem forma precisam ser
-- conferidos caso a caso antes.
--
-- Roda numa transação: se qualquer comando falhar, nada muda. Pode rodar de novo.
BEGIN;
SET LOCAL search_path = public;

-- 1. Gatilhos criados ou alterados pelo bloco (inclusive tg_vendas_taxa_calculada_protegida,
--    tg_entrega_cancelada_fixa, tg_produtos_estoque_protegido e tg_produtos_estoque_inicial).
DROP TRIGGER IF EXISTS trg_dep_caixa_mov ON public.caixa_movimentos;
DROP TRIGGER IF EXISTS trg_dep_cli_lanc ON public.cliente_lancamentos;
DROP TRIGGER IF EXISTS tg_entrega_cancelada_fixa ON public.entregas;
DROP TRIGGER IF EXISTS tg_entrega_dinheiro_recebido ON public.entregas;
DROP TRIGGER IF EXISTS tg_entrega_endereco_mudou ON public.entregas;
DROP TRIGGER IF EXISTS tg_entrega_entregue_fixa ON public.entregas;
DROP TRIGGER IF EXISTS trg_dep_estoque_mov ON public.estoque_movimentos;
DROP TRIGGER IF EXISTS tg_produtos_estoque_inicial ON public.produtos;
DROP TRIGGER IF EXISTS tg_produtos_estoque_protegido ON public.produtos;
DROP TRIGGER IF EXISTS tg_vendas_taxa_calculada_protegida ON public.vendas;
DROP TRIGGER IF EXISTS trg_dep_vendas ON public.vendas;

-- 2. Dados. Os números de antes do bloco, guardados em _bloco2_antes pelos backfills da 0059 e
--    da 0060. O total de uma venda só volta se ainda é o do backfill (total antigo + taxa de
--    serviço): uma venda reaberta e finalizada de novo com o bloco no ar fica como está. O gatilho
--    do fiado barraria o total menor de uma venda de fiado de cliente que perdeu a autorização:
--    fica desligado só neste passo (como na 0059). "sem_forma" só foi gravado pelo backfill da 0061.
--    As vendas com taxa de serviço cujo total fica com a taxa (gravadas com o bloco no ar) vão
--    para _bloco2_pos_voltar, que este script NÃO apaga: se o bloco for aplicado de novo, a 0059
--    não soma a taxa a elas outra vez (sem essa lista, venda_pagamentos e _bloco2_antes somem e
--    elas pareceriam vendas antigas). Só o dono lê a tabela.
DO $voltar$
DECLARE v_gatilho boolean;
BEGIN
  IF to_regclass('public._bloco2_antes') IS NOT NULL THEN
    v_gatilho := EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.vendas'::regclass
                                                  AND tgname = 'validar_autorizacao_fiado_venda' AND NOT tgisinternal);
    IF v_gatilho THEN ALTER TABLE public.vendas DISABLE TRIGGER validar_autorizacao_fiado_venda; END IF;
    UPDATE public.vendas v SET total = a.valor
      FROM public._bloco2_antes a
     WHERE a.tabela = 'vendas' AND a.coluna = 'total' AND a.id = v.id
       AND v.total = a.valor + v.taxa_servico;
    IF v_gatilho THEN ALTER TABLE public.vendas ENABLE TRIGGER validar_autorizacao_fiado_venda; END IF;
    UPDATE public.caixa_sessoes s SET valor_esperado = a.valor
      FROM public._bloco2_antes a
     WHERE a.tabela = 'caixa_sessoes' AND a.coluna = 'valor_esperado' AND a.id = s.id
       AND s.valor_esperado IS DISTINCT FROM a.valor;
  END IF;
  IF to_regclass('public.venda_pagamentos') IS NOT NULL AND to_regclass('public._bloco2_antes') IS NOT NULL THEN
    CREATE TABLE IF NOT EXISTS public._bloco2_pos_voltar (venda_id uuid PRIMARY KEY);
    ALTER TABLE public._bloco2_pos_voltar ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public._bloco2_pos_voltar FROM PUBLIC, anon, authenticated;
    INSERT INTO public._bloco2_pos_voltar (venda_id)
    SELECT v.id FROM public.vendas v
     WHERE v.taxa_servico > 0 AND v.status IN ('finalizada','cancelada')
       AND (EXISTS (SELECT 1 FROM public.venda_pagamentos p WHERE p.venda_id = v.id)
            OR EXISTS (SELECT 1 FROM public._bloco2_antes a
                        WHERE a.tabela = 'vendas' AND a.id = v.id AND a.coluna = 'total_ja_com_taxa'))
       AND NOT EXISTS (SELECT 1 FROM public._bloco2_antes a
                        WHERE a.tabela = 'vendas' AND a.coluna = 'total' AND a.id = v.id AND v.total = a.valor)
    ON CONFLICT DO NOTHING;
  END IF;
  UPDATE public.cliente_lancamentos SET forma_pagamento = NULL WHERE forma_pagamento = 'sem_forma';
END $voltar$;

-- 3. Políticas criadas ou alteradas pelo bloco.
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.caixa_movimentos;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.caixa_sessoes;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.cliente_lancamentos;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.cortesia_itens;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.cortesias;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.estoque_movimentos;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.venda_itens;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.vendas;

-- 4. Restrições e índices criados ou alterados pelo bloco.
ALTER TABLE public.caixa_autorizacoes DROP CONSTRAINT IF EXISTS caixa_autorizacoes_acao_check;
ALTER TABLE public.caixa_autorizacoes DROP CONSTRAINT IF EXISTS caixa_autorizacoes_motivos_check;
ALTER TABLE public.caixa_autorizacoes DROP CONSTRAINT IF EXISTS caixa_autorizacoes_tipo_check;
ALTER TABLE public.caixa_autorizacoes DROP CONSTRAINT IF EXISTS caixa_autorizacoes_valores_check;
ALTER TABLE public.caixa_movimentos DROP CONSTRAINT IF EXISTS caixa_movimentos_estorno_de_fkey;
ALTER TABLE public.caixa_movimentos DROP CONSTRAINT IF EXISTS caixa_movimentos_forma_check;
ALTER TABLE public.caixa_movimentos DROP CONSTRAINT IF EXISTS caixa_movimentos_tipo_check;
ALTER TABLE public.caixa_movimentos DROP CONSTRAINT IF EXISTS caixa_movimentos_venda_pagamento_id_fkey;
ALTER TABLE public.cliente_lancamentos DROP CONSTRAINT IF EXISTS cliente_lancamentos_cliente_id_fkey;
ALTER TABLE public.cliente_lancamentos DROP CONSTRAINT IF EXISTS cliente_lancamentos_estorno_de_fkey;
ALTER TABLE public.cliente_lancamentos DROP CONSTRAINT IF EXISTS cliente_lancamentos_forma_pagamento_check;
ALTER TABLE public.empresa_config DROP CONSTRAINT IF EXISTS empresa_config_desconto_limite_pct_check;
ALTER TABLE public.estoque_movimentos DROP CONSTRAINT IF EXISTS estoque_movimentos_cortesia_id_fkey;
ALTER TABLE public.estoque_movimentos DROP CONSTRAINT IF EXISTS estoque_movimentos_motivo_check;
ALTER TABLE public.vendas DROP CONSTRAINT IF EXISTS vendas_cancelada_sessao_id_fkey;
DROP INDEX IF EXISTS public.caixa_movimentos_entrega_recebida_unica;
DROP INDEX IF EXISTS public.caixa_movimentos_pagamento_unico_idx;
DROP INDEX IF EXISTS public.caixa_movimentos_venda_idx;
DROP INDEX IF EXISTS public.caixa_sessoes_uma_aberta;
DROP INDEX IF EXISTS public.cliente_lancamentos_chave_unica;
DROP INDEX IF EXISTS public.cliente_lancamentos_estorno_de_idx;
DROP INDEX IF EXISTS public.vendas_cancelada_sessao_idx;

-- 5. Definição de antes das funções redefinidas ou trocadas de assinatura pelo bloco.
CREATE OR REPLACE FUNCTION public.abrir_caixa(_valor_abertura numeric, _observacoes text DEFAULT NULL::text, _deposito_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
END; $function$;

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

CREATE OR REPLACE FUNCTION public.caixa_registro_versao(_tipo text, _id uuid, _deposito_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT md5(CASE WHEN _tipo='venda' THEN
 (SELECT (to_jsonb(v)::text || COALESCE((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id)::text FROM public.venda_itens i WHERE i.venda_id=v.id),'[]')) FROM public.vendas v WHERE v.id=_id AND v.deposito_id=_deposito_id)
 ELSE (SELECT to_jsonb(m)::text FROM public.caixa_movimentos m WHERE m.id=_id AND m.deposito_id=_deposito_id) END);
$function$;

CREATE OR REPLACE FUNCTION public.caixa_responsaveis(_deposito_id uuid)
 RETURNS TABLE(id uuid, nome text, cargo text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.cancelar_venda(_venda_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
END; $function$;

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
END; $function$;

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
END; $function$;

CREATE OR REPLACE FUNCTION public.produtos_importar(_deposito_id uuid, _itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  it jsonb; i int := 0; v_cod text; v_cat uuid; v_prefixo smallint; v_seq int; v_id uuid;
  v_tag text; v_tag_id uuid; v_keep uuid[] := '{}'; v_excl int; v_inat int; v_ins int := 0; v_upd int := 0;
  v_cat_nome text;
BEGIN
  IF NOT (public.is_admin_or_manager(auth.uid()) OR public.is_super_admin(auth.uid())) THEN
    RAISE EXCEPTION 'Apenas Master, Diretor ou Gerente podem importar a lista de produtos.';
  END IF;
  PERFORM public.exigir_deposito_ativo(_deposito_id);
  IF jsonb_typeof(_itens) <> 'array' OR jsonb_array_length(_itens) = 0 THEN
    RAISE EXCEPTION 'A planilha não tem produtos.';
  END IF;
  PERFORM 1 FROM public.produtos WHERE deposito_id = _deposito_id FOR UPDATE;

  FOR it IN SELECT * FROM jsonb_array_elements(_itens) LOOP
    i := i + 1;
    IF coalesce(trim(it->>'descricao'),'') = '' THEN RAISE EXCEPTION 'Linha %: informe a Descrição.', i + 1; END IF;
    v_cat := NULL; v_cat_nome := nullif(trim(it->>'categoria'),'');
    IF v_cat_nome IS NOT NULL THEN
      SELECT id, prefixo INTO v_cat, v_prefixo FROM public.categorias
        WHERE deposito_id = _deposito_id AND lower(nome) = lower(v_cat_nome) LIMIT 1;
      IF v_cat IS NULL THEN RAISE EXCEPTION 'Linha %: categoria "%" não cadastrada.', i + 1, v_cat_nome; END IF;
    END IF;
    v_cod := nullif(trim(it->>'codigo'),'');
    IF v_cod IS NULL THEN
      IF v_cat IS NULL THEN RAISE EXCEPTION 'Linha %: informe o Código ou a Categoria para gerar o código.', i + 1; END IF;
      v_seq := 1;
      LOOP
        v_cod := lpad(v_prefixo::text,2,'0') || lpad(v_seq::text,2,'0');
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.produtos WHERE deposito_id=_deposito_id AND codigo=v_cod AND NOT (id = ANY(v_keep) IS FALSE AND false))
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_itens) x WHERE trim(x->>'codigo') = v_cod);
        v_seq := v_seq + 1;
        IF v_seq > 99 THEN RAISE EXCEPTION 'Linha %: limite de 99 códigos na categoria atingido.', i + 1; END IF;
      END LOOP;
    END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(_itens) x WHERE trim(x->>'codigo') = v_cod) > 1 THEN
      RAISE EXCEPTION 'Código % repetido na planilha.', v_cod;
    END IF;
    SELECT id INTO v_id FROM public.produtos WHERE deposito_id=_deposito_id AND codigo=v_cod;
    IF v_id IS NOT NULL THEN
      UPDATE public.produtos SET descricao=trim(it->>'descricao'), categoria_id=v_cat, categoria=v_cat_nome, subcategoria_id=NULL,
        preco_custo=coalesce((it->>'custo')::numeric,0), preco_venda=coalesce((it->>'venda_deposito')::numeric,0),
        preco_loja=coalesce((it->>'venda_loja')::numeric,0), estoque_atual=coalesce((it->>'estoque')::numeric,0), ativo=true
        WHERE id=v_id;
      v_upd := v_upd + 1;
    ELSE
      INSERT INTO public.produtos(deposito_id, codigo, descricao, categoria_id, categoria, unidade, preco_custo, preco_venda, preco_loja, estoque_atual, mostrar_app, mostrar_cardapio)
      VALUES (_deposito_id, v_cod, trim(it->>'descricao'), v_cat, v_cat_nome, 'UN', coalesce((it->>'custo')::numeric,0),
        coalesce((it->>'venda_deposito')::numeric,0), coalesce((it->>'venda_loja')::numeric,0), coalesce((it->>'estoque')::numeric,0), true, true)
      RETURNING id INTO v_id;
      v_ins := v_ins + 1;
    END IF;
    v_keep := v_keep || v_id;
    DELETE FROM public.produto_tags WHERE produto_id = v_id;
    FOR v_tag IN SELECT DISTINCT trim(t) FROM regexp_split_to_table(coalesce(it->>'tags',''), '[;,]') t WHERE trim(t) <> '' LOOP
      SELECT id INTO v_tag_id FROM public.tags WHERE deposito_id=_deposito_id AND lower(nome)=lower(v_tag) LIMIT 1;
      IF v_tag_id IS NULL THEN RAISE EXCEPTION 'Linha %: tag "%" não cadastrada.', i + 1, v_tag; END IF;
      INSERT INTO public.produto_tags(produto_id, tag_id, deposito_id) VALUES (v_id, v_tag_id, _deposito_id) ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;

  -- Produtos fora da planilha: excluídos; os que têm vendas/movimentos ficam inativos para preservar o histórico.
  DELETE FROM public.produtos p WHERE p.deposito_id=_deposito_id AND NOT (p.id = ANY(v_keep))
    AND NOT EXISTS (SELECT 1 FROM public.venda_itens WHERE produto_id=p.id)
    AND NOT EXISTS (SELECT 1 FROM public.estoque_movimentos WHERE produto_id=p.id)
    AND NOT EXISTS (SELECT 1 FROM public.cortesia_itens WHERE produto_id=p.id);
  GET DIAGNOSTICS v_excl = ROW_COUNT;
  DELETE FROM public.produto_tags WHERE deposito_id=_deposito_id AND NOT (produto_id = ANY(v_keep));
  UPDATE public.produtos SET ativo=false, mostrar_app=false, mostrar_cardapio=false
    WHERE deposito_id=_deposito_id AND NOT (id = ANY(v_keep));
  GET DIAGNOSTICS v_inat = ROW_COUNT;

  PERFORM public.registrar_auditoria(_deposito_id, auth.uid(), 'importar', 'produtos', 'Importação da lista de produtos', NULL, NULL,
    jsonb_build_object('incluidos', v_ins, 'atualizados', v_upd, 'excluidos', v_excl, 'inativados', v_inat));
  RETURN jsonb_build_object('incluidos', v_ins, 'atualizados', v_upd, 'excluidos', v_excl, 'inativados', v_inat);
END; $function$;

CREATE OR REPLACE FUNCTION public.registrar_pagamento_fiado(_cliente_id uuid, _valor numeric, _forma_pagamento text, _descricao text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.validar_autorizacao_debito_fiado()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
 IF NEW.tipo='debito' THEN
  IF TG_OP='UPDATE' AND OLD.tipo='debito' AND OLD.cliente_id IS NOT DISTINCT FROM NEW.cliente_id AND OLD.deposito_id IS NOT DISTINCT FROM NEW.deposito_id AND NEW.valor<=OLD.valor THEN RETURN NEW; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.clientes WHERE id=NEW.cliente_id AND deposito_id=NEW.deposito_id AND pode_comprar_fiado) THEN RAISE EXCEPTION 'Este cliente não está autorizado a comprar fiado.'; END IF;
 END IF;
 RETURN NEW;
END; $function$;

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

CREATE OR REPLACE FUNCTION public.vincular_pedido_app(_pedido uuid, _venda uuid, _endereco jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
END; $function$;


-- 6. Funções novas do bloco (inclusive bloco2_migrar_* e as assinaturas novas).
DROP FUNCTION IF EXISTS public.autorizacao_consumir(text,uuid,uuid,text,uuid,text,text[]);
DROP FUNCTION IF EXISTS public.bloco2_migrar_caixas();
DROP FUNCTION IF EXISTS public.bloco2_migrar_fiado();
DROP FUNCTION IF EXISTS public.bloco2_migrar_pagamentos();
DROP FUNCTION IF EXISTS public.caixa_calcular(uuid);
DROP FUNCTION IF EXISTS public.caixa_lancar_entregas_recebidas(uuid);
DROP FUNCTION IF EXISTS public.caixa_movimentar(text,numeric,text);
DROP FUNCTION IF EXISTS public.caixa_na_rua_anteriores();
DROP FUNCTION IF EXISTS public.caixa_resumo(uuid);
DROP FUNCTION IF EXISTS public.cancelar_venda(uuid,text,text);
DROP FUNCTION IF EXISTS public.cliente_saldo_fiado(uuid);
DROP FUNCTION IF EXISTS public.cortesia_excluir(uuid);
DROP FUNCTION IF EXISTS public.cortesia_salvar(uuid,text,uuid,text,jsonb);
DROP FUNCTION IF EXISTS public.estoque_ajustar(uuid,numeric,text,text);
DROP FUNCTION IF EXISTS public.estoque_mover(uuid,numeric,text,text,uuid,uuid,uuid);
DROP FUNCTION IF EXISTS public.fechar_caixa(uuid,numeric,text,text);
DROP FUNCTION IF EXISTS public.finalizar_venda(uuid,jsonb,numeric,numeric,boolean,text);
DROP FUNCTION IF EXISTS public.registrar_pagamento_fiado(uuid,numeric,text,uuid,text);
DROP FUNCTION IF EXISTS public.relatorio_vendas_periodo(date,date);
DROP FUNCTION IF EXISTS public.sou_responsavel(uuid,uuid);
DROP FUNCTION IF EXISTS public.tg_entrega_cancelada_fixa();
DROP FUNCTION IF EXISTS public.tg_entrega_dinheiro_recebido();
DROP FUNCTION IF EXISTS public.tg_entrega_endereco_mudou();
DROP FUNCTION IF EXISTS public.tg_entrega_entregue_fixa();
DROP FUNCTION IF EXISTS public.tg_produtos_estoque_inicial();
DROP FUNCTION IF EXISTS public.tg_produtos_estoque_protegido();
DROP FUNCTION IF EXISTS public.tg_vendas_taxa_calculada_protegida();
DROP FUNCTION IF EXISTS public.venda_aberta_travar(uuid);
DROP FUNCTION IF EXISTS public.venda_atualizar(uuid,jsonb);
DROP FUNCTION IF EXISTS public.venda_calcular(uuid,jsonb,numeric,numeric,boolean,uuid);
DROP FUNCTION IF EXISTS public.venda_conferir_finalizacao(uuid,jsonb,numeric,numeric,boolean);
DROP FUNCTION IF EXISTS public.venda_criar(text,uuid,integer,numeric);
DROP FUNCTION IF EXISTS public.venda_descartar_rascunho(uuid);
DROP FUNCTION IF EXISTS public.venda_dinheiro_na_rua(uuid);
DROP FUNCTION IF EXISTS public.venda_estornar(uuid,uuid,uuid,text,text,boolean);
DROP FUNCTION IF EXISTS public.venda_estorno_na_rua(uuid);
DROP FUNCTION IF EXISTS public.venda_gravar_taxa_calculada(uuid,numeric,boolean);
DROP FUNCTION IF EXISTS public.venda_item_adicionar(uuid,uuid,text,numeric);
DROP FUNCTION IF EXISTS public.venda_item_quantidade(uuid,numeric);
DROP FUNCTION IF EXISTS public.venda_item_remover(uuid);
DROP FUNCTION IF EXISTS public.venda_lancar(uuid,uuid,uuid,jsonb);
DROP FUNCTION IF EXISTS public.venda_tem_lancamentos(uuid);

-- 7. Colunas e tabelas novas do bloco.
ALTER TABLE public.caixa_autorizacoes DROP COLUMN IF EXISTS valores;
ALTER TABLE public.caixa_autorizacoes DROP COLUMN IF EXISTS motivos;
ALTER TABLE public.caixa_movimentos DROP COLUMN IF EXISTS estorno_de;
ALTER TABLE public.caixa_movimentos DROP COLUMN IF EXISTS venda_pagamento_id;
ALTER TABLE public.caixa_movimentos DROP COLUMN IF EXISTS na_rua;
ALTER TABLE public.caixa_movimentos DROP COLUMN IF EXISTS forma;
ALTER TABLE public.caixa_sessoes DROP COLUMN IF EXISTS resumo;
ALTER TABLE public.cliente_lancamentos DROP COLUMN IF EXISTS estorno_de;
ALTER TABLE public.cliente_lancamentos DROP COLUMN IF EXISTS chave;
ALTER TABLE public.empresa_config DROP COLUMN IF EXISTS desconto_limite_pct;
ALTER TABLE public.estoque_movimentos DROP COLUMN IF EXISTS cortesia_id;
ALTER TABLE public.estoque_movimentos DROP COLUMN IF EXISTS motivo;
ALTER TABLE public.vendas DROP COLUMN IF EXISTS cancelada_sessao_id;
ALTER TABLE public.vendas DROP COLUMN IF EXISTS cancelada_em;
ALTER TABLE public.vendas DROP COLUMN IF EXISTS taxa_calculada_em;
ALTER TABLE public.vendas DROP COLUMN IF EXISTS taxa_entrega_calculada;
ALTER TABLE public.vendas DROP COLUMN IF EXISTS total_original;
DROP TABLE IF EXISTS public._bloco2_antes;
DROP TABLE IF EXISTS public.venda_pagamentos;

-- 8. Restrições e índices de antes.
ALTER TABLE public.caixa_movimentos DROP CONSTRAINT IF EXISTS caixa_movimentos_tipo_check;
DO $voltar$
BEGIN
  EXECUTE 'ALTER TABLE public.caixa_movimentos ADD CONSTRAINT caixa_movimentos_tipo_check CHECK ((tipo = ANY (ARRAY[''entrada''::text, ''saida''::text, ''sangria''::text, ''suprimento''::text, ''venda''::text])))';
EXCEPTION WHEN check_violation THEN
  EXECUTE 'ALTER TABLE public.caixa_movimentos ADD CONSTRAINT caixa_movimentos_tipo_check CHECK ((tipo = ANY (ARRAY[''entrada''::text, ''saida''::text, ''sangria''::text, ''suprimento''::text, ''venda''::text]))) NOT VALID';
  RAISE WARNING 'Restrição caixa_movimentos_tipo_check devolvida como NOT VALID: há linhas gravadas com o bloco no ar fora da regra antiga.';
END $voltar$;
ALTER TABLE public.cliente_lancamentos DROP CONSTRAINT IF EXISTS cliente_lancamentos_cliente_id_fkey;
ALTER TABLE public.cliente_lancamentos ADD CONSTRAINT cliente_lancamentos_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE;
-- caixa_movimentos_venda_unica_idx (0029, um movimento por venda) NÃO volta: vendas pagas em partes têm um movimento por parte.

-- 9. Gatilhos de antes.
DROP TRIGGER IF EXISTS trg_dep_caixa_mov ON public.caixa_movimentos;
CREATE TRIGGER trg_dep_caixa_mov BEFORE INSERT OR UPDATE ON public.caixa_movimentos FOR EACH ROW EXECUTE FUNCTION tg_mesmo_deposito('sessao_id', 'caixa_sessoes', 'venda_id', 'vendas');
DROP TRIGGER IF EXISTS trg_dep_cli_lanc ON public.cliente_lancamentos;
CREATE TRIGGER trg_dep_cli_lanc BEFORE INSERT OR UPDATE ON public.cliente_lancamentos FOR EACH ROW EXECUTE FUNCTION tg_mesmo_deposito('cliente_id', 'clientes', 'venda_id', 'vendas');
DROP TRIGGER IF EXISTS trg_dep_estoque_mov ON public.estoque_movimentos;
CREATE TRIGGER trg_dep_estoque_mov BEFORE INSERT OR UPDATE ON public.estoque_movimentos FOR EACH ROW EXECUTE FUNCTION tg_mesmo_deposito('produto_id', 'produtos', 'venda_id', 'vendas');
DROP TRIGGER IF EXISTS trg_dep_vendas ON public.vendas;
CREATE TRIGGER trg_dep_vendas BEFORE INSERT OR UPDATE ON public.vendas FOR EACH ROW EXECUTE FUNCTION tg_mesmo_deposito('cliente_id', 'clientes', 'sessao_caixa_id', 'caixa_sessoes');

-- 10. Políticas de antes (exatamente como eram).
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.caixa_movimentos;
CREATE POLICY "Equipe opera a loja ativa" ON public.caixa_movimentos AS PERMISSIVE FOR ALL TO authenticated USING (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe))) WITH CHECK (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe)));
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.caixa_sessoes;
CREATE POLICY "Equipe opera a loja ativa" ON public.caixa_sessoes AS PERMISSIVE FOR ALL TO authenticated USING (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe))) WITH CHECK (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe)));
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.cliente_lancamentos;
CREATE POLICY "Equipe opera a loja ativa" ON public.cliente_lancamentos AS PERMISSIVE FOR ALL TO authenticated USING (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe))) WITH CHECK (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe)));
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.cortesia_itens;
CREATE POLICY "Equipe opera a loja ativa" ON public.cortesia_itens AS PERMISSIVE FOR ALL TO authenticated USING (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe))) WITH CHECK (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe)));
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.cortesias;
CREATE POLICY "Equipe opera a loja ativa" ON public.cortesias AS PERMISSIVE FOR ALL TO authenticated USING (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe))) WITH CHECK (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe)));
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.estoque_movimentos;
CREATE POLICY "Equipe opera a loja ativa" ON public.estoque_movimentos AS PERMISSIVE FOR ALL TO authenticated USING (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe))) WITH CHECK (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe)));
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.venda_itens;
CREATE POLICY "Equipe opera a loja ativa" ON public.venda_itens AS PERMISSIVE FOR ALL TO authenticated USING (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe))) WITH CHECK (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe)));
DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.vendas;
CREATE POLICY "Equipe opera a loja ativa" ON public.vendas AS PERMISSIVE FOR ALL TO authenticated USING (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe))) WITH CHECK (((deposito_id = ( SELECT deposito_ativo(( SELECT auth.uid() AS uid)) AS deposito_ativo)) AND ( SELECT sou_equipe() AS sou_equipe)));

-- 11. RLS, grants de tabela, de coluna e de função de antes.
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.caixa_movimentos TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.caixa_movimentos TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.caixa_sessoes TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.caixa_sessoes TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.cliente_lancamentos TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.cliente_lancamentos TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.cortesia_itens TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.cortesia_itens TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.cortesias TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.cortesias TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.estoque_movimentos TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.estoque_movimentos TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.venda_itens TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.venda_itens TO authenticated;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.vendas TO anon;
GRANT DELETE, INSERT, TRUNCATE, UPDATE ON public.vendas TO authenticated;
REVOKE ALL ON FUNCTION public.cancelar_venda(uuid) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.cancelar_venda(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fechar_caixa(uuid,numeric,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.fechar_caixa(uuid,numeric,text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.finalizar_venda(uuid,text,numeric,numeric) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.finalizar_venda(uuid,text,numeric,numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.registrar_pagamento_fiado(uuid,numeric,text,text) FROM PUBLIC, anon, authenticated, service_role; GRANT EXECUTE ON FUNCTION public.registrar_pagamento_fiado(uuid,numeric,text,text) TO authenticated, service_role;

-- 13. Histórico do drizzle (só existe se o Lovable o usa): sem as linhas do bloco.
DO $voltar$
BEGIN
  IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
    DELETE FROM drizzle.__drizzle_migrations
     WHERE created_at IN (1797191000000, 1797191100000, 1797191200000, 1797191300000,
                          1797191400000, 1797191500000, 1797191600000, 1797191700000);
  END IF;
END $voltar$;

COMMIT;
