-- Prévia do link de rastreio (WhatsApp e outros): nome e logomarca da loja da entrega.
-- Só dados que o cardápio público já mostra; nada da entrega, do cliente ou da posição.
-- Vale enquanto o token não expirou (o link encerrado devolve o cliente a "Meus pedidos").
CREATE OR REPLACE FUNCTION public.rastreio_previa(_token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'nome', COALESCE(NULLIF(btrim(ec.nome_fantasia), ''), d.nome),
    'logo', NULLIF(btrim(ec.logo_url), ''))
  FROM public.entrega_rastreios r
  JOIN public.depositos d ON d.id = r.deposito_id
  LEFT JOIN public.empresa_config ec ON ec.deposito_id = r.deposito_id
  WHERE _token ~ '^[a-f0-9]{64}$' AND r.token = _token AND r.expira_em > now()
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.rastreio_previa(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rastreio_previa(text) TO anon, authenticated;
COMMENT ON FUNCTION public.rastreio_previa(text) IS 'Nome e logomarca da loja para a prévia do link de rastreio; nulo para token inválido ou expirado.';
