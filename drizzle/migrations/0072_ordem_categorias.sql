-- Ordem das categorias, escolhida pelo dono/gerente (Cadastros → Categorias).
--   1) categorias.ordem (int, obrigatória). As existentes recebem, loja por loja, a ordem que o
--      cardápio público mostra hoje (Promoção primeiro, depois alfabética por nome), de 10 em 10.
--   2) Categoria nova sem ordem vai para o fim da própria loja (max + 10), por trigger.
--   3) categoria_mover: troca a categoria com a vizinha (subir/descer) numa transação, só gerente
--      ou admin da loja ativa. Antes de trocar, renumera a loja de 10 em 10 na ordem visível
--      (ordem, nome), o que desfaz empates de dados antigos.
--   4) cardapio_publico (corpo da 0069) ordena os produtos pela ordem da categoria e devolve
--      'categoriaOrdem' em cada produto.
-- Idempotente: roda de novo sem mudar a ordem escolhida.

-- 1) Coluna e preenchimento das linhas sem ordem.
ALTER TABLE public.categorias ADD COLUMN IF NOT EXISTS ordem integer;

-- Numera, por loja, só as categorias sem ordem, depois das que já têm (na ordem do cardápio de
-- hoje: Promoção primeiro, depois nome). Devolve quantas linhas numerou. Só a migração e os
-- testes chamam (sem grant).
CREATE OR REPLACE FUNCTION public.categorias_preencher_ordem()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public'
AS $$
DECLARE n integer;
BEGIN
  WITH base AS (
    SELECT deposito_id, coalesce(max(ordem), 0) AS ultima
      FROM public.categorias GROUP BY deposito_id
  ), novas AS (
    SELECT c.id,
           b.ultima + 10 * row_number() OVER (
             PARTITION BY c.deposito_id
             ORDER BY (translate(lower(c.nome), 'ãç', 'ac') = 'promocao') DESC, c.nome, c.id) AS ordem
      FROM public.categorias c
      JOIN base b ON b.deposito_id = c.deposito_id
     WHERE c.ordem IS NULL
  )
  UPDATE public.categorias c SET ordem = novas.ordem FROM novas WHERE c.id = novas.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END; $$;
REVOKE ALL ON FUNCTION public.categorias_preencher_ordem() FROM PUBLIC, anon, authenticated;

SELECT public.categorias_preencher_ordem();

-- 2) Categoria nova sem ordem: fim da própria loja.
CREATE OR REPLACE FUNCTION public.tg_categorias_ordem()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.ordem IS NULL THEN
    SELECT coalesce(max(ordem), 0) + 10 INTO NEW.ordem
      FROM public.categorias WHERE deposito_id = NEW.deposito_id;
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.tg_categorias_ordem() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_categorias_ordem ON public.categorias;
CREATE TRIGGER trg_categorias_ordem BEFORE INSERT ON public.categorias
  FOR EACH ROW EXECUTE FUNCTION public.tg_categorias_ordem();

-- A equipe grava categorias pela política "Equipe opera a loja ativa" (0051), mas mudar a ordem é
-- de gerente/admin: um UPDATE que muda a ordem, feito por usuário logado sem esse nível, é recusado.
-- Sem auth.uid() (migração, service_role) passa. categoria_mover roda com o auth.uid() de quem chamou.
CREATE OR REPLACE FUNCTION public.tg_categorias_ordem_gerente()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.ordem IS DISTINCT FROM OLD.ordem AND auth.uid() IS NOT NULL AND NOT public.sou_gerente() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.tg_categorias_ordem_gerente() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_categorias_ordem_gerente ON public.categorias;
CREATE TRIGGER trg_categorias_ordem_gerente BEFORE UPDATE OF ordem ON public.categorias
  FOR EACH ROW EXECUTE FUNCTION public.tg_categorias_ordem_gerente();

ALTER TABLE public.categorias ALTER COLUMN ordem SET NOT NULL;
CREATE INDEX IF NOT EXISTS categorias_deposito_ordem_idx ON public.categorias (deposito_id, ordem, nome);

