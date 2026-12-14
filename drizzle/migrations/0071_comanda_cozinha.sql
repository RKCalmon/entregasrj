-- Bloco 3, Task 9: comanda da cozinha (reserve-e-imprima).
-- venda_itens_cozinha_marcar, sob a trava da venda, separa o que falta ir para a cozinha
-- (quantidade − cozinha_qtd > 0) só das linhas de categoria com imprime_cozinha, grava
-- cozinha_qtd = quantidade nelas e DEVOLVE exatamente o que separou. A tela imprime só o que voltou:
--   - um aumento de quantidade no meio não some (a linha travada é lida na versão mais nova);
--   - dois aparelhos ou um duplo clique não imprimem duas vezes (o segundo recebe [] e não imprime);
--   - não existe "imprimiu mas não marcou": a marcação vem antes da impressão (o Edge pode nunca
--     disparar o afterprint). Se a impressão falhar depois, "Reimprimir comanda" imprime tudo.
-- Só a equipe da loja ativa, com a venda aberta ou finalizada. Loja sem comanda_cozinha: devolve []
-- e não marca nada. Nenhum gatilho novo: "não junta em linha enviada" está na 0068.
-- Devolve jsonb: [{ id, quantidade (a separada), descricao, escolhas, observacoes }], na ordem de lançamento.
-- Idempotente.

DROP FUNCTION IF EXISTS public.venda_itens_cozinha_marcar(uuid, uuid[]);
CREATE OR REPLACE FUNCTION public.venda_itens_cozinha_marcar(_venda uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v public.vendas%rowtype;
  v_separado jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v FROM public.vendas WHERE id = _venda FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda não encontrada neste estabelecimento.'; END IF;
  PERFORM public.exigir_deposito_ativo(v.deposito_id);
  IF v.status NOT IN ('aberta', 'finalizada') THEN
    RAISE EXCEPTION 'A venda foi cancelada.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.empresa_config
                  WHERE deposito_id = v.deposito_id AND comanda_cozinha) THEN
    RETURN '[]'::jsonb;
  END IF;

  WITH pend AS (
    SELECT vi.id, vi.quantidade, vi.cozinha_qtd, vi.escolhas, vi.observacoes, vi.created_at,
           p.descricao
      FROM public.venda_itens vi
      JOIN public.produtos p ON p.id = vi.produto_id
      JOIN public.categorias c ON c.id = p.categoria_id
     WHERE vi.venda_id = v.id
       AND c.imprime_cozinha
       AND vi.quantidade - vi.cozinha_qtd > 0
       FOR UPDATE OF vi
  ), marca AS (
    UPDATE public.venda_itens vi
       SET cozinha_qtd = pend.quantidade
      FROM pend
     WHERE vi.id = pend.id
    RETURNING vi.id
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', pend.id,
           'quantidade', pend.quantidade - pend.cozinha_qtd,
           'descricao', pend.descricao,
           'escolhas', pend.escolhas,
           'observacoes', pend.observacoes
         ) ORDER BY pend.created_at, pend.id), '[]'::jsonb)
    INTO v_separado
    FROM pend JOIN marca ON marca.id = pend.id;

  RETURN v_separado;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_itens_cozinha_marcar(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_itens_cozinha_marcar(uuid) TO authenticated;
