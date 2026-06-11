
-- ============ CAIXA ============
CREATE TABLE public.caixa_sessoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aberto_por UUID NOT NULL REFERENCES public.profiles(id),
  fechado_por UUID REFERENCES public.profiles(id),
  aberto_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  fechado_em TIMESTAMPTZ,
  valor_abertura NUMERIC(12,2) NOT NULL DEFAULT 0,
  valor_fechamento NUMERIC(12,2),
  valor_esperado NUMERIC(12,2),
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','fechada')),
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.caixa_sessoes TO authenticated;
GRANT ALL ON public.caixa_sessoes TO service_role;
ALTER TABLE public.caixa_sessoes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Autenticados gerenciam caixa" ON public.caixa_sessoes FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE TRIGGER trg_caixa_sessoes_updated BEFORE UPDATE ON public.caixa_sessoes FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TABLE public.caixa_movimentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sessao_id UUID NOT NULL REFERENCES public.caixa_sessoes(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada','saida','sangria','suprimento','venda')),
  valor NUMERIC(12,2) NOT NULL,
  descricao TEXT,
  venda_id UUID,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.caixa_movimentos TO authenticated;
GRANT ALL ON public.caixa_movimentos TO service_role;
ALTER TABLE public.caixa_movimentos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Autenticados gerenciam movimentos" ON public.caixa_movimentos FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ============ VENDAS ============
CREATE SEQUENCE public.vendas_numero_seq START 1;

CREATE TABLE public.vendas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero INTEGER NOT NULL UNIQUE DEFAULT nextval('public.vendas_numero_seq'),
  tipo TEXT NOT NULL CHECK (tipo IN ('balcao','mesa','entrega')),
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','finalizada','cancelada')),
  cliente_id UUID REFERENCES public.clientes(id),
  mesa_numero INTEGER,
  sessao_caixa_id UUID REFERENCES public.caixa_sessoes(id),
  vendedor_id UUID REFERENCES public.profiles(id),
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
  desconto NUMERIC(12,2) NOT NULL DEFAULT 0,
  taxa_entrega NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  forma_pagamento TEXT,
  observacoes TEXT,
  finalizada_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER SEQUENCE public.vendas_numero_seq OWNED BY public.vendas.numero;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vendas TO authenticated;
GRANT ALL ON public.vendas TO service_role;
GRANT USAGE ON SEQUENCE public.vendas_numero_seq TO authenticated, service_role;
ALTER TABLE public.vendas ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Autenticados gerenciam vendas" ON public.vendas FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE TRIGGER trg_vendas_updated BEFORE UPDATE ON public.vendas FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX idx_vendas_status ON public.vendas(status);
CREATE INDEX idx_vendas_tipo ON public.vendas(tipo);
CREATE INDEX idx_vendas_sessao ON public.vendas(sessao_caixa_id);

CREATE TABLE public.venda_itens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venda_id UUID NOT NULL REFERENCES public.vendas(id) ON DELETE CASCADE,
  produto_id UUID NOT NULL REFERENCES public.produtos(id),
  quantidade NUMERIC(12,3) NOT NULL CHECK (quantidade > 0),
  preco_unitario NUMERIC(12,2) NOT NULL,
  subtotal NUMERIC(12,2) GENERATED ALWAYS AS (quantidade * preco_unitario) STORED,
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.venda_itens TO authenticated;
GRANT ALL ON public.venda_itens TO service_role;
ALTER TABLE public.venda_itens ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Autenticados gerenciam itens" ON public.venda_itens FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE INDEX idx_venda_itens_venda ON public.venda_itens(venda_id);

-- ============ ENTREGAS ============
CREATE TABLE public.entregas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venda_id UUID NOT NULL UNIQUE REFERENCES public.vendas(id) ON DELETE CASCADE,
  destinatario TEXT,
  telefone TEXT,
  cep TEXT,
  logradouro TEXT,
  numero TEXT,
  complemento TEXT,
  bairro TEXT,
  cidade TEXT,
  uf TEXT,
  referencia TEXT,
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','em_rota','entregue','cancelada')),
  entregador_id UUID REFERENCES public.profiles(id),
  saiu_em TIMESTAMPTZ,
  entregue_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.entregas TO authenticated;