-- 3) Subir/descer uma categoria (troca com a vizinha). false = já estava na ponta.
CREATE OR REPLACE FUNCTION public.categoria_mover(_categoria_id uuid, _subir boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_dep uuid;
  v_ids uuid[];
  v_pos integer;
  v_viz integer;
  v_tmp uuid;
BEGIN
  SELECT deposito_id INTO v_dep FROM public.categorias WHERE id = _categoria_id;
  -- Mesma mensagem para inexistente e de outra loja: não revela categorias de outra loja.
  IF v_dep IS NULL OR v_dep IS DISTINCT FROM public.deposito_ativo(auth.uid()) THEN
    RAISE EXCEPTION 'Categoria não encontrada na loja ativa.';
  END IF;
  -- Nível na loja ativa (= v_dep): só gerente, admin ou Master.
  IF NOT public.sou_gerente() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;

  -- Trava as categorias da loja: duas trocas ao mesmo tempo não se cruzam.
  PERFORM 1 FROM public.categorias WHERE deposito_id = v_dep ORDER BY id FOR UPDATE;
  SELECT array_agg(id ORDER BY ordem, nome, id) INTO v_ids
    FROM public.categorias WHERE deposito_id = v_dep;
  v_pos := array_position(v_ids, _categoria_id);
  v_viz := v_pos + CASE WHEN _subir THEN -1 ELSE 1 END;
  IF v_viz < 1 OR v_viz > array_length(v_ids, 1) THEN
    RETURN false;
  END IF;
  v_tmp := v_ids[v_pos];
  v_ids[v_pos] := v_ids[v_viz];
  v_ids[v_viz] := v_tmp;

  -- Renumera a loja de 10 em 10 na nova ordem; só grava (e audita) as linhas que mudam.
  UPDATE public.categorias c SET ordem = 10 * u.n
    FROM unnest(v_ids) WITH ORDINALITY AS u(id, n)
   WHERE c.id = u.id AND c.ordem IS DISTINCT FROM 10 * u.n;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.categoria_mover(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.categoria_mover(uuid, boolean) TO authenticated;

-- 4) Cardápio público: corpo da 0069 (último), com 'categoriaOrdem' e a ordem dos produtos pela
--    ordem da categoria (sem categoria cadastrada vai para o fim), desempate pelo nome.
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
       'categoriaOrdem',c.ordem,
       'subcategoria',s.nome,
       'subcategoriaId',p.subcategoria_id,
       'detalhes',CASE WHEN p.mostrar_detalhes THEN p.detalhes END,
       'imagem',CASE WHEN p.mostrar_detalhes THEN p.imagem_url END,
       'loja',CASE WHEN e.cardapio_precos IN ('loja','ambos') THEN p.preco_loja END,
       'estoque',CASE WHEN e.cardapio_precos IN ('estoque','ambos') THEN p.preco_venda END
     ) ORDER BY c.ordem NULLS LAST,coalesce(c.nome,p.categoria,'Outros'),p.descricao)
     FROM public.produtos p
     LEFT JOIN public.categorias c ON c.id=p.categoria_id AND c.deposito_id=d.id
     LEFT JOIN public.subcategorias s ON s.id=p.subcategoria_id AND s.deposito_id=d.id
     WHERE p.deposito_id=d.id AND p.ativo AND p.mostrar_cardapio AND coalesce(c.mostrar_cardapio,true)
   ),'[]'::jsonb),
   'opcoes',jsonb_build_object(
     'regra_sabores',cat.o->'regra_sabores',
     'grupos',coalesce((
       SELECT jsonb_agg(g ORDER BY n) FROM jsonb_array_elements(cat.o->'grupos') WITH ORDINALITY gs(g, n)
        WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(cat.o->'vinculos') v
                       WHERE v->>'grupo_id'=g->>'id' AND (v->>'produto_id')::uuid=ANY(m.ids))
     ),'[]'::jsonb),
     'vinculos',coalesce((
       SELECT jsonb_agg(v ORDER BY n) FROM jsonb_array_elements(cat.o->'vinculos') WITH ORDINALITY vs(v, n)
        WHERE (v->>'produto_id')::uuid=ANY(m.ids)
     ),'[]'::jsonb),
     'embalagens',coalesce((
       SELECT jsonb_agg(CASE WHEN e.cardapio_precos IN ('loja','ambos') THEN em
                             ELSE jsonb_set(em,'{preco_loja}','null'::jsonb) END ORDER BY n)
         FROM jsonb_array_elements(cat.o->'embalagens') WITH ORDINALITY es(em, n)
        WHERE (em->>'produto_id')::uuid=ANY(m.ids)
     ),'[]'::jsonb)))
 FROM public.depositos d
 JOIN public.empresa_config e ON e.deposito_id=d.id
 -- Os produtos do cardápio (o mesmo filtro de 'produtos'): as opções só trazem grupos, vínculos e
 -- embalagens deles, e o preço de loja da embalagem só quando o cardápio mostra o preço de loja.
 CROSS JOIN LATERAL (
   SELECT coalesce(array_agg(p.id),'{}'::uuid[]) AS ids
     FROM public.produtos p
     LEFT JOIN public.categorias c ON c.id=p.categoria_id AND c.deposito_id=d.id
    WHERE p.deposito_id=d.id AND p.ativo AND p.mostrar_cardapio AND coalesce(c.mostrar_cardapio,true)
 ) m
 CROSS JOIN LATERAL (SELECT public.catalogo_opcoes(d.id) AS o) cat
 WHERE d.ativo
   AND (e.data_limite_acesso IS NULL OR e.data_limite_acesso >= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
   AND coalesce(e.cardapio_slug,d.slug)=_slug
 LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public.cardapio_publico(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cardapio_publico(text) TO anon, authenticated;
