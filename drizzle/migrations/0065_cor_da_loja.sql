-- 0065: cor de destaque da loja (Bloco 4, fase 1). Idempotente.
-- Hex maiúsculo de 6 dígitos, validado aqui e de novo em TypeScript antes de ir para o CSS.
ALTER TABLE public.empresa_config ADD COLUMN IF NOT EXISTS cor_destaque text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'empresa_config_cor_destaque_hex'
       AND conrelid = 'public.empresa_config'::regclass
  ) THEN
    ALTER TABLE public.empresa_config
      ADD CONSTRAINT empresa_config_cor_destaque_hex
      CHECK (cor_destaque IS NULL OR cor_destaque ~ '^#[0-9A-F]{6}$');
  END IF;
END $$;

-- Equipe e cliente logado leem a coluna; o anon lê pelo RPC cardapio_publico.
-- A gravação usa a política de gerente da 0051 e é auditada por trg_auditoria_empresa_config.
GRANT SELECT (cor_destaque) ON public.empresa_config TO authenticated;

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
   'corDestaque', e.cor_destaque,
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

REVOKE ALL ON FUNCTION public.cardapio_publico(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cardapio_publico(text) TO anon, authenticated;
