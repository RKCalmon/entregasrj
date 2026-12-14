-- Bloco 2, Task 6: caixa no banco. Um caixa aberto por loja; abrir, fechar, sangria e
-- suprimento por função; o resumo do caixa é calculado no banco (caixa_calcular) e congelado em
-- caixa_sessoes.resumo no fechamento. O dinheiro de entrega ainda na rua não entra no esperado
-- na gaveta e bloqueia o fechamento (o gerente libera numa emergência); quando a entrega é
-- concluída, o dinheiro entra no caixa aberto (ou no próximo que abrir) como entrega_recebida.
-- Idempotente.

-- 1) Um caixa aberto por loja. Antes, para se já houver dois abertos na mesma loja.
DO $$
DECLARE v_dep uuid;
BEGIN
  SELECT deposito_id INTO v_dep FROM public.caixa_sessoes
   WHERE status = 'aberta' GROUP BY deposito_id HAVING count(*) > 1 ORDER BY deposito_id LIMIT 1;
  IF v_dep IS NOT NULL THEN
    RAISE EXCEPTION 'Há mais de um caixa aberto na loja %: feche um antes de aplicar.', v_dep;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS caixa_sessoes_uma_aberta ON public.caixa_sessoes (deposito_id) WHERE status = 'aberta';

-- 2) Colunas novas: o resumo congelado no fechamento e o cancelamento da venda (gravado na
--    Task 9, lido pelo resumo).
ALTER TABLE public.caixa_sessoes ADD COLUMN IF NOT EXISTS resumo jsonb;
ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS cancelada_em timestamptz;
ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS cancelada_sessao_id uuid REFERENCES public.caixa_sessoes(id);
CREATE INDEX IF NOT EXISTS vendas_cancelada_sessao_idx ON public.vendas (cancelada_sessao_id);
DROP TRIGGER IF EXISTS trg_dep_vendas ON public.vendas;
CREATE TRIGGER trg_dep_vendas BEFORE INSERT OR UPDATE ON public.vendas
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('cliente_id', 'clientes', 'sessao_caixa_id', 'caixa_sessoes',
                                                         'cancelada_sessao_id', 'caixa_sessoes');

-- 3) Uma entrega_recebida por venda: o dinheiro da entrega entra no caixa uma vez só.
CREATE UNIQUE INDEX IF NOT EXISTS caixa_movimentos_entrega_recebida_unica
  ON public.caixa_movimentos (venda_id) WHERE tipo = 'entrega_recebida';

-- 4) Dinheiro de entrega na rua: entrega cancelada também não está na rua (a entregue já não
--    estava). Continua o único predicado do SQL; quem olha forma e estorno é o chamador.
CREATE OR REPLACE FUNCTION public.venda_dinheiro_na_rua(_venda uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.vendas v
      JOIN public.entregas e ON e.venda_id = v.id
     WHERE v.id = _venda AND v.tipo = 'entrega' AND e.status NOT IN ('entregue', 'cancelada'))
$$;
REVOKE ALL ON FUNCTION public.venda_dinheiro_na_rua(uuid) FROM PUBLIC, anon, authenticated;

-- 4b) Interna: a venda já teve lançamento (pagamento, movimento de caixa ou fiado). Aberta com
--     lançamento é venda reaberta (Voltar ou correção "reabrir"): não some no fechamento e o
--     bloqueia até ser finalizada ou cancelada com o gerente.
CREATE OR REPLACE FUNCTION public.venda_tem_lancamentos(_venda uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.venda_pagamentos WHERE venda_id = _venda)
      OR EXISTS (SELECT 1 FROM public.caixa_movimentos WHERE venda_id = _venda)
      OR EXISTS (SELECT 1 FROM public.cliente_lancamentos WHERE venda_id = _venda)
$$;
REVOKE ALL ON FUNCTION public.venda_tem_lancamentos(uuid) FROM PUBLIC, anon, authenticated;

