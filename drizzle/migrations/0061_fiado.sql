-- Bloco 2, Task 8: pagamento de fiado com forma, caixa aberto e chave única contra clique duplo.
-- Pagar mais do que deve é aceito (o saldo fica negativo = crédito do cliente); o limite de fiado
-- vale só na compra (finalizar_venda, 0059). Idempotente.

-- 1) Colunas novas: a chave do pagamento (única por loja) e o lançamento que este compensa.
ALTER TABLE public.cliente_lancamentos ADD COLUMN IF NOT EXISTS chave uuid;
ALTER TABLE public.cliente_lancamentos ADD COLUMN IF NOT EXISTS estorno_de uuid REFERENCES public.cliente_lancamentos(id);
CREATE UNIQUE INDEX IF NOT EXISTS cliente_lancamentos_chave_unica
  ON public.cliente_lancamentos (deposito_id, chave) WHERE chave IS NOT NULL;
CREATE INDEX IF NOT EXISTS cliente_lancamentos_estorno_de_idx ON public.cliente_lancamentos (estorno_de);

-- O lançamento compensado é da mesma loja (mesmo gatilho de isolamento, com a coluna nova).
DROP TRIGGER IF EXISTS trg_dep_cli_lanc ON public.cliente_lancamentos;
CREATE TRIGGER trg_dep_cli_lanc BEFORE INSERT OR UPDATE ON public.cliente_lancamentos
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('cliente_id', 'clientes', 'venda_id', 'vendas',
                                                         'estorno_de', 'cliente_lancamentos');

-- 2) Débito de fiado só para cliente autorizado, como antes (0019). Exceção: o débito que
--    compensa um crédito do mesmo cliente (estorno_de) não é compra nova e passa mesmo com o
--    fiado revogado, para o histórico ficar intacto. Essa exceção tem teto: o crédito original
--    fica travado e a soma dos débitos que o compensam (este incluído, no INSERT e no UPDATE)
--    não passa do valor dele, para o estorno_de não virar compra fiada sem autorização.
CREATE OR REPLACE FUNCTION public.validar_autorizacao_debito_fiado()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $$
DECLARE
  o public.cliente_lancamentos%rowtype;
  v_outros numeric(12,2);
BEGIN
  IF NEW.tipo = 'debito' THEN
    IF TG_OP = 'UPDATE' AND OLD.tipo = 'debito' AND OLD.cliente_id IS NOT DISTINCT FROM NEW.cliente_id
       AND OLD.deposito_id IS NOT DISTINCT FROM NEW.deposito_id AND NEW.valor <= OLD.valor
       AND OLD.estorno_de IS NOT DISTINCT FROM NEW.estorno_de THEN
      RETURN NEW;
    END IF;
    IF NEW.estorno_de IS NOT NULL THEN
      SELECT * INTO o FROM public.cliente_lancamentos WHERE id = NEW.estorno_de FOR UPDATE;
      IF NOT FOUND OR o.tipo <> 'credito' OR o.cliente_id IS DISTINCT FROM NEW.cliente_id
         OR o.deposito_id IS DISTINCT FROM NEW.deposito_id THEN
        RAISE EXCEPTION 'Estorno de fiado inválido.';
      END IF;
      SELECT COALESCE(sum(valor), 0) INTO v_outros FROM public.cliente_lancamentos
       WHERE estorno_de = o.id AND tipo = 'debito' AND id IS DISTINCT FROM NEW.id;
      IF NEW.valor + v_outros > o.valor THEN
        RAISE EXCEPTION 'O estorno passa do valor do pagamento (resta R$ %).',
          replace(to_char(GREATEST(o.valor - v_outros, 0), 'FM999999999990.00'), '.', ',');
      END IF;
      RETURN NEW;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.clientes
                    WHERE id = NEW.cliente_id AND deposito_id = NEW.deposito_id AND pode_comprar_fiado) THEN
      RAISE EXCEPTION 'Este cliente não está autorizado a comprar fiado.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validar_autorizacao_debito_fiado() FROM PUBLIC, anon, authenticated;

-- 3) Backfill: pagamento de fiado antigo sem forma (crédito sem venda) vira "sem_forma", e o
--    movimento de caixa ligado a ele também. Esses valores não entram em fechamento nenhum.
--    Interno e idempotente: só pega as linhas ainda sem forma. Para se sobrar uma forma
--    desconhecida, antes de a regra de formas (passo 4) recusar a migração sem dizer qual.
CREATE OR REPLACE FUNCTION public.bloco2_migrar_fiado()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  n_lanc int := 0;
  n_mov int := 0;
  v_forma text;
BEGIN
  UPDATE public.cliente_lancamentos
     SET forma_pagamento = 'sem_forma'
   WHERE tipo = 'credito' AND venda_id IS NULL
     AND (forma_pagamento IS NULL OR btrim(forma_pagamento) = '');
  GET DIAGNOSTICS n_lanc = ROW_COUNT;

  UPDATE public.caixa_movimentos m
     SET forma = 'sem_forma'
   WHERE m.cliente_lancamento_id IS NOT NULL
     AND m.forma IS DISTINCT FROM 'sem_forma'
     AND EXISTS (SELECT 1 FROM public.cliente_lancamentos l
                  WHERE l.id = m.cliente_lancamento_id AND l.forma_pagamento = 'sem_forma');
  GET DIAGNOSTICS n_mov = ROW_COUNT;

  SELECT forma_pagamento INTO v_forma FROM public.cliente_lancamentos
   WHERE forma_pagamento IS NOT NULL
     AND forma_pagamento NOT IN ('dinheiro','pix','debito','credito','fiado','sem_forma')
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Forma de pagamento desconhecida em cliente_lancamentos: %', v_forma;
  END IF;

  RETURN jsonb_build_object('cliente_lancamentos', n_lanc, 'caixa_movimentos', n_mov);
