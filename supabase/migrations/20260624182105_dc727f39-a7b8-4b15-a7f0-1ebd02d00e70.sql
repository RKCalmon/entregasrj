
ALTER TABLE public.caixa_sessoes ADD COLUMN IF NOT EXISTS numero_dia INT;

CREATE OR REPLACE FUNCTION public.fechar_caixa(_sessao_id uuid, _valor_fechamento numeric, _observacoes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_esperado NUMERIC;
  v_numero INT;
  v_data DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  SELECT COALESCE(s.valor_abertura,0)
    + COALESCE((SELECT SUM(CASE WHEN tipo IN ('entrada','suprimento','venda') THEN valor
                                WHEN tipo IN ('saida','sangria') THEN -valor END)
                FROM public.caixa_movimentos WHERE sessao_id = s.id),0)
  INTO v_esperado
  FROM public.caixa_sessoes s WHERE s.id = _sessao_id;

  SELECT COALESCE(MAX(numero_dia), 0) + 1 INTO v_numero
    FROM public.caixa_sessoes
    WHERE (fechado_em AT TIME ZONE 'America/Sao_Paulo')::date = v_data;

  UPDATE public.caixa_sessoes
    SET status = 'fechada',
        fechado_em = now(),
        fechado_por = auth.uid(),
        valor_fechamento = _valor_fechamento,
        valor_esperado = v_esperado,
        numero_dia = v_numero,
        observacoes = COALESCE(_observacoes, observacoes)
    WHERE id = _sessao_id AND status = 'aberta';
  RETURN _sessao_id;
END; $function$;
