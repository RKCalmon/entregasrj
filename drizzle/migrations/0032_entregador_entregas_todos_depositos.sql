CREATE OR REPLACE FUNCTION public.entregador_da_entrega(_entrega uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id JOIN public.cargos c ON c.id=f.cargo_id WHERE e.id=_entrega AND f.deposito_id=e.deposito_id AND f.user_id=auth.uid() AND f.ativo AND lower(c.nome)='entregador' AND NOT public.has_role(auth.uid(),'cliente'));
$$;

CREATE OR REPLACE FUNCTION public.entregador_minhas_entregas(_historico boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT coalesce(jsonb_agg(x ORDER BY CASE WHEN _historico THEN -extract(epoch FROM coalesce(x.entregue_em, x.created_at)) ELSE extract(epoch FROM x.created_at) END), '[]'::jsonb)
 FROM (
  SELECT e.id,e.status,e.destinatario,e.telefone,e.logradouro,e.numero,e.complemento,e.bairro,e.cidade,e.uf,e.referencia,e.entregue_em,e.created_at,e.aceite,
         e.deposito_id, d.nome AS deposito_nome, jsonb_build_object('numero', v.numero) AS venda
  FROM public.entregas e
  JOIN public.funcionarios f ON f.id=e.entregador_id AND f.deposito_id=e.deposito_id
  JOIN public.cargos c ON c.id=f.cargo_id
  LEFT JOIN public.depositos d ON d.id=e.deposito_id
  LEFT JOIN public.vendas v ON v.id=e.venda_id
  WHERE auth.uid() IS NOT NULL AND f.user_id=auth.uid() AND f.ativo AND lower(c.nome)='entregador'
    AND NOT public.has_role(auth.uid(),'cliente')
    AND (CASE WHEN _historico THEN e.status::text = 'entregue' ELSE e.status::text IN ('pendente','recebido','preparando','em_rota') END)
 ) x;
$$;
REVOKE ALL ON FUNCTION public.entregador_minhas_entregas(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.entregador_minhas_entregas(boolean) TO authenticated;