END;
$$;
REVOKE ALL ON FUNCTION public.bloco2_migrar_fiado() FROM PUBLIC, anon, authenticated;

SELECT public.bloco2_migrar_fiado();

-- 4) Formas aceitas no lançamento (depois do backfill).
ALTER TABLE public.cliente_lancamentos DROP CONSTRAINT IF EXISTS cliente_lancamentos_forma_pagamento_check;
ALTER TABLE public.cliente_lancamentos ADD CONSTRAINT cliente_lancamentos_forma_pagamento_check
  CHECK (forma_pagamento IS NULL OR forma_pagamento IN ('dinheiro','pix','debito','credito','fiado','sem_forma'));

-- 5) Pagamento de fiado (assinatura nova, com a chave gerada pela tela). Devolve
--    {lancamento_id, saldo_depois, repetido}. A mesma chave devolve o lançamento já gravado com
--    repetido = true e não grava nada; duas chamadas ao mesmo tempo com a mesma chave gravam uma
--    vez só (o INSERT ... ON CONFLICT espera a outra transação e depois lê a linha dela).
DROP FUNCTION IF EXISTS public.registrar_pagamento_fiado(uuid, numeric, text, text);
CREATE OR REPLACE FUNCTION public.registrar_pagamento_fiado(_cliente_id uuid, _valor numeric, _forma_pagamento text,
                                                            _chave uuid, _descricao text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_dep uuid;
  v_nome text;
  v_valor numeric(12,2);
  v_sessao uuid;
  v_id uuid;
  v_existente public.cliente_lancamentos%rowtype;
BEGIN
  -- 1) Equipe e a loja do cliente.
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  SELECT deposito_id, nome INTO v_dep, v_nome FROM public.clientes WHERE id = _cliente_id;
  PERFORM public.exigir_deposito_ativo(v_dep);

  -- 2) Chave.
  IF _chave IS NULL THEN RAISE EXCEPTION 'Chave do pagamento ausente.'; END IF;

  -- 3) Chave já usada na loja: devolve o lançamento existente, sem gravar nada.
  SELECT * INTO v_existente FROM public.cliente_lancamentos WHERE deposito_id = v_dep AND chave = _chave;
  IF FOUND THEN
    IF v_existente.cliente_id IS DISTINCT FROM _cliente_id THEN RAISE EXCEPTION 'Chave do pagamento já usada.'; END IF;
    RETURN jsonb_build_object('lancamento_id', v_existente.id,
                              'saldo_depois', public.cliente_saldo_fiado(_cliente_id), 'repetido', true);
  END IF;

  -- 4) Forma.
  IF _forma_pagamento IS NULL OR _forma_pagamento NOT IN ('dinheiro','pix','debito','credito') THEN
    RAISE EXCEPTION 'Informe a forma de pagamento.';
  END IF;

  -- 5) Valor.
  IF _valor IS NULL OR round(_valor, 2) <= 0 THEN RAISE EXCEPTION 'Valor inválido.'; END IF;
  v_valor := round(_valor, 2);

  -- 6) Caixa aberto da loja (travado contra o fechamento até o fim desta transação).
  SELECT id INTO v_sessao FROM public.caixa_sessoes
   WHERE deposito_id = v_dep AND status = 'aberta'
   LIMIT 1
   FOR SHARE;
  IF v_sessao IS NULL THEN RAISE EXCEPTION 'Abra o caixa antes de receber o fiado.'; END IF;

  -- 7) Crédito com a chave e a entrada no caixa com a forma.
  INSERT INTO public.cliente_lancamentos (cliente_id, tipo, valor, descricao, forma_pagamento, chave, created_by, deposito_id)
  VALUES (_cliente_id, 'credito', v_valor, COALESCE(NULLIF(btrim(_descricao), ''), 'Pagamento de fiado'),
          _forma_pagamento, _chave, auth.uid(), v_dep)
  ON CONFLICT (deposito_id, chave) WHERE chave IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    -- Outra chamada com a mesma chave gravou primeiro.
    SELECT * INTO v_existente FROM public.cliente_lancamentos WHERE deposito_id = v_dep AND chave = _chave;
    IF v_existente.cliente_id IS DISTINCT FROM _cliente_id THEN RAISE EXCEPTION 'Chave do pagamento já usada.'; END IF;
    RETURN jsonb_build_object('lancamento_id', v_existente.id,
                              'saldo_depois', public.cliente_saldo_fiado(_cliente_id), 'repetido', true);
  END IF;
  INSERT INTO public.caixa_movimentos (sessao_id, tipo, forma, valor, descricao, cliente_lancamento_id, created_by, deposito_id)
  VALUES (v_sessao, 'entrada', _forma_pagamento, v_valor, 'Pagamento de fiado — ' || COALESCE(v_nome, 'cliente'),
          v_id, auth.uid(), v_dep);

  RETURN jsonb_build_object('lancamento_id', v_id,
                            'saldo_depois', public.cliente_saldo_fiado(_cliente_id), 'repetido', false);
END;
$$;
REVOKE ALL ON FUNCTION public.registrar_pagamento_fiado(uuid, numeric, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_pagamento_fiado(uuid, numeric, text, uuid, text) TO authenticated;