-- 5) Interna: as contas do caixa, sempre ao vivo. Os movimentos antigos sem forma (gravados
--    pelos caminhos que mudam nas Tasks 8 e 9) recebem a forma pela mesma regra do backfill da
--    0059; "sem_forma" não entra em conta nenhuma.
CREATE OR REPLACE FUNCTION public.caixa_calcular(_sessao uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  s public.caixa_sessoes%rowtype;
  d jsonb; pf jsonb; est jsonb; fr jsonb; rua jsonb; cmd jsonb; reab jsonb; outros jsonb;
  v_esperado numeric(12,2);
  v_rua_total numeric(12,2);
BEGIN
  SELECT * INTO s FROM public.caixa_sessoes WHERE id = _sessao;
  IF NOT FOUND THEN RAISE EXCEPTION 'Caixa não encontrado.'; END IF;

  -- Movimentos da sessão com a forma efetiva, o sinal do original (no estorno) e a sessão da venda.
  WITH m AS (
    SELECT mv.tipo, mv.valor, mv.na_rua, mv.cliente_lancamento_id,
           CASE
             WHEN mv.forma IS NOT NULL THEN mv.forma
             WHEN mv.tipo = 'venda' THEN
               COALESCE(CASE WHEN v.forma_pagamento IN ('dinheiro','pix','debito','credito') THEN v.forma_pagamento END, 'sem_forma')
             WHEN mv.tipo = 'entrada' AND mv.cliente_lancamento_id IS NOT NULL THEN
               COALESCE((SELECT CASE WHEN l.forma_pagamento IN ('dinheiro','pix','debito','credito') THEN l.forma_pagamento END
                           FROM public.cliente_lancamentos l WHERE l.id = mv.cliente_lancamento_id), 'sem_forma')
             ELSE 'dinheiro' END AS forma,
           v.sessao_caixa_id AS venda_sessao,
           o.tipo AS orig_tipo, o.sessao_id AS orig_sessao,
           CASE WHEN o.tipo IN ('sangria','saida') THEN -1 ELSE 1 END AS sinal
      FROM public.caixa_movimentos mv
      LEFT JOIN public.vendas v ON v.id = mv.venda_id
      LEFT JOIN public.caixa_movimentos o ON o.id = mv.estorno_de
     WHERE mv.sessao_id = s.id
  )
  SELECT
    jsonb_build_object(
      'vendas', (COALESCE(sum(valor) FILTER (WHERE tipo = 'venda' AND forma = 'dinheiro' AND NOT na_rua), 0)
                + COALESCE(sum(valor) FILTER (WHERE tipo = 'entrega_recebida' AND forma = 'dinheiro'
                                                AND venda_sessao IS NOT DISTINCT FROM s.id), 0))::numeric(12,2),
      'entregas_caixa_anterior', COALESCE(sum(valor) FILTER (WHERE tipo = 'entrega_recebida' AND forma = 'dinheiro'
                                                               AND venda_sessao IS DISTINCT FROM s.id), 0)::numeric(12,2),
      'suprimentos', COALESCE(sum(valor) FILTER (WHERE tipo = 'suprimento' AND forma = 'dinheiro'), 0)::numeric(12,2),
      'fiado_recebido', COALESCE(sum(valor) FILTER (WHERE tipo = 'entrada' AND forma = 'dinheiro'
                                                      AND cliente_lancamento_id IS NOT NULL), 0)::numeric(12,2),
      'entradas_outras', COALESCE(sum(valor) FILTER (WHERE tipo = 'entrada' AND forma = 'dinheiro'
                                                       AND cliente_lancamento_id IS NULL), 0)::numeric(12,2),
      'sangrias', COALESCE(sum(valor) FILTER (WHERE tipo = 'sangria' AND forma = 'dinheiro'), 0)::numeric(12,2),
      'saidas', COALESCE(sum(valor) FILTER (WHERE tipo = 'saida' AND forma = 'dinheiro'), 0)::numeric(12,2),
      'estornos', COALESCE(sum(sinal * valor) FILTER (WHERE tipo = 'estorno' AND forma = 'dinheiro' AND NOT na_rua), 0)::numeric(12,2)),
    jsonb_build_object(
      'dinheiro', (COALESCE(sum(valor) FILTER (WHERE tipo = 'venda' AND forma = 'dinheiro'), 0)
                  - COALESCE(sum(valor) FILTER (WHERE tipo = 'estorno' AND forma = 'dinheiro' AND orig_tipo = 'venda' AND orig_sessao = s.id), 0))::numeric(12,2),
      'pix', (COALESCE(sum(valor) FILTER (WHERE tipo = 'venda' AND forma = 'pix'), 0)
             - COALESCE(sum(valor) FILTER (WHERE tipo = 'estorno' AND forma = 'pix' AND orig_tipo = 'venda' AND orig_sessao = s.id), 0))::numeric(12,2),
      'debito', (COALESCE(sum(valor) FILTER (WHERE tipo = 'venda' AND forma = 'debito'), 0)
                - COALESCE(sum(valor) FILTER (WHERE tipo = 'estorno' AND forma = 'debito' AND orig_tipo = 'venda' AND orig_sessao = s.id), 0))::numeric(12,2),
      'credito', (COALESCE(sum(valor) FILTER (WHERE tipo = 'venda' AND forma = 'credito'), 0)
                 - COALESCE(sum(valor) FILTER (WHERE tipo = 'estorno' AND forma = 'credito' AND orig_tipo = 'venda' AND orig_sessao = s.id), 0))::numeric(12,2)),
    jsonb_build_object(
      'dinheiro', COALESCE(sum(sinal * valor) FILTER (WHERE tipo = 'estorno' AND forma = 'dinheiro'), 0)::numeric(12,2),
      'pix', COALESCE(sum(sinal * valor) FILTER (WHERE tipo = 'estorno' AND forma = 'pix'), 0)::numeric(12,2),
      'debito', COALESCE(sum(sinal * valor) FILTER (WHERE tipo = 'estorno' AND forma = 'debito'), 0)::numeric(12,2),
      'credito', COALESCE(sum(sinal * valor) FILTER (WHERE tipo = 'estorno' AND forma = 'credito'), 0)::numeric(12,2),
      'de_outros_caixas', COALESCE(sum(sinal * valor) FILTER (WHERE tipo = 'estorno' AND forma <> 'sem_forma'
                                                               AND orig_sessao IS DISTINCT FROM s.id), 0)::numeric(12,2)),
    jsonb_build_object(
      'dinheiro', COALESCE(sum(valor) FILTER (WHERE tipo = 'entrada' AND cliente_lancamento_id IS NOT NULL AND forma = 'dinheiro'), 0)::numeric(12,2),
      'pix', COALESCE(sum(valor) FILTER (WHERE tipo = 'entrada' AND cliente_lancamento_id IS NOT NULL AND forma = 'pix'), 0)::numeric(12,2),
      'debito', COALESCE(sum(valor) FILTER (WHERE tipo = 'entrada' AND cliente_lancamento_id IS NOT NULL AND forma = 'debito'), 0)::numeric(12,2),
      'credito', COALESCE(sum(valor) FILTER (WHERE tipo = 'entrada' AND cliente_lancamento_id IS NOT NULL AND forma = 'credito'), 0)::numeric(12,2))
    INTO d, pf, est, fr
    FROM m;

  -- Fiado das vendas da sessão (partes não estornadas).
  pf := pf || jsonb_build_object('fiado',
    (SELECT COALESCE(sum(p.valor), 0)::numeric(12,2)
       FROM public.venda_pagamentos p JOIN public.vendas v ON v.id = p.venda_id
      WHERE v.sessao_caixa_id = s.id AND p.forma = 'fiado' AND p.estornado_em IS NULL));

  v_esperado := (s.valor_abertura + (d->>'vendas')::numeric + (d->>'entregas_caixa_anterior')::numeric
                 + (d->>'suprimentos')::numeric + (d->>'fiado_recebido')::numeric + (d->>'entradas_outras')::numeric
                 - (d->>'sangrias')::numeric - (d->>'saidas')::numeric - (d->>'estornos')::numeric)::numeric(12,2);

  -- Dinheiro de entrega ainda na rua: as partes em dinheiro marcadas na rua, não estornadas, de
  -- vendas cuja entrega ainda não foi concluída nem cancelada (lido agora, pelo predicado único).
  SELECT COALESCE(jsonb_agg(jsonb_build_object('venda_id', v.id, 'numero', v.numero, 'entregador', f.nome,
                                               'valor', x.valor, 'status', e.status) ORDER BY v.numero, v.id), '[]'::jsonb),
         COALESCE(sum(x.valor), 0)::numeric(12,2)
    INTO rua, v_rua_total
    FROM public.vendas v
    JOIN public.entregas e ON e.venda_id = v.id
    LEFT JOIN public.funcionarios f ON f.id = e.entregador_id
    JOIN LATERAL (
      SELECT sum(mv.valor)::numeric(12,2) AS valor FROM public.caixa_movimentos mv
       WHERE mv.venda_id = v.id AND mv.tipo = 'venda' AND mv.forma = 'dinheiro' AND mv.na_rua
         AND NOT EXISTS (SELECT 1 FROM public.caixa_movimentos es WHERE es.estorno_de = mv.id)) x ON x.valor > 0
   WHERE v.sessao_caixa_id = s.id AND v.deposito_id = s.deposito_id AND v.status = 'finalizada'
     AND public.venda_dinheiro_na_rua(v.id);

  -- Comandas abertas (balcão ou mesa com item) e vendas reabertas (aberta com lançamento já
  -- feito: Voltar ou correção "reabrir", de qualquer tipo, com ou sem item), só enquanto o caixa
  -- está aberto. As duas bloqueiam o fechamento; a reaberta só aparece na sua lista.
  IF s.status = 'aberta' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('venda_id', v.id, 'numero', v.numero, 'mesa_numero', v.mesa_numero,
                                                 'total', t.total) ORDER BY v.numero, v.id), '[]'::jsonb)
      INTO cmd
      FROM public.vendas v
      JOIN LATERAL (SELECT count(*) AS n, round(COALESCE(sum(i.quantidade * i.preco_unitario), 0), 2)::numeric(12,2) AS total
                      FROM public.venda_itens i WHERE i.venda_id = v.id) t ON t.n > 0
     WHERE v.deposito_id = s.deposito_id AND v.status = 'aberta' AND v.tipo IN ('balcao', 'mesa')
       AND NOT public.venda_tem_lancamentos(v.id);
    SELECT COALESCE(jsonb_agg(jsonb_build_object('venda_id', v.id, 'numero', v.numero, 'tipo', v.tipo,
                                                 'mesa_numero', v.mesa_numero, 'total', t.total,
                                                 'total_original', v.total_original) ORDER BY v.numero, v.id), '[]'::jsonb)
      INTO reab
      FROM public.vendas v
      CROSS JOIN LATERAL (SELECT round(COALESCE(sum(i.quantidade * i.preco_unitario), 0), 2)::numeric(12,2) AS total
                            FROM public.venda_itens i WHERE i.venda_id = v.id) t
     WHERE v.deposito_id = s.deposito_id AND v.status = 'aberta' AND public.venda_tem_lancamentos(v.id);
  ELSE
    cmd := '[]'::jsonb;
    reab := '[]'::jsonb;
  END IF;

  SELECT jsonb_build_object(
           'taxa_servico', COALESCE(sum(v.taxa_servico) FILTER (WHERE v.status = 'finalizada'), 0)::numeric(12,2),
           'taxa_entrega', COALESCE(sum(v.taxa_entrega) FILTER (WHERE v.status = 'finalizada'), 0)::numeric(12,2),
           'qtd_vendas', count(*) FILTER (WHERE v.status = 'finalizada'))
    INTO outros
    FROM public.vendas v WHERE v.sessao_caixa_id = s.id;

  RETURN jsonb_build_object(
    'sessao_id', s.id, 'status', s.status, 'aberto_em', s.aberto_em, 'fechado_em', s.fechado_em,
    'numero_dia', s.numero_dia, 'abertura', s.valor_abertura,
    'dinheiro', d,
    'esperado_gaveta', v_esperado,
    'contado', s.valor_fechamento,
    'diferenca', CASE WHEN s.valor_fechamento IS NULL THEN NULL ELSE (s.valor_fechamento - v_esperado)::numeric(12,2) END,
    'na_rua', jsonb_build_object('total', v_rua_total, 'entregas', rua),
    'por_forma', pf, 'estornos', est, 'fiado_recebido', fr,
    'taxa_servico', outros->'taxa_servico', 'taxa_entrega', outros->'taxa_entrega',
    'qtd_vendas', outros->'qtd_vendas',
    'qtd_cancelamentos', (SELECT count(*) FROM public.vendas v WHERE v.cancelada_sessao_id = s.id),
    'qtd_cortesias', (SELECT count(*) FROM public.cortesias c WHERE c.sessao_caixa_id = s.id),
    'comandas_abertas', cmd, 'vendas_reabertas', reab);
