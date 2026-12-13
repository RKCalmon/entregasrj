ALTER TABLE public.categorias ADD COLUMN mostrar_cardapio boolean NOT NULL DEFAULT true;
ALTER TABLE public.categorias ADD COLUMN mostrar_app boolean NOT NULL DEFAULT true;
CREATE OR REPLACE FUNCTION public.cardapio_publico(_slug text)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
 SELECT jsonb_build_object(
   'nome',coalesce(nullif(e.nome_fantasia,''),d.nome),
   'slug',coalesce(e.cardapio_slug,d.slug),
   'pedidoSlug',d.slug,
   'logo',e.logo_url,
   'slogan',e.slogan,
   'precos',e.cardapio_precos,
   'produtos',coalesce((
     SELECT jsonb_agg(jsonb_build_object(
       'id',p.id,
       'descricao',p.descricao,
       'categoria',coalesce(c.nome,p.categoria,'Outros'),
       'categoriaId',p.categoria_id,
       'categoriaImagem',c.imagem_url,
       'subcategoria',s.nome,
       'subcategoriaId',p.subcategoria_id,
       'detalhes',CASE WHEN p.mostrar_detalhes THEN p.detalhes END,
       'imagem',CASE WHEN p.mostrar_detalhes THEN p.imagem_url END,
       'loja',CASE WHEN e.cardapio_precos IN ('loja','ambos') THEN p.preco_loja END,
       'estoque',CASE WHEN e.cardapio_precos IN ('estoque','ambos') THEN p.preco_venda END
     ) ORDER BY coalesce(c.nome,p.categoria,'Outros'),p.descricao)
     FROM public.produtos p
     LEFT JOIN public.categorias c ON c.id=p.categoria_id AND c.deposito_id=d.id
     LEFT JOIN public.subcategorias s ON s.id=p.subcategoria_id AND s.deposito_id=d.id
     WHERE p.deposito_id=d.id AND p.ativo AND p.mostrar_cardapio AND coalesce(c.mostrar_cardapio,true)
   ),'[]'::jsonb))
 FROM public.depositos d
 JOIN public.empresa_config e ON e.deposito_id=d.id
 WHERE d.ativo
   AND (e.data_limite_acesso IS NULL OR e.data_limite_acesso >= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
   AND coalesce(e.cardapio_slug,d.slug)=_slug
 LIMIT 1;
$function$;