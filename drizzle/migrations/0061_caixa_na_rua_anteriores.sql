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