END;
$$;
REVOKE ALL ON FUNCTION public.caixa_calcular(uuid) FROM PUBLIC, anon, authenticated;

-- 6) Interna: grava em _sessao (aberta) o dinheiro das entregas já concluídas que ainda não
--    entrou em caixa nenhum. Uma entrega_recebida por venda (índice único). Devolve quantas gravou.
CREATE OR REPLACE FUNCTION public.caixa_lancar_entregas_recebidas(_sessao uuid)
RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_dep uuid;
  n int;
BEGIN
  SELECT deposito_id INTO v_dep FROM public.caixa_sessoes WHERE id = _sessao AND status = 'aberta';
  IF v_dep IS NULL THEN RETURN 0; END IF;
  INSERT INTO public.caixa_movimentos (sessao_id, tipo, forma, valor, descricao, venda_id, created_by, deposito_id)
  SELECT _sessao, 'entrega_recebida', 'dinheiro', x.valor, 'Entrega da venda #' || v.numero || ' recebida', v.id,
         auth.uid(), v.deposito_id
    FROM public.vendas v
    JOIN public.entregas e ON e.venda_id = v.id AND e.status = 'entregue'
    JOIN LATERAL (
      SELECT sum(mv.valor)::numeric(12,2) AS valor FROM public.caixa_movimentos mv
       WHERE mv.venda_id = v.id AND mv.tipo = 'venda' AND mv.forma = 'dinheiro' AND mv.na_rua
         AND NOT EXISTS (SELECT 1 FROM public.caixa_movimentos es WHERE es.estorno_de = mv.id)) x ON x.valor > 0
   WHERE v.deposito_id = v_dep AND v.status = 'finalizada'
     AND NOT EXISTS (SELECT 1 FROM public.caixa_movimentos r WHERE r.venda_id = v.id AND r.tipo = 'entrega_recebida')
   ORDER BY v.numero
  ON CONFLICT (venda_id) WHERE tipo = 'entrega_recebida' DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.caixa_lancar_entregas_recebidas(uuid) FROM PUBLIC, anon, authenticated;

