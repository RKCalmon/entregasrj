-- Bloco 3, Task 3: o preço do item com opções é decidido só no banco.
-- item_preco_calcular confere as escolhas e devolve o preço unitário (base + acréscimos, com a
-- regra de sabores da loja), o retrato v1 das escolhas e as unidades de estoque do item.
-- catalogo_opcoes devolve os grupos, opções, vínculos e embalagens ativos da loja, de onde o
-- servidor monta o catálogo do app, do link e do cardápio.
-- As duas são internas (SECURITY INVOKER): quem chama é o servidor (service_role, pela 0056) e as
-- funções do banco (venda_item_adicionar e as do pedido, nas tasks seguintes). Sem grant para
-- authenticated nem anon. Idempotente.

-- 1) Preço, conferências e retrato. Conferências na ordem do spec (seção 2): opções válidas,
--    grupos condicionais, repetição, máximo, mínimo, embalagem e preço > 0.
--    Grupo condicional: vale só se a opção da condição foi escolhida e é uma opção válida de OUTRO
--    grupo ligado ao produto. Uma condição que não pode ser cumprida (o grupo dela foi desligado,
--    ou a opção mudou de grupo) faz o grupo nunca valer: não é erro, e o grupo não vale sempre.
CREATE OR REPLACE FUNCTION public.item_preco_calcular(_deposito uuid, _produto uuid, _modo_preco text,
                                                      _escolhas jsonb DEFAULT NULL, _embalagem uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public
AS $$
DECLARE
  p public.produtos%rowtype;
  e public.produto_embalagens%rowtype;
  v_el jsonb;
  v_q numeric;
  v_ids uuid[] := '{}';
  v_qtds int[] := '{}';
  v_ativos uuid[];
  v_nome text;
  r record;
  v_regra text;
  v_base numeric(12,2);
  v_soma numeric(12,2);
  v_preco numeric(12,2);
  v_grupos jsonb;
  v_tem_sabores boolean;
  v_retrato jsonb;
BEGIN
  IF _modo_preco IS NULL OR _modo_preco NOT IN ('deposito', 'loja') THEN
    RAISE EXCEPTION 'Modo de preço inválido.';
  END IF;
  SELECT * INTO p FROM public.produtos WHERE id = _produto AND deposito_id = _deposito AND ativo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Produto não encontrado neste estabelecimento.'; END IF;

  -- Entrada: [{ "opcao_id": uuid, "quantidade": int >= 1 (padrão 1) }]. NULL ou null = nenhuma.
  IF _escolhas IS NOT NULL AND jsonb_typeof(_escolhas) <> 'null' THEN
    IF jsonb_typeof(_escolhas) <> 'array' THEN RAISE EXCEPTION 'Escolhas inválidas.'; END IF;
    FOR v_el IN SELECT x FROM jsonb_array_elements(_escolhas) WITH ORDINALITY a(x, i) ORDER BY i LOOP
      IF jsonb_typeof(v_el) <> 'object'
         OR jsonb_typeof(v_el->'opcao_id') IS DISTINCT FROM 'string'
         OR (v_el->>'opcao_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         OR (v_el ? 'quantidade' AND jsonb_typeof(v_el->'quantidade') IS DISTINCT FROM 'number') THEN
        RAISE EXCEPTION 'Escolhas inválidas.';
      END IF;
      v_q := COALESCE((v_el->>'quantidade')::numeric, 1);
      IF v_q < 1 OR v_q > 1000 OR v_q <> trunc(v_q) THEN RAISE EXCEPTION 'Escolhas inválidas.'; END IF;
      v_ids := v_ids || (v_el->>'opcao_id')::uuid;
      v_qtds := v_qtds || v_q::int;
    END LOOP;
  END IF;

  -- a) Opção válida: da loja, ativa, de um grupo ativo ligado ao produto. A opção de outra loja
  --    (ou inexistente) sai com a mensagem genérica, sem mostrar o nome dela.
  SELECT o.nome AS nome INTO r
    FROM unnest(v_ids) WITH ORDINALITY c(opcao_id, pos)
    LEFT JOIN public.opcoes o ON o.id = c.opcao_id AND o.deposito_id = _deposito
   WHERE NOT EXISTS (SELECT 1 FROM public.opcoes o2
                       JOIN public.opcao_grupos g ON g.id = o2.grupo_id AND g.ativo AND g.deposito_id = _deposito
                       JOIN public.produto_opcao_grupos pg ON pg.grupo_id = g.id AND pg.produto_id = p.id
                      WHERE o2.id = c.opcao_id AND o2.ativo AND o2.deposito_id = _deposito)
   ORDER BY c.pos LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION '% não está disponível.', COALESCE(r.nome, 'Opção'); END IF;

  -- Grupos que valem: os ativos ligados ao produto, sem condição ou com a condição cumprida.
  SELECT COALESCE(array_agg(pg.grupo_id), '{}') INTO v_ativos
    FROM public.produto_opcao_grupos pg
    JOIN public.opcao_grupos g ON g.id = pg.grupo_id AND g.ativo AND g.deposito_id = _deposito
   WHERE pg.produto_id = p.id
     AND (pg.depende_opcao_id IS NULL
          OR (pg.depende_opcao_id = ANY (v_ids)
              AND EXISTS (SELECT 1 FROM public.opcoes d
                            JOIN public.opcao_grupos gd ON gd.id = d.grupo_id AND gd.ativo
                            JOIN public.produto_opcao_grupos pd ON pd.grupo_id = d.grupo_id AND pd.produto_id = p.id
                           WHERE d.id = pg.depende_opcao_id AND d.ativo AND d.grupo_id <> pg.grupo_id)));

  -- b) Escolha num grupo que não vale.
  SELECT g.nome INTO v_nome
    FROM public.produto_opcao_grupos pg JOIN public.opcao_grupos g ON g.id = pg.grupo_id
   WHERE pg.produto_id = p.id AND NOT (pg.grupo_id = ANY (v_ativos))
     AND EXISTS (SELECT 1 FROM public.opcoes o WHERE o.grupo_id = pg.grupo_id AND o.id = ANY (v_ids))
   ORDER BY pg.ordem, g.nome, g.id LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION '% não vale para esta escolha.', v_nome; END IF;

  -- c) Repetição (a opção duas vezes ou quantidade > 1) num grupo sem permite_repetir.
  SELECT g.nome AS grupo, o.nome AS opcao INTO r
    FROM (SELECT opcao_id, sum(q) AS q FROM unnest(v_ids, v_qtds) c(opcao_id, q) GROUP BY opcao_id) c
    JOIN public.opcoes o ON o.id = c.opcao_id
    JOIN public.opcao_grupos g ON g.id = o.grupo_id
    JOIN public.produto_opcao_grupos pg ON pg.grupo_id = g.id AND pg.produto_id = p.id
   WHERE NOT g.permite_repetir AND c.q > 1
   ORDER BY pg.ordem, g.nome, g.id, o.ordem, o.nome, o.id LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION '%: não pode repetir %.', r.grupo, r.opcao; END IF;

  -- d) Máximo: a quantidade das opções conta no total.
  SELECT g.nome AS grupo, g.maximo INTO r
    FROM unnest(v_ids, v_qtds) c(opcao_id, q)
    JOIN public.opcoes o ON o.id = c.opcao_id
    JOIN public.opcao_grupos g ON g.id = o.grupo_id
    JOIN public.produto_opcao_grupos pg ON pg.grupo_id = g.id AND pg.produto_id = p.id
   GROUP BY pg.ordem, g.nome, g.id, g.maximo
  HAVING sum(c.q) > g.maximo
   ORDER BY pg.ordem, g.nome, g.id LIMIT 1;
  IF FOUND THEN RAISE EXCEPTION '%: escolha até %.', r.grupo, r.maximo; END IF;

  -- e) Mínimo, só nos grupos que valem.
  SELECT g.nome AS grupo, g.minimo, g.maximo INTO r
    FROM public.produto_opcao_grupos pg JOIN public.opcao_grupos g ON g.id = pg.grupo_id
   WHERE pg.produto_id = p.id AND pg.grupo_id = ANY (v_ativos)
     AND g.minimo > COALESCE((SELECT sum(c.q) FROM unnest(v_ids, v_qtds) c(opcao_id, q)
                                JOIN public.opcoes o ON o.id = c.opcao_id
                               WHERE o.grupo_id = g.id), 0)
   ORDER BY pg.ordem, g.nome, g.id LIMIT 1;
  IF FOUND THEN
    IF r.maximo = 1 THEN RAISE EXCEPTION '%: escolha 1.', r.grupo; END IF;
    RAISE EXCEPTION '%: escolha pelo menos %.', r.grupo, r.minimo;
  END IF;

  -- f) Embalagem e preço base no modo da tag (preco_loja quando 'loja' e > 0).
  IF _embalagem IS NOT NULL THEN
    SELECT * INTO e FROM public.produto_embalagens
     WHERE id = _embalagem AND produto_id = p.id AND deposito_id = _deposito AND ativo;
    IF NOT FOUND THEN RAISE EXCEPTION 'Embalagem não encontrada para este produto.'; END IF;
    v_base := CASE WHEN _modo_preco = 'loja' AND COALESCE(e.preco_loja, 0) > 0 THEN e.preco_loja ELSE e.preco END;
  ELSE
    v_base := CASE WHEN _modo_preco = 'loja' AND COALESCE(p.preco_loja, 0) > 0 THEN p.preco_loja
                   ELSE COALESCE(p.preco_venda, 0) END;
  END IF;

  -- Acréscimo de cada opção: o de opcao_precos cuja condição foi escolhida; senão o da opção.
  -- Grupo comum: soma de acréscimo × quantidade. Sabores: o maior, ou round(soma / N, 2).
  SELECT COALESCE(c.regra_sabores, 'maior') INTO v_regra FROM public.empresa_config c WHERE c.deposito_id = _deposito;
  v_regra := COALESCE(v_regra, 'maior');
  WITH c AS (
    SELECT opcao_id, sum(q)::int AS q FROM unnest(v_ids, v_qtds) x(opcao_id, q) GROUP BY opcao_id
  ), op AS (
    SELECT pg.ordem AS gordem, g.id AS gid, g.nome AS gnome, g.tipo, o.id, o.nome, o.ordem, o.produto_id, c.q,
           COALESCE((SELECT max(pp.acrescimo) FROM public.opcao_precos pp
                      WHERE pp.opcao_id = o.id AND pp.quando_opcao_id = ANY (v_ids)), o.acrescimo)::numeric(12,2) AS acr
      FROM c
      JOIN public.opcoes o ON o.id = c.opcao_id
      JOIN public.opcao_grupos g ON g.id = o.grupo_id
      JOIN public.produto_opcao_grupos pg ON pg.grupo_id = g.id AND pg.produto_id = p.id
  ), gr AS (
    SELECT gordem, gid, gnome, tipo,
           (CASE WHEN tipo = 'sabores' THEN
                   CASE WHEN v_regra = 'media' THEN round(sum(acr) / count(*), 2) ELSE max(acr) END
                 ELSE sum(acr * q) END)::numeric(12,2) AS valor,
           jsonb_agg(jsonb_build_object('opcao_id', id, 'nome', nome, 'quantidade', q, 'acrescimo', acr,
                                        'produto_id', produto_id) ORDER BY ordem, nome, id) AS opcoes
      FROM op GROUP BY gordem, gid, gnome, tipo
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('grupo_id', gid, 'nome', gnome, 'tipo', tipo, 'valor', valor,
                                               'opcoes', opcoes) ORDER BY gordem, gnome, gid), '[]'::jsonb),
         COALESCE(sum(valor), 0), COALESCE(bool_or(tipo = 'sabores'), false)
    INTO v_grupos, v_soma, v_tem_sabores
    FROM gr;

  -- g) Preço > 0.
  v_preco := round(v_base + v_soma, 2);
  IF v_preco <= 0 THEN RAISE EXCEPTION 'Preço do item inválido.'; END IF;

  -- Retrato v1 (grupos na ordem do produto, opções na ordem do grupo): nulo sem escolha e sem embalagem.
  IF jsonb_array_length(v_grupos) > 0 OR _embalagem IS NOT NULL THEN
    v_retrato := jsonb_build_object(
      'v', 1,
      'preco_base', v_base,
      'embalagem', CASE WHEN _embalagem IS NULL THEN NULL
                        ELSE jsonb_build_object('id', e.id, 'nome', e.nome, 'unidades', e.unidades) END,
      'regra_sabores', CASE WHEN v_tem_sabores THEN v_regra END,
      'grupos', v_grupos,
      'acrescimo', v_soma);
  END IF;

  RETURN jsonb_build_object('preco_unitario', v_preco,
                            'unidades_estoque', COALESCE(e.unidades, 1),
                            'escolhas', v_retrato);
