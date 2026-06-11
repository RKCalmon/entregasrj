
-- Tabela de extrato/conta corrente do cliente
CREATE TABLE public.cliente_lancamentos (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('debito','credito')),
  valor NUMERIC(12,2) NOT NULL CHECK (valor > 0),
  descricao TEXT,
  venda_id UUID REFERENCES public.vendas(id) ON DELETE SET NULL,
  forma_pagamento TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_cli_lanc_cliente ON public.cliente_lancamentos(cliente_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.cliente_lancamentos TO authenticated;
GRANT ALL ON public.cliente_lancamentos TO service_role;

ALTER TABLE public.cliente_lancamentos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Autenticados gerenciam lancamentos" ON public.cliente_lancamentos
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- View de saldo devedor por cliente
CREATE OR REPLACE VIEW public.v_cliente_saldo AS
  SELECT c.id AS cliente_id,
         COALESCE(SUM(CASE WHEN l.tipo='debito' THEN l.valor ELSE -l.valor END),0)::NUMERIC(12,2) AS saldo
    FROM public.clientes c
    LEFT JOIN public.cliente_lancamentos l ON l.cliente_id = c.id
   GROUP BY c.id;
GRANT SELECT ON public.v_cliente_saldo TO authenticated, service_role;

-- Substitui finalizar_venda para gerar lançamento de fiado
CREATE OR REPLACE FUNCTION public.finalizar_venda(_venda_id uuid, _forma_pagamento text, _desconto numeric DEFAULT 0, _taxa_entrega numeric DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_item RECORD;
  v_subtotal NUMERIC := 0;
  v_total NUMERIC;
  v_sessao UUID;
  v_status TEXT;
  v_cliente UUID;
  v_numero INT;
BEGIN
  SELECT status, sessao_caixa_id, cliente_id, numero
    INTO v_status, v_sessao, v_cliente, v_numero
    FROM public.vendas WHERE id = _venda_id;
  IF v_status IS NULL THEN RAISE EXCEPTION 'Venda não encontrada'; END IF;
  IF v_status = 'finalizada' THEN RAISE EXCEPTION 'Venda já finalizada'; END IF;

  SELECT COALESCE(SUM(quantidade * preco_unitario),0) INTO v_subtotal
    FROM public.venda_itens WHERE venda_id = _venda_id;
  IF v_subtotal <= 0 THEN RAISE EXCEPTION 'Venda sem itens'; END IF;

  v_total := v_subtotal - COALESCE(_desconto,0) + COALESCE(_taxa_entrega,0);

  IF _forma_pagamento = 'fiado' AND v_cliente IS NULL THEN
    RAISE EXCEPTION 'Venda no fiado exige cliente identificado';
  END IF;

  UPDATE public.vendas
     SET status='finalizada', subtotal=v_subtotal,
         desconto=COALESCE(_desconto,0), taxa_entrega=COALESCE(_taxa_entrega,0),
         total=v_total, forma_pagamento=_forma_pagamento, finalizada_em=now()
   WHERE id=_venda_id;

  FOR v_item IN SELECT produto_id, quantidade FROM public.venda_itens WHERE venda_id=_venda_id LOOP
    UPDATE public.produtos SET estoque_atual = estoque_atual - v_item.quantidade WHERE id=v_item.produto_id;
    INSERT INTO public.estoque_movimentos (produto_id, tipo, quantidade, venda_id, descricao, created_by)
      VALUES (v_item.produto_id, 'saida', v_item.quantidade, _venda_id, 'Venda finalizada', auth.uid());
  END LOOP;

  -- Fiado => não entra no caixa, mas gera lançamento devedor
  IF _forma_pagamento = 'fiado' THEN
    INSERT INTO public.cliente_lancamentos (cliente_id, tipo, valor, descricao, venda_id, forma_pagamento, created_by)
      VALUES (v_cliente, 'debito', v_total, 'Venda #' || v_numero || ' no fiado', _venda_id, 'fiado', auth.uid());
  ELSIF v_sessao IS NOT NULL THEN
    INSERT INTO public.caixa_movimentos (sessao_id, tipo, valor, descricao, venda_id, created_by)
      VALUES (v_sessao, 'venda', v_total, 'Venda #' || v_numero, _venda_id, auth.uid());
  END IF;

  RETURN _venda_id;
END; $function$;

-- RPC: registrar pagamento de fiado
CREATE OR REPLACE FUNCTION public.registrar_pagamento_fiado(_cliente_id uuid, _valor numeric, _forma_pagamento text, _descricao text DEFAULT NULL)
 RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_id UUID; v_sessao UUID;
BEGIN
  IF _valor IS NULL OR _valor <= 0 THEN RAISE EXCEPTION 'Valor inválido'; END IF;
  INSERT INTO public.cliente_lancamentos (cliente_id, tipo, valor, descricao, forma_pagamento, created_by)
    VALUES (_cliente_id, 'credito', _valor, COALESCE(_descricao,'Pagamento de fiado'), _forma_pagamento, auth.uid())
    RETURNING id INTO v_id;
  -- Entrada no caixa, se houver sessão aberta
  SELECT id INTO v_sessao FROM public.caixa_sessoes WHERE status='aberta' LIMIT 1;
  IF v_sessao IS NOT NULL THEN
    INSERT INTO public.caixa_movimentos (sessao_id, tipo, valor, descricao, created_by)
      VALUES (v_sessao, 'entrada', _valor, 'Pagamento de fiado — cliente ' || _cliente_id, auth.uid());
  END IF;
  RETURN v_id;
END; $$;
