-- Bloco 2, Task 4: pagamento dividido e finalizar numa transação só. A venda aceita várias
-- partes (dinheiro, pix, débito, crédito, fiado); finalizar_venda recalcula tudo no banco,
-- confere desconto, taxa, fiado e autorização do gerente e grava pagamentos, caixa, fiado e
-- estoque juntos. A venda vai para o caixa aberto no momento de finalizar. O total passa a
-- incluir a taxa de serviço. Idempotente.

-- 1) Pagamentos da venda: uma linha por parte. Só funções gravam; a equipe da loja ativa lê.
CREATE TABLE IF NOT EXISTS public.venda_pagamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venda_id uuid NOT NULL REFERENCES public.vendas(id) ON DELETE CASCADE,
  deposito_id uuid NOT NULL REFERENCES public.depositos(id) ON DELETE CASCADE,
  forma text NOT NULL CHECK (forma IN ('dinheiro','pix','debito','credito','fiado')),
  valor numeric(12,2) NOT NULL CHECK (valor > 0),
  valor_recebido numeric(12,2) CHECK (valor_recebido IS NULL OR (forma = 'dinheiro' AND valor_recebido >= valor)),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  estornado_em timestamptz,
  estorno_motivo text
);
CREATE INDEX IF NOT EXISTS venda_pagamentos_venda_idx ON public.venda_pagamentos (venda_id);
CREATE INDEX IF NOT EXISTS venda_pagamentos_deposito_idx ON public.venda_pagamentos (deposito_id);
DROP TRIGGER IF EXISTS trg_dep_venda_pagamentos ON public.venda_pagamentos;
CREATE TRIGGER trg_dep_venda_pagamentos BEFORE INSERT OR UPDATE ON public.venda_pagamentos
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('venda_id', 'vendas');
DROP TRIGGER IF EXISTS trg_auditoria_venda_pagamentos ON public.venda_pagamentos;
CREATE TRIGGER trg_auditoria_venda_pagamentos AFTER INSERT OR UPDATE OR DELETE ON public.venda_pagamentos
  FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
ALTER TABLE public.venda_pagamentos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.venda_pagamentos;
CREATE POLICY "Equipe lê a loja ativa" ON public.venda_pagamentos FOR SELECT TO authenticated
  USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe()));
REVOKE ALL ON TABLE public.venda_pagamentos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.venda_pagamentos TO authenticated;
GRANT ALL ON TABLE public.venda_pagamentos TO service_role;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'venda_pagamentos') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.venda_pagamentos;
  END IF;
END $$;

-- 2) Caixa: forma de cada movimento, dinheiro de entrega na rua, ligação ao pagamento e estorno.
ALTER TABLE public.caixa_movimentos ADD COLUMN IF NOT EXISTS forma text;
ALTER TABLE public.caixa_movimentos ADD COLUMN IF NOT EXISTS na_rua boolean NOT NULL DEFAULT false;
ALTER TABLE public.caixa_movimentos ADD COLUMN IF NOT EXISTS venda_pagamento_id uuid
  REFERENCES public.venda_pagamentos(id) ON DELETE SET NULL;
ALTER TABLE public.caixa_movimentos ADD COLUMN IF NOT EXISTS estorno_de uuid REFERENCES public.caixa_movimentos(id);
ALTER TABLE public.caixa_movimentos DROP CONSTRAINT IF EXISTS caixa_movimentos_forma_check;
ALTER TABLE public.caixa_movimentos ADD CONSTRAINT caixa_movimentos_forma_check
  CHECK (forma IN ('dinheiro','pix','debito','credito','sem_forma'));
ALTER TABLE public.caixa_movimentos DROP CONSTRAINT IF EXISTS caixa_movimentos_tipo_check;
ALTER TABLE public.caixa_movimentos ADD CONSTRAINT caixa_movimentos_tipo_check
  CHECK (tipo IN ('entrada','saida','sangria','suprimento','venda','estorno','entrega_recebida'));