END;
$$;
REVOKE ALL ON FUNCTION public.item_preco_calcular(uuid, uuid, text, jsonb, uuid) FROM PUBLIC, anon, authenticated;

-- 2) Catálogo de opções da loja: grupos, opções e embalagens ativos, e os vínculos dos grupos ativos.
CREATE OR REPLACE FUNCTION public.catalogo_opcoes(_deposito uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'regra_sabores', COALESCE((SELECT c.regra_sabores FROM public.empresa_config c
                                WHERE c.deposito_id = _deposito LIMIT 1), 'maior'),
    'grupos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', g.id, 'nome', g.nome, 'instrucao', g.instrucao, 'tipo', g.tipo,
               'minimo', g.minimo, 'maximo', g.maximo, 'permite_repetir', g.permite_repetir,
               'opcoes', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object(
                          'id', o.id, 'nome', o.nome, 'acrescimo', o.acrescimo, 'ordem', o.ordem,
                          'precos', COALESCE((
                            SELECT jsonb_agg(jsonb_build_object('quando_opcao_id', pp.quando_opcao_id,
                                                                'acrescimo', pp.acrescimo)
                                             ORDER BY q.ordem, q.nome, q.id)
                              FROM public.opcao_precos pp
                              JOIN public.opcoes q ON q.id = pp.quando_opcao_id AND q.ativo
                             WHERE pp.opcao_id = o.id), '[]'::jsonb))
                        ORDER BY o.ordem, o.nome, o.id)
                   FROM public.opcoes o
                  WHERE o.grupo_id = g.id AND o.ativo AND o.deposito_id = _deposito), '[]'::jsonb))
             ORDER BY g.nome, g.id)
        FROM public.opcao_grupos g
       WHERE g.deposito_id = _deposito AND g.ativo), '[]'::jsonb),
    'vinculos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('produto_id', pg.produto_id, 'grupo_id', pg.grupo_id, 'ordem', pg.ordem,
                                          'depende_opcao_id', pg.depende_opcao_id)
                       ORDER BY pg.produto_id, pg.ordem, g.nome, g.id)
        FROM public.produto_opcao_grupos pg
        JOIN public.opcao_grupos g ON g.id = pg.grupo_id AND g.ativo
       WHERE pg.deposito_id = _deposito), '[]'::jsonb),
    'embalagens', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', e.id, 'produto_id', e.produto_id, 'nome', e.nome,
                                          'unidades', e.unidades, 'preco', e.preco, 'preco_loja', e.preco_loja)
                       ORDER BY e.produto_id, e.ordem, e.nome, e.id)
        FROM public.produto_embalagens e
       WHERE e.deposito_id = _deposito AND e.ativo), '[]'::jsonb));
$$;
REVOKE ALL ON FUNCTION public.catalogo_opcoes(uuid) FROM PUBLIC, anon, authenticated;
