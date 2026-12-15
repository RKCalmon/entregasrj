-- Comanda por texto livre: além de "Por mesa" e "Por cliente", a equipe identifica a comanda
-- com o texto que quiser (ex.: "Balcão 2", "João camisa azul"). Fica só em comandas (tipo mesa).
ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS comanda_nome text;
ALTER TABLE public.vendas DROP CONSTRAINT IF EXISTS vendas_comanda_nome_check;
ALTER TABLE public.vendas ADD CONSTRAINT vendas_comanda_nome_check
  CHECK (comanda_nome IS NULL OR (char_length(comanda_nome) BETWEEN 1 AND 40 AND comanda_nome = btrim(comanda_nome)));
COMMENT ON COLUMN public.vendas.comanda_nome IS 'Identificação livre da comanda (tipo mesa), digitada pela equipe ao abrir.';

-- venda_criar ganha _comanda_nome (opcional). A assinatura antiga sai para não haver duas
-- versões da função; quem chama sem o texto continua funcionando pelo valor padrão.
DROP FUNCTION IF EXISTS public.venda_criar(text, uuid, int, numeric);
CREATE OR REPLACE FUNCTION public.venda_criar(_tipo text, _cliente_id uuid DEFAULT NULL,
                                              _mesa_numero int DEFAULT NULL, _taxa_entrega numeric DEFAULT 0,
                                              _comanda_nome text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_dep uuid; v_caixa uuid; v_id uuid; v_nome text := NULLIF(btrim(_comanda_nome), '');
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
  IF v_nome IS NOT NULL AND char_length(v_nome) > 40 THEN
    RAISE EXCEPTION 'A identificação da comanda deve ter no máximo 40 caracteres.';
  END IF;
  IF _cliente_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.clientes WHERE id = _cliente_id AND deposito_id = v_dep AND ativo) THEN
    RAISE EXCEPTION 'Cliente não encontrado neste estabelecimento.';
  END IF;
  SELECT id INTO v_caixa FROM public.caixa_sessoes
   WHERE deposito_id = v_dep AND status = 'aberta'
   ORDER BY aberto_em DESC LIMIT 1;
  INSERT INTO public.vendas (tipo, status, cliente_id, mesa_numero, comanda_nome, sessao_caixa_id, vendedor_id, taxa_entrega, deposito_id)
  VALUES (_tipo, 'aberta', _cliente_id,
          CASE WHEN _tipo = 'mesa' THEN _mesa_numero END,
          CASE WHEN _tipo = 'mesa' THEN v_nome END,
          v_caixa, auth.uid(),
          CASE WHEN _tipo = 'entrega' THEN round(COALESCE(_taxa_entrega, 0), 2) ELSE 0 END,
          v_dep)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_criar(text, uuid, int, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_criar(text, uuid, int, numeric, text) TO authenticated;