-- A venda dividida tem um movimento por parte: o "um movimento por venda" (0029) vira
-- "um movimento por pagamento". A trava da venda em finalizar_venda impede a finalização dupla.
DROP INDEX IF EXISTS public.caixa_movimentos_venda_unica_idx;
CREATE UNIQUE INDEX IF NOT EXISTS caixa_movimentos_pagamento_unico_idx
  ON public.caixa_movimentos (venda_pagamento_id) WHERE tipo = 'venda' AND venda_pagamento_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS caixa_movimentos_venda_idx ON public.caixa_movimentos (venda_id);
DROP TRIGGER IF EXISTS trg_dep_caixa_mov ON public.caixa_movimentos;
CREATE TRIGGER trg_dep_caixa_mov BEFORE INSERT OR UPDATE ON public.caixa_movimentos
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('sessao_id', 'caixa_sessoes', 'venda_id', 'vendas',
                                                         'venda_pagamento_id', 'venda_pagamentos', 'estorno_de', 'caixa_movimentos');

-- 2b) Venda reaberta: o total da última finalização desfeita (Voltar ou correção "reabrir", na
--     0062, gravam o total que estornam; cada novo Voltar troca pelo da última finalização).
--     venda_calcular compara a finalização de novo com ele (motivo total_menor_que_original).
--     Fica nulo nas vendas que nunca foram reabertas com o bloco no ar.
ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS total_original numeric(12,2);

-- 3) Estoque: motivo de cada movimento e a cortesia que o causou.
ALTER TABLE public.estoque_movimentos ADD COLUMN IF NOT EXISTS motivo text;
ALTER TABLE public.estoque_movimentos ADD COLUMN IF NOT EXISTS cortesia_id uuid REFERENCES public.cortesias(id) ON DELETE SET NULL;
ALTER TABLE public.estoque_movimentos DROP CONSTRAINT IF EXISTS estoque_movimentos_motivo_check;
ALTER TABLE public.estoque_movimentos ADD CONSTRAINT estoque_movimentos_motivo_check
  CHECK (motivo IN ('venda','cancelamento','reabertura','correcao','cortesia','desperdicio','ajuste_contagem',
                    'ajuste_perda','ajuste_quebra','ajuste_outro','importacao','estoque_inicial'));
DROP TRIGGER IF EXISTS trg_dep_estoque_mov ON public.estoque_movimentos;
CREATE TRIGGER trg_dep_estoque_mov BEFORE INSERT OR UPDATE ON public.estoque_movimentos
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('produto_id', 'produtos', 'venda_id', 'vendas', 'cortesia_id', 'cortesias');

-- 4) Valores de antes de cada backfill de número, para o script de volta. Só o dono lê.
CREATE TABLE IF NOT EXISTS public._bloco2_antes (
  tabela text NOT NULL,
  id uuid NOT NULL,
  coluna text NOT NULL,
  valor numeric,
  PRIMARY KEY (tabela, id, coluna)
);
ALTER TABLE public._bloco2_antes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public._bloco2_antes FROM PUBLIC, anon, authenticated;

-- 5) O único predicado de "dinheiro de entrega ainda na rua": a venda é de entrega e a entrega
--    dela existe e não foi entregue. Quem olha a forma (dinheiro) e o estorno é o chamador.
CREATE OR REPLACE FUNCTION public.venda_dinheiro_na_rua(_venda uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.vendas v
      JOIN public.entregas e ON e.venda_id = v.id
     WHERE v.id = _venda AND v.tipo = 'entrega' AND e.status <> 'entregue')
$$;
REVOKE ALL ON FUNCTION public.venda_dinheiro_na_rua(uuid) FROM PUBLIC, anon, authenticated;

-- 6) Saldo devedor do fiado do cliente (débitos − créditos), pelos lançamentos.
CREATE OR REPLACE FUNCTION public.cliente_saldo_fiado(_cliente uuid)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(sum(CASE WHEN tipo = 'debito' THEN valor ELSE -valor END), 0)::numeric(12,2)
    FROM public.cliente_lancamentos WHERE cliente_id = _cliente
$$;
REVOKE ALL ON FUNCTION public.cliente_saldo_fiado(uuid) FROM PUBLIC, anon, authenticated;

-- 7) Backfill dos dados antigos (dados de teste). Interno e idempotente; devolve as contagens.
CREATE OR REPLACE FUNCTION public.bloco2_migrar_pagamentos()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_forma text;
  n_total int := 0; n_pag int := 0; n_caixa int := 0; n_ligados int := 0; n_estoque int := 0;
  v_gatilho boolean;
