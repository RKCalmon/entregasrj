CREATE OR REPLACE FUNCTION public.rastreio_publico(_token text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE resultado jsonb;
BEGIN
 IF _token IS NULL OR _token !~ '^[a-f0-9]{64}$' THEN RETURN jsonb_build_object('ativo',false); END IF;
 SELECT jsonb_build_object('ativo',true,'status',e.status,'numero',v.numero,'destino',concat_ws(', ',NULLIF(e.logradouro,''),NULLIF(e.numero,''),NULLIF(e.bairro,''),NULLIF(e.cidade,''),NULLIF(e.uf,'')), 'destino_lat',r.destino_lat,'destino_lng',r.destino_lng,'latitude',r.latitude,'longitude',r.longitude,'atualizado_em',r.atualizado_em,'disponivel',COALESCE(r.atualizado_em BETWEEN now()-interval '35 seconds' AND now() AND r.latitude IS NOT NULL AND r.longitude IS NOT NULL,false)) INTO resultado
 FROM public.entrega_rastreios r JOIN public.entregas e ON e.id=r.entrega_id JOIN public.vendas v ON v.id=e.venda_id WHERE r.token=_token AND r.ativo AND r.expira_em>now() AND e.status='em_rota';
 RETURN COALESCE(resultado,jsonb_build_object('ativo',false));
END; $$;
REVOKE ALL ON FUNCTION public.rastreio_publico(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rastreio_publico(text) TO anon,authenticated,service_role;
COMMENT ON FUNCTION public.rastreio_publico(text) IS 'Retorna a última posição somente durante a entrega ativa e a validade do token; disponivel indica GPS recente, nunca apresenta uma posição antiga como ao vivo.';