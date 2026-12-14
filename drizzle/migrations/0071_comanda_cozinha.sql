-- Bloco 3, Task 9: comanda da cozinha.
-- venda_itens_cozinha_marcar grava cozinha_qtd = quantidade nas linhas pedidas da venda, depois que
-- a tela manda imprimir a comanda (a marcação é feita no início da impressão: o Edge pode nunca
-- disparar o afterprint). Só a equipe da loja ativa, com a venda aberta ou finalizada; uma linha de
-- outra venda na lista é ignorada. Nenhum gatilho novo: "não junta em linha enviada" está na 0068.
-- Idempotente.

CREATE OR REPLACE FUNCTION public.venda_itens_cozinha_marcar(_venda uuid, _itens uuid[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v public.vendas%rowtype;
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
  UPDATE public.venda_itens
     SET cozinha_qtd = quantidade
   WHERE venda_id = v.id
     AND id = ANY(COALESCE(_itens, '{}'::uuid[]))
     AND cozinha_qtd IS DISTINCT FROM quantidade;
END;
$$;
REVOKE ALL ON FUNCTION public.venda_itens_cozinha_marcar(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venda_itens_cozinha_marcar(uuid, uuid[]) TO authenticated;