BEGIN
  -- 7.1) O total passa a incluir a taxa de serviço. O valor antigo fica em _bloco2_antes, e só
  --      as vendas ainda sem esse registro mudam. Venda com venda_pagamentos foi gravada pelo
  --      código novo (o total já tem a taxa) e nunca muda, mesmo rodando a migração de novo.
  --      Depois do script de volta (bloco2-voltar.sql) essas vendas perdem venda_pagamentos, mas
  --      o script as guarda em _bloco2_pos_voltar; aqui elas viram a marca 'total_ja_com_taxa'
  --      em _bloco2_antes e também nunca mudam.
  --      O gatilho do fiado barraria o total maior de uma venda de fiado de cliente que perdeu a
  --      autorização: fica desligado só neste passo.
  IF to_regclass('public._bloco2_pos_voltar') IS NOT NULL THEN
    INSERT INTO public._bloco2_antes (tabela, id, coluna, valor)
    SELECT 'vendas', venda_id, 'total_ja_com_taxa', NULL FROM public._bloco2_pos_voltar
    ON CONFLICT DO NOTHING;
  END IF;
  IF EXISTS (SELECT 1 FROM public.vendas v
              WHERE v.taxa_servico > 0 AND v.status IN ('finalizada','cancelada')
                AND NOT EXISTS (SELECT 1 FROM public.venda_pagamentos p WHERE p.venda_id = v.id)
                AND NOT EXISTS (SELECT 1 FROM public._bloco2_antes a
                                 WHERE a.tabela = 'vendas' AND a.id = v.id
                                   AND a.coluna IN ('total', 'total_ja_com_taxa'))) THEN
    v_gatilho := EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.vendas'::regclass
                                                  AND tgname = 'validar_autorizacao_fiado_venda' AND NOT tgisinternal);
    IF v_gatilho THEN ALTER TABLE public.vendas DISABLE TRIGGER validar_autorizacao_fiado_venda; END IF;
    WITH antes AS (
      INSERT INTO public._bloco2_antes (tabela, id, coluna, valor)
      SELECT 'vendas', v.id, 'total', v.total FROM public.vendas v
       WHERE v.taxa_servico > 0 AND v.status IN ('finalizada','cancelada')
         AND NOT EXISTS (SELECT 1 FROM public.venda_pagamentos p WHERE p.venda_id = v.id)
         AND NOT EXISTS (SELECT 1 FROM public._bloco2_antes a
                          WHERE a.tabela = 'vendas' AND a.id = v.id AND a.coluna = 'total_ja_com_taxa')
      ON CONFLICT DO NOTHING
      RETURNING id)
    UPDATE public.vendas v SET total = v.total + v.taxa_servico FROM antes WHERE v.id = antes.id;
    GET DIAGNOSTICS n_total = ROW_COUNT;
    IF v_gatilho THEN ALTER TABLE public.vendas ENABLE TRIGGER validar_autorizacao_fiado_venda; END IF;
  END IF;

  -- 7.2) Uma linha de pagamento para cada venda finalizada que ainda não tem nenhuma.
  SELECT v.forma_pagamento INTO v_forma FROM public.vendas v
   WHERE v.status = 'finalizada'
     AND NOT EXISTS (SELECT 1 FROM public.venda_pagamentos p WHERE p.venda_id = v.id)
     AND (v.forma_pagamento IS NULL OR v.forma_pagamento NOT IN ('dinheiro','pix','debito','credito','fiado'))
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Forma de pagamento desconhecida: %', COALESCE(v_forma, '(vazia)');
  END IF;
  INSERT INTO public.venda_pagamentos (venda_id, deposito_id, forma, valor, valor_recebido, created_at, created_by)
  SELECT v.id, v.deposito_id, v.forma_pagamento, v.total,
         CASE WHEN v.forma_pagamento = 'dinheiro' AND v.valor_recebido >= v.total THEN v.valor_recebido END,
         COALESCE(v.finalizada_em, v.created_at), v.vendedor_id
    FROM public.vendas v
   WHERE v.status = 'finalizada'
     AND NOT EXISTS (SELECT 1 FROM public.venda_pagamentos p WHERE p.venda_id = v.id);
  GET DIAGNOSTICS n_pag = ROW_COUNT;

  -- 7.3) Forma dos movimentos de caixa antigos (só os ainda sem forma).
  UPDATE public.caixa_movimentos m
     SET forma = CASE
           WHEN m.tipo = 'venda' THEN
             COALESCE((SELECT CASE WHEN v.forma_pagamento IN ('dinheiro','pix','debito','credito') THEN v.forma_pagamento END
                         FROM public.vendas v WHERE v.id = m.venda_id), 'sem_forma')
           WHEN m.tipo = 'entrada' AND m.cliente_lancamento_id IS NOT NULL THEN
             COALESCE((SELECT CASE WHEN l.forma_pagamento IN ('dinheiro','pix','debito','credito') THEN l.forma_pagamento END
                         FROM public.cliente_lancamentos l WHERE l.id = m.cliente_lancamento_id), 'sem_forma')
           ELSE 'dinheiro' END,
         na_rua = (m.tipo = 'venda' AND m.venda_id IS NOT NULL
                   AND EXISTS (SELECT 1 FROM public.vendas v WHERE v.id = m.venda_id AND v.forma_pagamento = 'dinheiro')
                   AND public.venda_dinheiro_na_rua(m.venda_id))
   WHERE m.forma IS NULL;
  GET DIAGNOSTICS n_caixa = ROW_COUNT;
  UPDATE public.caixa_movimentos m
     SET venda_pagamento_id = (SELECT p.id FROM public.venda_pagamentos p
                                WHERE p.venda_id = m.venda_id AND p.forma <> 'fiado'
                                ORDER BY p.created_at, p.id LIMIT 1)
   WHERE m.tipo = 'venda' AND m.venda_id IS NOT NULL AND m.venda_pagamento_id IS NULL
     AND EXISTS (SELECT 1 FROM public.venda_pagamentos p WHERE p.venda_id = m.venda_id AND p.forma <> 'fiado');
  GET DIAGNOSTICS n_ligados = ROW_COUNT;

  -- 7.4) Motivo dos movimentos de estoque antigos, pela descrição.
  UPDATE public.estoque_movimentos
     SET motivo = CASE
           WHEN descricao = 'Venda finalizada' THEN 'venda'
           WHEN descricao LIKE 'Cancelamento%' THEN 'cancelamento'
           WHEN descricao LIKE 'Reabertura%' THEN 'reabertura'
           WHEN descricao LIKE 'Correção%' THEN 'correcao'
           WHEN descricao = 'Cortesia' THEN 'cortesia'
           WHEN descricao = 'Desperdício' THEN 'desperdicio'
           ELSE 'ajuste_outro' END
   WHERE motivo IS NULL;
  GET DIAGNOSTICS n_estoque = ROW_COUNT;

  RETURN jsonb_build_object('vendas_total_com_servico', n_total, 'venda_pagamentos', n_pag,
                            'caixa_movimentos_forma', n_caixa, 'caixa_movimentos_pagamento', n_ligados,
                            'estoque_movimentos_motivo', n_estoque);
