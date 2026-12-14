-- "Voltar" na tela do cupom sem autorização: a venda reabre direto com a nova função
-- venda_reabrir_direto, revertendo estoque, caixa e fiado em uma única transação.
-- Tudo roda dentro de uma transação e é desfeito no final (ROLLBACK).
BEGIN;
DO $do$
DECLARE
  v_dep uuid; v_sessao uuid; v_resp uuid; v_prod uuid; v_estoque numeric;
  v_venda uuid; v_venda2 uuid; v_erro text; v_status text; v_total numeric; v_sub numeric; v_itens int;
BEGIN

  -- fixture: depósito com caixa aberto e um responsável com perfil autorizado
  SELECT p.id, ud.deposito_id, s.id INTO v_resp, v_dep, v_sessao
    FROM public.profiles p
    JOIN public.usuario_depositos ud ON ud.user_id = p.id
    JOIN public.caixa_sessoes s ON s.deposito_id = ud.deposito_id AND s.status = 'aberta'
   WHERE public.is_super_admin(p.id)
      OR EXISTS (
         SELECT 1
           FROM public.funcionarios f
           JOIN public.cargos c ON c.id = f.cargo_id
          WHERE f.deposito_id = ud.deposito_id AND f.ativo
            AND lower(c.nome) IN ('gestor','diretor','gerente')
            AND (f.user_id = p.id OR (f.user_id IS NULL AND f.cpf = p.cpf)))
      OR (EXISTS (SELECT 1 FROM public.cargos c WHERE c.id = p.cargo_id AND lower(c.nome) IN ('gestor','diretor','gerente'))
          AND p.deposito_id = ud.deposito_id
          AND NOT EXISTS (SELECT 1 FROM public.funcionarios f WHERE f.deposito_id = ud.deposito_id AND (f.user_id = p.id OR f.cpf = p.cpf)))
   ORDER BY s.aberto_em DESC
   LIMIT 1;
  IF v_resp IS NULL THEN RAISE EXCEPTION 'O teste precisa de um depósito com caixa aberto e um responsável cadastrado.'; END IF;

  -- Emula o usuário logado: a função exige auth.uid() e depósito ativo.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_resp, 'role', 'authenticated')::text, false);


  SELECT id, estoque_atual INTO v_prod, v_estoque
    FROM public.produtos
   WHERE deposito_id = v_dep AND estoque_atual >= 2
   ORDER BY id
   LIMIT 1;
  IF v_prod IS NULL THEN RAISE EXCEPTION 'O teste precisa de um produto com estoque no depósito.'; END IF;

  INSERT INTO public.vendas (tipo, status, deposito_id, sessao_caixa_id)
    VALUES ('balcao', 'aberta', v_dep, v_sessao) RETURNING id INTO v_venda;
  INSERT INTO public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id)
    VALUES (v_venda, v_prod, 2, 5, v_dep);
  PERFORM public.finalizar_venda(v_venda, '[{"forma":"dinheiro","valor":10}]'::jsonb, 0, 0);

  SELECT status, total, subtotal INTO v_status, v_total, v_sub FROM public.vendas WHERE id = v_venda;
  IF v_status <> 'finalizada' OR v_total <> 10 THEN RAISE EXCEPTION 'A venda de teste não finalizou como esperado (% / R$ %).', v_status, v_total; END IF;
  IF (SELECT estoque_atual FROM public.produtos WHERE id = v_prod) <> v_estoque - 2 THEN RAISE EXCEPTION 'A finalização não baixou o estoque.'; END IF;
  IF (SELECT count(*) FROM public.caixa_movimentos WHERE venda_id = v_venda AND tipo = 'venda') <> 1 THEN RAISE EXCEPTION 'A finalização não lançou a venda no caixa.'; END IF;

  -- a reabertura direta volta a venda para edição sem nenhum token ou senha
  PERFORM public.venda_reabrir_direto(v_venda);

  SELECT status, total, subtotal INTO v_status, v_total, v_sub FROM public.vendas WHERE id = v_venda;
  IF v_status <> 'aberta' THEN RAISE EXCEPTION 'A venda não voltou para a tela de venda (status %).', v_status; END IF;
  IF v_total <> 0 OR v_sub <> 0 THEN RAISE EXCEPTION 'A reabertura não desfez os valores da venda (total R$ %, subtotal R$ %).', v_total, v_sub; END IF;
  IF (SELECT finalizada_em FROM public.vendas WHERE id = v_venda) IS NOT NULL THEN RAISE EXCEPTION 'A reabertura não limpou a data de finalização.'; END IF;
  IF (SELECT estoque_atual FROM public.produtos WHERE id = v_prod) <> v_estoque THEN RAISE EXCEPTION 'A reabertura não devolveu os produtos ao estoque.'; END IF;
  -- O movimento da venda continua no livro; um estorno compensa (nada é apagado).
  IF (SELECT count(*) FROM public.caixa_movimentos WHERE venda_id = v_venda AND tipo = 'venda') <> 1 THEN RAISE EXCEPTION 'A reabertura apagou o movimento da venda do caixa.'; END IF;
  IF (SELECT count(*) FROM public.caixa_movimentos e JOIN public.caixa_movimentos o ON o.id = e.estorno_de
       WHERE e.venda_id = v_venda AND e.tipo = 'estorno' AND o.tipo = 'venda' AND e.valor = o.valor) <> 1 THEN RAISE EXCEPTION 'A reabertura não lançou o estorno que compensa a venda no caixa.'; END IF;
  IF EXISTS (SELECT 1 FROM public.venda_pagamentos WHERE venda_id = v_venda AND estornado_em IS NULL) THEN RAISE EXCEPTION 'A reabertura não estornou os pagamentos da venda.'; END IF;
  SELECT count(*) INTO v_itens FROM public.venda_itens WHERE venda_id = v_venda;
  IF v_itens <> 1 THEN RAISE EXCEPTION 'A reabertura deveria manter os itens para edição (% encontrados).', v_itens; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.estoque_movimentos WHERE venda_id = v_venda AND descricao LIKE 'Reabertura da venda%' AND motivo = 'reabertura') THEN RAISE EXCEPTION 'A reabertura não registrou o movimento de devolução do estoque.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.caixa_auditoria WHERE registro_id = v_venda AND acao = 'reabrir' AND motivo LIKE 'Voltar no cupom%') THEN RAISE EXCEPTION 'A reabertura direta não ficou registrada na auditoria do caixa.'; END IF;

  -- venda já aberta não reabre de novo
  v_erro := 'NAO_FALHOU';
  BEGIN
    PERFORM public.venda_reabrir_direto(v_venda);
    v_erro := '';
  EXCEPTION WHEN OTHERS THEN v_erro := SQLERRM; END;
  IF v_erro NOT LIKE 'A venda já está aberta%' THEN RAISE EXCEPTION 'Uma venda aberta foi aceita na reabertura direta: %', v_erro; END IF;

  -- venda com entrega concluída não pode voltar para a tela de venda
  INSERT INTO public.vendas (tipo, status, deposito_id, sessao_caixa_id)
    VALUES ('entrega', 'aberta', v_dep, v_sessao) RETURNING id INTO v_venda2;
  INSERT INTO public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id)
    VALUES (v_venda2, v_prod, 1, 5, v_dep);
  -- Entrega da equipe: a taxa é calculada pelo servidor antes de finalizar (0058/0059).
  PERFORM public.venda_gravar_taxa_calculada(v_venda2, 0);
  PERFORM public.finalizar_venda(v_venda2, '[{"forma":"dinheiro","valor":5}]'::jsonb, 0, 0);
  INSERT INTO public.entregas (venda_id, deposito_id, status) VALUES (v_venda2, v_dep, 'entregue');
  v_erro := 'NAO_FALHOU';
  BEGIN
    PERFORM public.venda_reabrir_direto(v_venda2);
    v_erro := '';
  EXCEPTION WHEN OTHERS THEN v_erro := SQLERRM; END;
  IF v_erro NOT LIKE 'A entrega desta venda%' THEN RAISE EXCEPTION 'A entrega concluída não bloqueou a reabertura direta: %', v_erro; END IF;
  IF (SELECT status FROM public.vendas WHERE id = v_venda2) <> 'finalizada' THEN RAISE EXCEPTION 'A venda com entrega concluída foi reaberta.'; END IF;

  RAISE NOTICE 'PASS: reabertura direta sem autorização';
END;
$do$;
SELECT 'PASS: "Voltar" reabre a venda direto, sem autorização, desfaz estoque, caixa e fiado e respeita a entrega concluída' AS resultado;
ROLLBACK;
