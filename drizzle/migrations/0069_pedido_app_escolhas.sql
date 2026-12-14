-- Bloco 3, Task 6: pedido do app com escolhas. O servidor (pedido.server.ts) precifica cada item por
-- item_preco_calcular e grava em pedidos_app.itens o preço e o retrato do banco. Aqui:
--   1) vincular_pedido_app leva o retrato, a embalagem, as unidades e a observação para a venda;
--   2) cardapio_publico ganha as opções da loja (catalogo_opcoes).
-- Mesmas assinaturas e retornos. Idempotente (CREATE OR REPLACE, REVOKE/GRANT repetíveis).

-- 1) Pedido do app virando venda: corpo da 0058 §10 (SECURITY DEFINER, equipe e loja do pedido).
--    Cada item grava escolhas (o retrato do pedido, nulo se ausente), embalagem_id,
--    unidades_estoque (1 se ausente) e a observação do item; sem ela, o "(sem gelo)" antigo. O
--    preço é o do pedido, já calculado pelo servidor.
--    Taxa (correção do Bloco 2, trazida aqui para a junção não perdê-la): a taxa que o cliente
--    confirmou vira a taxa calculada da venda. Manter é livre; baixar pede o código do gerente.
--    app.taxa_calculada liga o gatilho da 0064 só em volta do UPDATE, como venda_gravar_taxa_calculada.
CREATE OR REPLACE FUNCTION public.vincular_pedido_app(_pedido uuid, _venda uuid, _endereco jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p public.pedidos_app%ROWTYPE;
  v public.vendas%ROWTYPE;
  e uuid;
  item jsonb;
  v_escolhas jsonb;
  v_unidades numeric;
  v_obs text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 SELECT * INTO p FROM public.pedidos_app WHERE id=_pedido FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado neste estabelecimento'; END IF;
 IF p.deposito_id IS DISTINCT FROM public.deposito_ativo(auth.uid()) THEN
   RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
 END IF;
 PERFORM public.exigir_deposito_ativo(p.deposito_id);
 IF p.venda_id IS NOT NULL THEN
   IF p.venda_id<>_venda THEN RAISE EXCEPTION 'Este pedido já está em atendimento'; END IF;
   SELECT id INTO e FROM public.entregas WHERE venda_id=_venda AND deposito_id=p.deposito_id;
   RETURN e;
 END IF;
 IF p.status<>'pendente' THEN RAISE EXCEPTION 'Este pedido não está pendente'; END IF;
 SELECT * INTO v FROM public.vendas WHERE id=_venda FOR UPDATE;
 IF NOT FOUND OR v.deposito_id<>p.deposito_id OR v.status<>'aberta' OR v.tipo<>'entrega' THEN RAISE EXCEPTION 'Venda de entrega inválida'; END IF;
 IF EXISTS(SELECT 1 FROM public.venda_itens WHERE venda_id=_venda) OR EXISTS(SELECT 1 FROM public.entregas WHERE venda_id=_venda) THEN RAISE EXCEPTION 'Venda já possui itens ou entrega'; END IF;
 IF jsonb_typeof(p.itens)<>'array' OR jsonb_array_length(p.itens)=0 THEN RAISE EXCEPTION 'Pedido sem itens'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p.itens) LOOP
   IF (item->>'quantidade')::numeric<=0 OR (item->>'preco')::numeric<0 OR item->>'produto_id' IS NULL THEN RAISE EXCEPTION 'Item do pedido inválido'; END IF;
   -- Retrato do pedido (montado pelo banco no envio); ausente ou null = sem escolhas.
   v_escolhas := NULLIF(item->'escolhas', 'null'::jsonb);
   v_unidades := COALESCE((item->>'unidades_estoque')::numeric, 1);
   IF v_unidades <= 0 THEN RAISE EXCEPTION 'Item do pedido inválido'; END IF;
   -- Observação do item sem os espaços das pontas; sem ela, o "(sem gelo)" do pedido antigo.
   v_obs := NULLIF(regexp_replace(COALESCE(item->>'observacao', ''), '^\s+|\s+$', '', 'g'), '');
   IF char_length(v_obs) > 140 THEN RAISE EXCEPTION 'Observação muito longa (máximo 140 letras).'; END IF;
   IF v_obs IS NULL AND item->>'sem_gelo'='true' THEN v_obs := '(sem gelo)'; END IF;
   INSERT INTO public.venda_itens(venda_id,produto_id,quantidade,preco_unitario,deposito_id,
                                  escolhas, embalagem_id, unidades_estoque, observacoes)
   VALUES(_venda,(item->>'produto_id')::uuid,(item->>'quantidade')::numeric,(item->>'preco')::numeric,p.deposito_id,
          v_escolhas, NULLIF(item->>'embalagem_id','')::uuid, v_unidades, v_obs);
 END LOOP;
 UPDATE public.vendas SET cliente_id=p.cliente_id,forma_pagamento=p.forma_pagamento,taxa_entrega=p.taxa_entrega,valor_recebido=CASE WHEN p.forma_pagamento='dinheiro' THEN p.troco_para END WHERE id=_venda;
 INSERT INTO public.entregas(venda_id,destinatario,telefone,referencia,cep,logradouro,numero,complemento,bairro,cidade,uf,deposito_id)
 VALUES(_venda,COALESCE(_endereco->>'destinatario',p.cliente_nome),COALESCE(_endereco->>'telefone',p.cliente_telefone),COALESCE(_endereco->>'referencia',p.cliente_ponto_referencia),COALESCE(_endereco->>'cep',p.cliente_cep),COALESCE(_endereco->>'logradouro',p.cliente_logradouro),COALESCE(_endereco->>'numero',p.cliente_numero),COALESCE(_endereco->>'complemento',p.cliente_complemento),COALESCE(_endereco->>'bairro',p.cliente_bairro),COALESCE(_endereco->>'cidade',p.cliente_cidade),COALESCE(_endereco->>'uf',p.cliente_uf),p.deposito_id) RETURNING id INTO e;
 -- Depois da entrega (o gatilho de endereço zera a taxa calculada na inserção).
 PERFORM set_config('app.taxa_calculada', '1', true);
 UPDATE public.vendas SET taxa_entrega_calculada=round(COALESCE(p.taxa_entrega,0),2),taxa_calculada_em=now() WHERE id=_venda;
 PERFORM set_config('app.taxa_calculada', '', true);
 UPDATE public.pedidos_app SET status='convertido',venda_id=_venda WHERE id=_pedido;
 RETURN e;
END; $$;
REVOKE ALL ON FUNCTION public.vincular_pedido_app(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vincular_pedido_app(uuid, uuid, jsonb) TO authenticated;

-- 2) Cardápio público: corpo da 0065 (Bloco 4, com corDestaque) e a chave "opcoes" = catalogo_opcoes(loja). catalogo_opcoes é
--    SECURITY INVOKER sem grant; aqui roda como o dono (cardapio_publico é SECURITY DEFINER).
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
   ),'[]'::jsonb),
   'opcoes',public.catalogo_opcoes(d.id))
 FROM public.depositos d
 JOIN public.empresa_config e ON e.deposito_id=d.id
 WHERE d.ativo
   AND (e.data_limite_acesso IS NULL OR e.data_limite_acesso >= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
   AND coalesce(e.cardapio_slug,d.slug)=_slug
 LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public.cardapio_publico(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cardapio_publico(text) TO anon, authenticated;
