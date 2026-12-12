ALTER TABLE public.empresa_config ADD COLUMN cardapio_slug text, ADD COLUMN cardapio_precos text NOT NULL DEFAULT 'loja';
ALTER TABLE public.empresa_config ADD CONSTRAINT cardapio_precos_validos CHECK (cardapio_precos IN ('loja','estoque','ambos'));
CREATE UNIQUE INDEX empresa_cardapio_slug_unique ON public.empresa_config (cardapio_slug) WHERE cardapio_slug IS NOT NULL;
GRANT SELECT (cardapio_slug, cardapio_precos) ON public.empresa_config TO authenticated;
CREATE FUNCTION public.cardapio_salvar(_deposito uuid, _slug text, _precos text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_admin_or_manager(auth.uid()) OR _deposito IS DISTINCT FROM public.deposito_ativo(auth.uid()) THEN RAISE EXCEPTION 'Acesso não autorizado'; END IF;
 IF _slug !~ '^[a-z0-9][a-z0-9-]{1,59}$' OR _slug = ANY(ARRAY['api','auth','instalar','portal','pedidos','rastrear','configuracoes','pagamentos','caixa','pdv','comandas','entregas','clientes','cargos','categorias','cortesias','equipe','fiado','fornecedores','produtos','relatorios','tags','auditoria','minhas-entregas','selecionar-deposito','trocar-senha','assets']) THEN RAISE EXCEPTION 'Escolha outro nome para o endereço da loja'; END IF;
 IF _precos NOT IN ('loja','estoque','ambos') THEN RAISE EXCEPTION 'Selecione os preços do cardápio'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('cardapio-enderecos'));
 IF EXISTS(SELECT 1 FROM public.depositos WHERE slug = _slug AND id <> _deposito) OR EXISTS(SELECT 1 FROM public.empresa_config WHERE cardapio_slug = _slug AND deposito_id <> _deposito) THEN RAISE EXCEPTION 'Este endereço já pertence a outro estabelecimento'; END IF;
 UPDATE public.empresa_config SET cardapio_slug = _slug, cardapio_precos = _precos WHERE deposito_id = _deposito;
 IF NOT FOUND THEN RAISE EXCEPTION 'Configurações não encontradas'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.cardapio_salvar(uuid,text,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.cardapio_salvar(uuid,text,text) TO authenticated;
CREATE FUNCTION public.cardapio_publico(_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT jsonb_build_object('nome',coalesce(nullif(e.nome_fantasia,''),d.nome),'slug',coalesce(e.cardapio_slug,d.slug),'pedidoSlug',d.slug,'logo',e.logo_url,'slogan',e.slogan,'precos',e.cardapio_precos,'produtos',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'descricao',p.descricao,'categoria',coalesce(c.nome,p.categoria,'Outros'),'detalhes',CASE WHEN p.mostrar_detalhes THEN p.detalhes END,'imagem',CASE WHEN p.mostrar_detalhes THEN p.imagem_url END,'loja',CASE WHEN e.cardapio_precos IN ('loja','ambos') THEN p.preco_loja END,'estoque',CASE WHEN e.cardapio_precos IN ('estoque','ambos') THEN p.preco_venda END) ORDER BY coalesce(c.nome,p.categoria,'Outros'),p.descricao) FROM public.produtos p LEFT JOIN public.categorias c ON c.id=p.categoria_id AND c.deposito_id=d.id WHERE p.deposito_id=d.id AND p.ativo AND p.mostrar_cardapio),'[]'::jsonb)) FROM public.depositos d JOIN public.empresa_config e ON e.deposito_id=d.id WHERE d.ativo AND (e.data_limite_acesso IS NULL OR e.data_limite_acesso >= (now() AT TIME ZONE 'America/Sao_Paulo')::date) AND coalesce(e.cardapio_slug,d.slug)=_slug LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.cardapio_publico(text) FROM public;
GRANT EXECUTE ON FUNCTION public.cardapio_publico(text) TO anon, authenticated, service_role;