END;
$$;
REVOKE ALL ON FUNCTION public.bloco2_migrar_pagamentos() FROM PUBLIC, anon, authenticated;

-- 8) Interna: move o estoque do produto e grava o movimento com o motivo. Delta 0 não faz nada.
--    O sinal app.estoque_por_funcao libera a mudança de estoque_atual (gatilho da Task 11).
CREATE OR REPLACE FUNCTION public.estoque_mover(_produto uuid, _delta numeric, _motivo text, _descricao text,
                                                _operador uuid, _venda uuid DEFAULT NULL, _cortesia uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_dep uuid;
BEGIN
  IF _delta IS NULL OR _delta = 0 THEN RETURN; END IF;
  PERFORM set_config('app.estoque_por_funcao', '1', true);
  UPDATE public.produtos SET estoque_atual = estoque_atual + _delta WHERE id = _produto
   RETURNING deposito_id INTO v_dep;
  PERFORM set_config('app.estoque_por_funcao', '0', true);
  IF v_dep IS NULL THEN RAISE EXCEPTION 'Produto não encontrado neste estabelecimento.'; END IF;
  INSERT INTO public.estoque_movimentos (produto_id, tipo, quantidade, venda_id, cortesia_id, descricao, motivo, created_by, deposito_id)
  VALUES (_produto, CASE WHEN _delta > 0 THEN 'entrada' ELSE 'saida' END, abs(_delta), _venda, _cortesia,
          _descricao, _motivo, _operador, v_dep);
END;
$$;
REVOKE ALL ON FUNCTION public.estoque_mover(uuid, numeric, text, text, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 9) Interna: as contas da finalização, sem gravar nada. Recusa valores inválidos; a soma dos
--    pagamentos diferente do total só aparece em "falta" (quem recusa é finalizar_venda).
--    _pagamentos: [{"forma": "dinheiro", "valor": 31, "recebido": 50}, {"forma": "pix", "valor": 20}].
CREATE OR REPLACE FUNCTION public.venda_calcular(_venda uuid, _pagamentos jsonb, _desconto numeric,
                                                 _taxa_entrega numeric, _cobrar_servico boolean, _operador uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v public.vendas%rowtype;
  p jsonb;
  v_itens int;
  v_subtotal numeric(12,2); v_desconto numeric(12,2); v_taxa numeric(12,2); v_servico numeric(12,2) := 0;
  v_total numeric(12,2); v_pago numeric(12,2) := 0; v_troco numeric(12,2) := 0; v_fiado numeric(12,2) := 0;
  v_tem_fiado boolean := false;
  v_reducao numeric(12,2) := 0; v_efetivo numeric(12,2); v_limite numeric(12,2); v_pct numeric;
  v_valor numeric; v_recebido numeric;
  v_motivos text[] := '{}';
  v_saldo numeric(12,2); v_limite_fiado numeric(12,2);
  v_fiado_json jsonb := 'null'::jsonb;
  v_avisos jsonb;
  v_original numeric(12,2);
BEGIN
  SELECT * INTO v FROM public.vendas WHERE id = _venda;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste estabelecimento.'; END IF;

  SELECT count(*), round(COALESCE(sum(quantidade * preco_unitario), 0), 2) INTO v_itens, v_subtotal
    FROM public.venda_itens WHERE venda_id = v.id;
  IF v_itens = 0 OR v_subtotal <= 0 THEN RAISE EXCEPTION 'Venda sem itens.'; END IF;

  v_desconto := round(COALESCE(_desconto, 0), 2);
  IF v_desconto < 0 THEN RAISE EXCEPTION 'O desconto não pode ser negativo.'; END IF;
  IF v_desconto >= v_subtotal THEN RAISE EXCEPTION 'O desconto precisa ser menor que o subtotal.'; END IF;

  v_taxa := round(COALESCE(_taxa_entrega, 0), 2);
  IF v_taxa < 0 OR (v.tipo <> 'entrega' AND v_taxa <> 0) THEN RAISE EXCEPTION 'Taxa de entrega inválida.'; END IF;

  IF v.tipo = 'mesa' AND COALESCE(_cobrar_servico, false) THEN
    v_servico := round((v_subtotal - v_desconto) * 0.10, 2);
  END IF;
  v_total := v_subtotal - v_desconto + v_taxa + v_servico;
  IF v_total <= 0 THEN RAISE EXCEPTION 'Venda com valor zerado.'; END IF;

  -- Partes do pagamento.
  IF _pagamentos IS NOT NULL AND jsonb_typeof(_pagamentos) <> 'array' THEN
    RAISE EXCEPTION 'Forma de pagamento inválida.';
  END IF;
  FOR p IN SELECT value FROM jsonb_array_elements(COALESCE(_pagamentos, '[]'::jsonb)) LOOP
    IF jsonb_typeof(p) <> 'object' OR COALESCE(p->>'forma', '') NOT IN ('dinheiro','pix','debito','credito','fiado') THEN
      RAISE EXCEPTION 'Forma de pagamento inválida.';
    END IF;
    IF jsonb_typeof(p->'valor') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Valor de pagamento inválido.'; END IF;
    v_valor := (p->>'valor')::numeric;
    IF v_valor <= 0 OR v_valor <> round(v_valor, 2) THEN RAISE EXCEPTION 'Valor de pagamento inválido.'; END IF;
    IF p ? 'recebido' AND jsonb_typeof(p->'recebido') <> 'null' THEN
      IF jsonb_typeof(p->'recebido') <> 'number' OR p->>'forma' <> 'dinheiro' THEN
        RAISE EXCEPTION 'Valor recebido só vale para dinheiro e não pode ser menor que a parte.';
      END IF;
      v_recebido := (p->>'recebido')::numeric;
      IF v_recebido < v_valor OR v_recebido <> round(v_recebido, 2) THEN
        RAISE EXCEPTION 'Valor recebido só vale para dinheiro e não pode ser menor que a parte.';
      END IF;
      v_troco := v_troco + (v_recebido - v_valor);
    END IF;
    v_pago := v_pago + v_valor;
    IF p->>'forma' = 'fiado' THEN
      v_tem_fiado := true;
      v_fiado := v_fiado + v_valor;
    END IF;
  END LOOP;

  IF v_tem_fiado THEN
    SELECT c.limite_fiado INTO v_limite_fiado FROM public.clientes c
     WHERE c.id = v.cliente_id AND c.deposito_id = v.deposito_id AND c.ativo AND c.pode_comprar_fiado;
    IF NOT FOUND THEN RAISE EXCEPTION 'Fiado exige cliente autorizado.'; END IF;
    v_saldo := public.cliente_saldo_fiado(v.cliente_id);
    v_fiado_json := jsonb_build_object('saldo', v_saldo, 'limite', COALESCE(v_limite_fiado, 0), 'depois', v_saldo + v_fiado);
  END IF;

  -- Desconto efetivo: o desconto mais a redução da taxa calculada pela faixa (quando há cálculo).
  IF v.taxa_entrega_calculada IS NOT NULL THEN
    v_reducao := greatest(v.taxa_entrega_calculada - v_taxa, 0);
  END IF;
  v_efetivo := v_desconto + v_reducao;
  SELECT desconto_limite_pct INTO v_pct FROM public.empresa_config WHERE deposito_id = v.deposito_id LIMIT 1;
  v_limite := round(v_subtotal * COALESCE(v_pct, 10) / 100, 2);
  IF v_efetivo > v_limite AND NOT public.sou_responsavel(_operador, v.deposito_id) THEN
    IF v_desconto > 0 THEN v_motivos := v_motivos || 'desconto_acima_limite'::text; END IF;
    IF v_reducao > 0 THEN v_motivos := v_motivos || 'taxa_entrega_reduzida'::text; END IF;
  END IF;
  IF v_tem_fiado AND COALESCE(v_limite_fiado, 0) > 0 AND v_saldo + v_fiado > v_limite_fiado THEN
    v_motivos := v_motivos || 'fiado_acima_limite'::text;
  END IF;
  -- Total menor que o da última finalização: a venda aberta reaberta (total_original gravado
  -- pelo Voltar ou pela correção "reabrir") ou a finalizada que a correção "editar" refaz (o
  -- total dela). Vale para o responsável também: autorizacao_consumir aprova e audita.
  v_original := CASE WHEN v.status = 'finalizada' THEN v.total
                     WHEN v.status = 'aberta' THEN v.total_original END;
  IF v_original IS NOT NULL AND v_total < v_original THEN
    v_motivos := v_motivos || 'total_menor_que_original'::text;
  END IF;

  -- Avisos de estoque: o pedido passa do estoque do sistema (não bloqueia).
  SELECT COALESCE(jsonb_agg(jsonb_build_object('produto_id', pr.id, 'descricao', pr.descricao,
                                               'pedido', q.qtd, 'estoque', pr.estoque_atual) ORDER BY pr.descricao, pr.id), '[]'::jsonb)
    INTO v_avisos
    FROM (SELECT produto_id, sum(quantidade) AS qtd FROM public.venda_itens WHERE venda_id = v.id GROUP BY produto_id) q
    JOIN public.produtos pr ON pr.id = q.produto_id
   WHERE q.qtd > pr.estoque_atual;

  RETURN jsonb_build_object(
    'subtotal', v_subtotal, 'desconto', v_desconto, 'taxa_entrega', v_taxa, 'taxa_servico', v_servico,
    'total', v_total, 'pago', v_pago, 'falta', v_total - v_pago, 'troco', v_troco,
    'limite_desconto', v_limite, 'desconto_efetivo', v_efetivo, 'motivos', to_jsonb(v_motivos),
    'fiado', v_fiado_json, 'avisos_estoque', v_avisos, 'total_original', v_original);
END;
$$;
REVOKE ALL ON FUNCTION public.venda_calcular(uuid, jsonb, numeric, numeric, boolean, uuid) FROM PUBLIC, anon, authenticated;

-- 10) Interna: grava os lançamentos da venda já conferida e travada. Uma linha de pagamento por
--     parte; cada parte que não é fiado vira um movimento de caixa; a parte fiado vira débito;
--     o estoque baixa por produto, em ordem de id.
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

-- 11) Pública: as contas para a tela de pagamento, sem gravar. Equipe e loja ativa.
CREATE OR REPLACE FUNCTION public.venda_conferir_finalizacao(_venda_id uuid, _pagamentos jsonb, _desconto numeric DEFAULT 0,
                                                             _taxa_entrega numeric DEFAULT 0, _cobrar_servico boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v public.vendas%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v FROM public.vendas WHERE id = _venda_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste estabelecimento.'; END IF;
  PERFORM public.exigir_deposito_ativo(v.deposito_id);
  IF v.status <> 'aberta' THEN RAISE EXCEPTION 'Venda já finalizada ou cancelada.'; END IF;
  RETURN public.venda_calcular(v.id, _pagamentos, _desconto, _taxa_entrega, _cobrar_servico, auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION public.venda_conferir_finalizacao(uuid, jsonb, numeric, numeric, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_conferir_finalizacao(uuid, jsonb, numeric, numeric, boolean) TO authenticated;

-- 12) Pública: finalizar numa transação só. Um código do gerente cobre todos os motivos da venda.
--     A venda vai para o caixa aberto agora (a comanda de um caixa já fechado vem junto).
DROP FUNCTION IF EXISTS public.finalizar_venda(uuid, text, numeric, numeric);
CREATE OR REPLACE FUNCTION public.finalizar_venda(_venda_id uuid, _pagamentos jsonb, _desconto numeric DEFAULT 0,
                                                  _taxa_entrega numeric DEFAULT 0, _cobrar_servico boolean DEFAULT false,
                                                  _autorizacao text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v public.vendas%rowtype;
  v_sessao uuid;
  c jsonb;
  v_total numeric(12,2); v_pago numeric(12,2);
  v_formas text[];
  v_recebido numeric;
  v_motivos text[];
  v_responsavel uuid;
  v_valores jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  -- 1) Trava a venda: a segunda finalização espera a primeira e recebe a mensagem.
  SELECT * INTO v FROM public.vendas WHERE id = _venda_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste estabelecimento.'; END IF;
  PERFORM public.exigir_deposito_ativo(v.deposito_id);
  IF v.status <> 'aberta' THEN RAISE EXCEPTION 'Venda já finalizada ou cancelada.'; END IF;
  -- 2) Caixa aberto agora (FOR SHARE: o fechamento espera esta finalização).
  SELECT id INTO v_sessao FROM public.caixa_sessoes
   WHERE deposito_id = v.deposito_id AND status = 'aberta'
   ORDER BY aberto_em DESC LIMIT 1
   FOR SHARE;
  IF v_sessao IS NULL THEN RAISE EXCEPTION 'Abra o caixa antes de finalizar a venda.'; END IF;
  -- 3) Entrega da equipe precisa da taxa calculada pelo servidor.
  IF v.tipo = 'entrega' AND v.taxa_calculada_em IS NULL THEN
    RAISE EXCEPTION 'Calcule a taxa de entrega do endereço antes de finalizar.';
  END IF;
  -- 3b) Com parte no fiado, trava o cliente (depois do caixa) antes de ler o saldo: duas vendas
  --     fiado do mesmo cliente ao mesmo tempo ficam em fila, e a segunda lê o saldo com a
  --     primeira, para as duas juntas não passarem do limite sem o gerente.
  IF jsonb_typeof(_pagamentos) = 'array'
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(_pagamentos) x WHERE x->>'forma' = 'fiado') THEN
    PERFORM 1 FROM public.clientes WHERE id = v.cliente_id FOR NO KEY UPDATE;
  END IF;
  -- 4) Contas e a soma dos pagamentos.
  c := public.venda_calcular(v.id, _pagamentos, _desconto, _taxa_entrega, _cobrar_servico, auth.uid());
  v_total := (c->>'total')::numeric;
  v_pago := (c->>'pago')::numeric;
  IF v_pago <> v_total THEN
    RAISE EXCEPTION 'A soma dos pagamentos (R$ %) não bate com o total (R$ %).',
      replace(to_char(v_pago, 'FM999999999990.00'), '.', ','), replace(to_char(v_total, 'FM999999999990.00'), '.', ',');
  END IF;
  -- 5) Autorização do gerente (a venda já está travada). O código vale só até os valores
  --    autorizados: desconto não maior, taxa de entrega não menor, saldo devedor do fiado
  --    depois da venda não maior e total da venda reaberta não menor que os da autorização.
  v_motivos := ARRAY(SELECT jsonb_array_elements_text(c->'motivos'));
  v_responsavel := public.autorizacao_consumir(_autorizacao, auth.uid(), v.deposito_id, 'venda', v.id, 'finalizar', v_motivos);
  IF v_responsavel IS NOT NULL AND v_responsavel IS DISTINCT FROM auth.uid() THEN
    SELECT a.valores INTO v_valores FROM public.caixa_autorizacoes a
     WHERE a.token_hash = encode(extensions.digest(_autorizacao, 'sha256'), 'hex');
    IF ('desconto_acima_limite' = ANY(v_motivos)
        AND (jsonb_typeof(v_valores->'desconto') IS DISTINCT FROM 'number'
             OR (c->>'desconto')::numeric > (v_valores->>'desconto')::numeric))
       OR ('taxa_entrega_reduzida' = ANY(v_motivos)
        AND (jsonb_typeof(v_valores->'taxa_entrega') IS DISTINCT FROM 'number'
             OR (c->>'taxa_entrega')::numeric < (v_valores->>'taxa_entrega')::numeric))
       OR ('fiado_acima_limite' = ANY(v_motivos)
        AND (jsonb_typeof(v_valores->'fiado') IS DISTINCT FROM 'number'
             OR (c->'fiado'->>'depois')::numeric > (v_valores->>'fiado')::numeric))
       OR ('total_menor_que_original' = ANY(v_motivos)
        AND (jsonb_typeof(v_valores->'total_minimo') IS DISTINCT FROM 'number'
             OR v_total < (v_valores->>'total_minimo')::numeric)) THEN
      RAISE EXCEPTION 'A autorização do gerente não cobre este valor.';
    END IF;
  END IF;
  -- 6) A venda fecha no caixa aberto.
  SELECT array_agg(DISTINCT x->>'forma') INTO v_formas FROM jsonb_array_elements(_pagamentos) x;
  SELECT sum((x->>'recebido')::numeric) INTO v_recebido FROM jsonb_array_elements(_pagamentos) x
   WHERE x->>'forma' = 'dinheiro' AND jsonb_typeof(x->'recebido') = 'number';
  UPDATE public.vendas
     SET status = 'finalizada', sessao_caixa_id = v_sessao,
         subtotal = (c->>'subtotal')::numeric, desconto = (c->>'desconto')::numeric,
         taxa_entrega = (c->>'taxa_entrega')::numeric, taxa_servico = (c->>'taxa_servico')::numeric,
         total = v_total,
         forma_pagamento = CASE WHEN cardinality(v_formas) = 1 THEN v_formas[1] ELSE 'misto' END,
         valor_recebido = v_recebido,
         finalizada_em = now()
   WHERE id = v.id;
  -- 7) Pagamentos, caixa, fiado e estoque.
  PERFORM public.venda_lancar(v.id, auth.uid(), v_sessao, _pagamentos);
  RETURN jsonb_build_object('venda_id', v.id, 'total', v_total, 'troco', (c->>'troco')::numeric);
END;
$$;
REVOKE ALL ON FUNCTION public.finalizar_venda(uuid, jsonb, numeric, numeric, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalizar_venda(uuid, jsonb, numeric, numeric, boolean, text) TO authenticated;

-- 13) Backfill dos dados que já existem (no banco local, o seed-bloco2.sql chama de novo
--     depois do seed).
SELECT public.bloco2_migrar_pagamentos();