-- 7) Entrega concluída: o dinheiro que estava na rua entra no caixa aberto da loja, se houver
--    um (FOR SHARE: um fechamento em andamento termina antes; caixa fechado, a próxima abertura
--    recolhe).
CREATE OR REPLACE FUNCTION public.tg_entrega_dinheiro_recebido()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_sessao uuid;
BEGIN
  IF NEW.status = 'entregue' AND OLD.status IS DISTINCT FROM 'entregue'
     AND EXISTS (SELECT 1 FROM public.vendas v WHERE v.id = NEW.venda_id AND v.status = 'finalizada')
     AND EXISTS (SELECT 1 FROM public.caixa_movimentos mv
                  WHERE mv.venda_id = NEW.venda_id AND mv.tipo = 'venda' AND mv.forma = 'dinheiro' AND mv.na_rua) THEN
    SELECT id INTO v_sessao FROM public.caixa_sessoes
     WHERE deposito_id = NEW.deposito_id AND status = 'aberta'
     LIMIT 1
     FOR SHARE;
    IF v_sessao IS NOT NULL THEN
      PERFORM public.caixa_lancar_entregas_recebidas(v_sessao);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_entrega_dinheiro_recebido() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tg_entrega_dinheiro_recebido ON public.entregas;
CREATE TRIGGER tg_entrega_dinheiro_recebido AFTER UPDATE OF status ON public.entregas
  FOR EACH ROW EXECUTE FUNCTION public.tg_entrega_dinheiro_recebido();