GRANT ALL ON public.entregas TO service_role;
ALTER TABLE public.entregas ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Autenticados gerenciam entregas" ON public.entregas FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE TRIGGER trg_entregas_updated BEFORE UPDATE ON public.entregas FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- ============ ESTOQUE MOVIMENTOS ============
CREATE TABLE public.estoque_movimentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  produto_id UUID NOT NULL REFERENCES public.produtos(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada','saida','ajuste')),
  quantidade NUMERIC(12,3) NOT NULL,
  venda_id UUID REFERENCES public.vendas(id) ON DELETE SET NULL,
  descricao TEXT,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.estoque_movimentos TO authenticated;
GRANT ALL ON public.estoque_movimentos TO service_role;
ALTER TABLE public.estoque_movimentos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Autenticados gerenciam estoque mov" ON public.estoque_movimentos FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE INDEX idx_estoque_mov_produto ON public.estoque_movimentos(produto_id);

-- ============ FUNÇÕES ============
CREATE OR REPLACE FUNCTION public.abrir_caixa(_valor_abertura NUMERIC, _observacoes TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_aberta UUID;
BEGIN
  SELECT id INTO v_aberta FROM public.caixa_sessoes WHERE status = 'aberta' LIMIT 1;
  IF v_aberta IS NOT NULL THEN RAISE EXCEPTION 'Já existe um caixa aberto'; END IF;
  INSERT INTO public.caixa_sessoes (aberto_por, valor_abertura, observacoes)
    VALUES (auth.uid(), COALESCE(_valor_abertura,0), _observacoes)
    RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.fechar_caixa(_sessao_id UUID, _valor_fechamento NUMERIC, _observacoes TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_esperado NUMERIC;
BEGIN
  SELECT COALESCE(s.valor_abertura,0)
    + COALESCE((SELECT SUM(CASE WHEN tipo IN ('entrada','suprimento','venda') THEN valor
                                WHEN tipo IN ('saida','sangria') THEN -valor END)
                FROM public.caixa_movimentos WHERE sessao_id = s.id),0)
  INTO v_esperado
  FROM public.caixa_sessoes s WHERE s.id = _sessao_id;

  UPDATE public.caixa_sessoes
    SET status = 'fechada',
        fechado_em = now(),
        fechado_por = auth.uid(),
        valor_fechamento = _valor_fechamento,
        valor_esperado = v_esperado,
        observacoes = COALESCE(_observacoes, observacoes)
    WHERE id = _sessao_id AND status = 'aberta';
  RETURN _sessao_id;
END; $$;

CREATE OR REPLACE FUNCTION public.finalizar_venda(
  _venda_id UUID,
  _forma_pagamento TEXT,
  _desconto NUMERIC DEFAULT 0,
  _taxa_entrega NUMERIC DEFAULT 0
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item RECORD;
  v_subtotal NUMERIC := 0;
  v_total NUMERIC;
  v_sessao UUID;
  v_status TEXT;
BEGIN
  SELECT status, sessao_caixa_id INTO v_status, v_sessao FROM public.vendas WHERE id = _venda_id;
  IF v_status IS NULL THEN RAISE EXCEPTION 'Venda não encontrada'; END IF;
  IF v_status = 'finalizada' THEN RAISE EXCEPTION 'Venda já finalizada'; END IF;

  SELECT COALESCE(SUM(quantidade * preco_unitario),0) INTO v_subtotal
    FROM public.venda_itens WHERE venda_id = _venda_id;
  IF v_subtotal <= 0 THEN RAISE EXCEPTION 'Venda sem itens'; END IF;

  v_total := v_subtotal - COALESCE(_desconto,0) + COALESCE(_taxa_entrega,0);

  UPDATE public.vendas
    SET status = 'finalizada',
        subtotal = v_subtotal,
        desconto = COALESCE(_desconto,0),
        taxa_entrega = COALESCE(_taxa_entrega,0),
        total = v_total,
        forma_pagamento = _forma_pagamento,
        finalizada_em = now()
    WHERE id = _venda_id;

  -- baixa estoque
  FOR v_item IN SELECT produto_id, quantidade FROM public.venda_itens WHERE venda_id = _venda_id LOOP
    UPDATE public.produtos SET estoque_atual = estoque_atual - v_item.quantidade WHERE id = v_item.produto_id;
    INSERT INTO public.estoque_movimentos (produto_id, tipo, quantidade, venda_id, descricao, created_by)
      VALUES (v_item.produto_id, 'saida', v_item.quantidade, _venda_id, 'Venda finalizada', auth.uid());
  END LOOP;

  -- registra no caixa se houver sessão
  IF v_sessao IS NOT NULL THEN
    INSERT INTO public.caixa_movimentos (sessao_id, tipo, valor, descricao, venda_id, created_by)
      VALUES (v_sessao, 'venda', v_total, 'Venda #' || (SELECT numero FROM public.vendas WHERE id = _venda_id), _venda_id, auth.uid());
  END IF;

  RETURN _venda_id;
END; $$;

CREATE OR REPLACE FUNCTION public.cancelar_venda(_venda_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_item RECORD; v_status TEXT;
BEGIN
  IF NOT public.is_admin_or_manager(auth.uid()) THEN
    RAISE EXCEPTION 'Apenas administradores podem cancelar vendas';
  END IF;
  SELECT status INTO v_status FROM public.vendas WHERE id = _venda_id;
  IF v_status = 'cancelada' THEN RETURN _venda_id; END IF;

  IF v_status = 'finalizada' THEN
    -- estorna estoque
    FOR v_item IN SELECT produto_id, quantidade FROM public.venda_itens WHERE venda_id = _venda_id LOOP
      UPDATE public.produtos SET estoque_atual = estoque_atual + v_item.quantidade WHERE id = v_item.produto_id;
      INSERT INTO public.estoque_movimentos (produto_id, tipo, quantidade, venda_id, descricao, created_by)
        VALUES (v_item.produto_id, 'entrada', v_item.quantidade, _venda_id, 'Cancelamento de venda', auth.uid());
    END LOOP;
  END IF;
  UPDATE public.vendas SET status = 'cancelada' WHERE id = _venda_id;
  RETURN _venda_id;
END; $$;