-- 8) Entrega concluída com o dinheiro já no caixa não sai de "entregue". Única exceção:
--    entregue → cancelada dentro de cancelar_venda / caixa_corrigir_autorizado (Task 9), que
--    ligam app.venda_desfazendo só na transação. SECURITY DEFINER: lê o caixa mesmo quando
--    quem muda a entrega não o vê (entregador).
CREATE OR REPLACE FUNCTION public.tg_entrega_entregue_fixa()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'entregue' AND NEW.status IS DISTINCT FROM 'entregue'
     AND EXISTS (SELECT 1 FROM public.caixa_movimentos WHERE venda_id = NEW.venda_id AND tipo = 'entrega_recebida')
     AND NOT (NEW.status = 'cancelada' AND COALESCE(current_setting('app.venda_desfazendo', true), '') = '1') THEN
    RAISE EXCEPTION 'A entrega já foi concluída e o dinheiro já entrou no caixa.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_entrega_entregue_fixa() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tg_entrega_entregue_fixa ON public.entregas;
CREATE TRIGGER tg_entrega_entregue_fixa BEFORE UPDATE OF status ON public.entregas
  FOR EACH ROW EXECUTE FUNCTION public.tg_entrega_entregue_fixa();

-- 9) Abrir o caixa (mesma assinatura). A trava da loja põe dois "Abrir" em fila; o índice
--    único segura o resto. No fim, recolhe o dinheiro de entregas concluídas sem caixa aberto.
CREATE OR REPLACE FUNCTION public.abrir_caixa(_valor_abertura numeric, _observacoes text DEFAULT NULL::text,
                                              _deposito_id uuid DEFAULT NULL::uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_id uuid; v_dep uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  v_dep := COALESCE(_deposito_id, public.deposito_ativo(auth.uid()));
  IF v_dep IS NULL THEN RAISE EXCEPTION 'Selecione um estabelecimento antes de continuar.'; END IF;
  PERFORM public.exigir_deposito_ativo(v_dep);
  -- 1) Valor.
  IF _valor_abertura IS NULL OR _valor_abertura < 0 THEN
    RAISE EXCEPTION 'Valor de abertura inválido.';
  END IF;
  -- 2) Trava a loja (FOR NO KEY UPDATE: não segura as FKs que apontam para a loja).
  PERFORM 1 FROM public.depositos WHERE id = v_dep FOR NO KEY UPDATE;
  -- 3) Já há caixa aberto?
  IF EXISTS (SELECT 1 FROM public.caixa_sessoes WHERE deposito_id = v_dep AND status = 'aberta') THEN
    RAISE EXCEPTION 'Já existe caixa aberto neste estabelecimento.';
  END IF;
  BEGIN
    INSERT INTO public.caixa_sessoes (aberto_por, valor_abertura, observacoes, deposito_id)
    VALUES (auth.uid(), round(_valor_abertura, 2), _observacoes, v_dep)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Já existe caixa aberto neste estabelecimento.';
  END;
  -- 4) Dinheiro de entregas concluídas enquanto não havia caixa aberto.
  PERFORM public.caixa_lancar_entregas_recebidas(v_id);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.abrir_caixa(numeric, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.abrir_caixa(numeric, text, uuid) TO authenticated;

-- 10) Resumo do caixa: aberto, ao vivo; fechado, o congelado no fechamento.
CREATE OR REPLACE FUNCTION public.caixa_resumo(_sessao_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE s public.caixa_sessoes%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO s FROM public.caixa_sessoes WHERE id = _sessao_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Caixa não encontrado.'; END IF;
  PERFORM public.exigir_deposito_ativo(s.deposito_id);
  IF s.status = 'fechada' AND s.resumo IS NOT NULL THEN
    RETURN s.resumo;
  END IF;
  RETURN public.caixa_calcular(s.id);
END;
$$;
REVOKE ALL ON FUNCTION public.caixa_resumo(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_resumo(uuid) TO authenticated;

-- 11) Fechar o caixa: só o dinheiro conta na gaveta; comanda aberta bloqueia; dinheiro de
--     entrega na rua precisa do gerente. Devolve o resumo congelado.
DROP FUNCTION IF EXISTS public.fechar_caixa(uuid, numeric, text);
CREATE OR REPLACE FUNCTION public.fechar_caixa(_sessao_id uuid, _valor_fechamento numeric, _observacoes text DEFAULT NULL,
                                               _autorizacao text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  s public.caixa_sessoes%rowtype;
  r jsonb;
  v_lista text;
  v_reabertas int;
  v_numero int;
  v_contado numeric(12,2);
  v_agora timestamptz := now();
  v_data date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  -- 1) Trava a sessão: o segundo "Fechar" espera o primeiro e recebe a mensagem. Uma
  --    finalização em andamento (FOR SHARE) termina antes.
  SELECT * INTO s FROM public.caixa_sessoes WHERE id = _sessao_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Caixa não encontrado.'; END IF;
  PERFORM public.exigir_deposito_ativo(s.deposito_id);
  IF s.status <> 'aberta' THEN RAISE EXCEPTION 'Este caixa já está fechado.'; END IF;
  -- 2) Valor contado.
  IF _valor_fechamento IS NULL OR _valor_fechamento < 0 THEN
    RAISE EXCEPTION 'Informe o valor contado na gaveta.';
  END IF;
  v_contado := round(_valor_fechamento, 2);
  -- 3) Rascunhos sem item da loja somem (a entrega pendente cai junto). A venda reaberta que
  --    já teve pagamento fica, mesmo vazia: só o cancelamento autorizado a encerra (0062).
  DELETE FROM public.vendas v
   WHERE v.deposito_id = s.deposito_id AND v.status = 'aberta'
     AND NOT EXISTS (SELECT 1 FROM public.venda_itens i WHERE i.venda_id = v.id)
     AND NOT public.venda_tem_lancamentos(v.id);
  -- 4) Comandas abertas bloqueiam.
  SELECT string_agg('#' || v.numero || CASE WHEN v.tipo = 'mesa' AND v.mesa_numero IS NOT NULL
                                            THEN ' (mesa ' || v.mesa_numero || ')' ELSE '' END,
                    ', ' ORDER BY v.numero)
    INTO v_lista
    FROM public.vendas v
   WHERE v.deposito_id = s.deposito_id AND v.status = 'aberta' AND v.tipo IN ('balcao', 'mesa')
     AND EXISTS (SELECT 1 FROM public.venda_itens i WHERE i.venda_id = v.id)
     AND NOT public.venda_tem_lancamentos(v.id);
  IF v_lista IS NOT NULL THEN
    RAISE EXCEPTION 'Há comandas abertas: %. Finalize ou cancele antes de fechar.', v_lista;
  END IF;
  -- 4b) Venda reaberta pendente bloqueia, de qualquer tipo e mesmo sem item: o Voltar estornou
  --     o dinheiro dela neste caixa, e só finalizar de novo ou cancelar com o gerente a encerra.
  SELECT string_agg('#' || v.numero, ', ' ORDER BY v.numero), count(*)
    INTO v_lista, v_reabertas
    FROM public.vendas v
   WHERE v.deposito_id = s.deposito_id AND v.status = 'aberta' AND public.venda_tem_lancamentos(v.id);
  IF v_lista IS NOT NULL THEN
    RAISE EXCEPTION '% %: finalize ou cancele (com o gerente) antes de fechar o caixa.',
      CASE WHEN v_reabertas = 1 THEN 'Venda reaberta' ELSE 'Vendas reabertas' END, v_lista;
  END IF;
  -- 5) Dinheiro de entrega na rua: só com o gerente (a sessão já está travada).
  r := public.caixa_calcular(s.id);
  IF (r->'na_rua'->>'total')::numeric > 0 THEN
    PERFORM public.autorizacao_consumir(_autorizacao, auth.uid(), s.deposito_id, 'sessao', s.id, 'fechar',
                                        ARRAY['fechamento_entrega_na_rua']);
  END IF;
  -- 6) Grava o fechamento e o resumo congelado.
  SELECT COALESCE(max(numero_dia), 0) + 1 INTO v_numero
    FROM public.caixa_sessoes
   WHERE deposito_id = s.deposito_id AND (fechado_em AT TIME ZONE 'America/Sao_Paulo')::date = v_data;
  r := r || jsonb_build_object('status', 'fechada', 'fechado_em', v_agora, 'numero_dia', v_numero,
                               'contado', v_contado,
                               'diferenca', (v_contado - (r->>'esperado_gaveta')::numeric)::numeric(12,2));
  UPDATE public.caixa_sessoes
     SET status = 'fechada', fechado_em = v_agora, fechado_por = auth.uid(),
         valor_fechamento = v_contado, valor_esperado = (r->>'esperado_gaveta')::numeric,
         numero_dia = v_numero, observacoes = COALESCE(_observacoes, observacoes), resumo = r
   WHERE id = s.id;
  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public.fechar_caixa(uuid, numeric, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fechar_caixa(uuid, numeric, text, text) TO authenticated;

-- 12) Sangria e suprimento, no caixa aberto da loja ativa. A sangria não passa do esperado na
--     gaveta (a sessão fica travada até o fim, para duas sangrias não passarem juntas).
CREATE OR REPLACE FUNCTION public.caixa_movimentar(_tipo text, _valor numeric, _motivo text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_dep uuid;
  v_sessao uuid;
  v_valor numeric(12,2);
  v_esperado numeric(12,2);
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  IF _tipo IS NULL OR _tipo NOT IN ('sangria', 'suprimento') THEN RAISE EXCEPTION 'Movimento inválido.'; END IF;
  IF _valor IS NULL OR round(_valor, 2) <= 0 THEN RAISE EXCEPTION 'Valor inválido.'; END IF;
  IF length(trim(COALESCE(_motivo, ''))) < 3 THEN RAISE EXCEPTION 'Informe o motivo.'; END IF;
  v_valor := round(_valor, 2);
  v_dep := public.deposito_ativo(auth.uid());
  IF v_dep IS NULL THEN RAISE EXCEPTION 'Selecione um estabelecimento antes de continuar.'; END IF;
  PERFORM public.exigir_deposito_ativo(v_dep);
  SELECT id INTO v_sessao FROM public.caixa_sessoes
   WHERE deposito_id = v_dep AND status = 'aberta'
   LIMIT 1
   FOR UPDATE;
  IF v_sessao IS NULL THEN RAISE EXCEPTION 'Abra o caixa antes de registrar o movimento.'; END IF;
  IF _tipo = 'sangria' THEN
    v_esperado := (public.caixa_calcular(v_sessao)->>'esperado_gaveta')::numeric;
    IF v_valor > v_esperado THEN
      RAISE EXCEPTION 'A sangria passa do dinheiro esperado na gaveta (R$ %).',
        replace(to_char(v_esperado, 'FM999999999990.00'), '.', ',');
    END IF;
  END IF;
  INSERT INTO public.caixa_movimentos (sessao_id, tipo, forma, valor, descricao, created_by, deposito_id)
  VALUES (v_sessao, _tipo, 'dinheiro', v_valor, trim(_motivo), auth.uid(), v_dep)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.caixa_movimentar(text, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_movimentar(text, numeric, text) TO authenticated;

-- 13) Relatório de vendas do período (datas em America/Sao_Paulo), da loja ativa. As vendas de
--     entrega só entram com a entrega concluída. Formas pelas partes não estornadas.
CREATE OR REPLACE FUNCTION public.relatorio_vendas_periodo(_de date, _ate date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_dep uuid;
  r jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  v_dep := public.deposito_ativo(auth.uid());
  IF v_dep IS NULL THEN RAISE EXCEPTION 'Selecione um estabelecimento antes de continuar.'; END IF;
  PERFORM public.exigir_deposito_ativo(v_dep);
  IF _de IS NULL OR _ate IS NULL OR _ate < _de THEN RAISE EXCEPTION 'Período inválido.'; END IF;

  WITH vs AS (
    SELECT v.id, v.tipo, v.total, v.taxa_servico
      FROM public.vendas v
     WHERE v.deposito_id = v_dep AND v.status = 'finalizada'
       AND v.finalizada_em >= (_de)::timestamp AT TIME ZONE 'America/Sao_Paulo'
       AND v.finalizada_em < (_ate + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'
       AND (v.tipo <> 'entrega'
            OR EXISTS (SELECT 1 FROM public.entregas e WHERE e.venda_id = v.id AND e.status = 'entregue'))
  ), formas AS (
    SELECT jsonb_build_object(
             'dinheiro', COALESCE(sum(p.valor) FILTER (WHERE p.forma = 'dinheiro'), 0)::numeric(12,2),
             'pix', COALESCE(sum(p.valor) FILTER (WHERE p.forma = 'pix'), 0)::numeric(12,2),
             'debito', COALESCE(sum(p.valor) FILTER (WHERE p.forma = 'debito'), 0)::numeric(12,2),
             'credito', COALESCE(sum(p.valor) FILTER (WHERE p.forma = 'credito'), 0)::numeric(12,2),
             'fiado', COALESCE(sum(p.valor) FILTER (WHERE p.forma = 'fiado'), 0)::numeric(12,2)) AS j
      FROM public.venda_pagamentos p JOIN vs ON vs.id = p.venda_id
     WHERE p.estornado_em IS NULL
  )
  SELECT jsonb_build_object(
           'qtd', count(*),
           'total', COALESCE(sum(vs.total), 0)::numeric(12,2),
           'ticket', CASE WHEN count(*) = 0 THEN 0::numeric(12,2) ELSE round(sum(vs.total) / count(*), 2)::numeric(12,2) END,
           'taxa_servico', COALESCE(sum(vs.taxa_servico), 0)::numeric(12,2),
           'por_tipo', jsonb_build_object(
             'balcao', COALESCE(sum(vs.total) FILTER (WHERE vs.tipo = 'balcao'), 0)::numeric(12,2),
             'mesa', COALESCE(sum(vs.total) FILTER (WHERE vs.tipo = 'mesa'), 0)::numeric(12,2),
             'entrega', COALESCE(sum(vs.total) FILTER (WHERE vs.tipo = 'entrega'), 0)::numeric(12,2)),
           'por_forma', (SELECT j FROM formas))
    INTO r
    FROM vs;
  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public.relatorio_vendas_periodo(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.relatorio_vendas_periodo(date, date) TO authenticated;

-- 14) Backfill dos caixas fechados antes desta migração: resumo e esperado recalculados pelo
--     caixa_calcular (com o contado = valor_fechamento). O esperado antigo fica em _bloco2_antes.
--     Interno e idempotente: só pega sessões fechadas ainda sem resumo.
CREATE OR REPLACE FUNCTION public.bloco2_migrar_caixas()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  r record;
  c jsonb;
  n int := 0;
BEGIN
  FOR r IN SELECT id, valor_esperado FROM public.caixa_sessoes
            WHERE status = 'fechada' AND resumo IS NULL ORDER BY id FOR UPDATE LOOP
    INSERT INTO public._bloco2_antes (tabela, id, coluna, valor)
    VALUES ('caixa_sessoes', r.id, 'valor_esperado', r.valor_esperado)
    ON CONFLICT DO NOTHING;
    c := public.caixa_calcular(r.id);
    UPDATE public.caixa_sessoes
       SET resumo = c, valor_esperado = (c->>'esperado_gaveta')::numeric
     WHERE id = r.id;
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('caixa_sessoes_resumo', n);
END;
$$;
REVOKE ALL ON FUNCTION public.bloco2_migrar_caixas() FROM PUBLIC, anon, authenticated;

-- 15) Backfill (no banco local, o seed-bloco2.sql chama de novo depois do seed).
SELECT public.bloco2_migrar_caixas();

-- Bloco 2, Task 7: dinheiro de entrega que ficou na rua de um caixa já fechado (fechamento de
-- emergência com o código do gerente). O caixa aberto mostra essa lista como informação
-- ("Na rua de caixas anteriores"); ela não bloqueia o fechamento nem entra no esperado. Quando
-- a entrega é concluída, o dinheiro entra no caixa aberto como entrega_recebida (0060) e sai daqui.
-- Só leitura, da loja ativa. Usa o predicado único venda_dinheiro_na_rua. Idempotente.

CREATE OR REPLACE FUNCTION public.caixa_na_rua_anteriores()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_dep uuid;
  v_lista jsonb;
  v_total numeric(12,2);
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  v_dep := public.deposito_ativo(auth.uid());
  IF v_dep IS NULL THEN RAISE EXCEPTION 'Selecione um estabelecimento antes de continuar.'; END IF;
  PERFORM public.exigir_deposito_ativo(v_dep);

  -- As partes em dinheiro marcadas na rua, não estornadas, de vendas finalizadas de caixas já
  -- fechados cuja entrega ainda não foi concluída nem cancelada (mesma conta do caixa_calcular).
  SELECT COALESCE(jsonb_agg(jsonb_build_object('venda_id', v.id, 'numero', v.numero, 'entregador', f.nome,
                                               'valor', x.valor, 'status', e.status,
                                               'sessao_id', s.id, 'numero_dia', s.numero_dia,
                                               'fechado_em', s.fechado_em)
                            ORDER BY s.fechado_em, v.numero, v.id), '[]'::jsonb),
         COALESCE(sum(x.valor), 0)::numeric(12,2)
    INTO v_lista, v_total
    FROM public.vendas v
    JOIN public.caixa_sessoes s ON s.id = v.sessao_caixa_id AND s.status = 'fechada' AND s.deposito_id = v.deposito_id
    JOIN public.entregas e ON e.venda_id = v.id
    LEFT JOIN public.funcionarios f ON f.id = e.entregador_id
    JOIN LATERAL (
      SELECT sum(mv.valor)::numeric(12,2) AS valor FROM public.caixa_movimentos mv
       WHERE mv.venda_id = v.id AND mv.tipo = 'venda' AND mv.forma = 'dinheiro' AND mv.na_rua
         AND NOT EXISTS (SELECT 1 FROM public.caixa_movimentos es WHERE es.estorno_de = mv.id)) x ON x.valor > 0
   WHERE v.deposito_id = v_dep AND v.status = 'finalizada'
     AND public.venda_dinheiro_na_rua(v.id);

  RETURN jsonb_build_object('total', v_total, 'entregas', v_lista);
END;
$$;
REVOKE ALL ON FUNCTION public.caixa_na_rua_anteriores() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.caixa_na_rua_anteriores() TO authenticated;
