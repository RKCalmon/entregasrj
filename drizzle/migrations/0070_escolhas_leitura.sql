-- Bloco 3, Task 8: as escolhas em "Meus pedidos".
-- cliente_historico(): mesma assinatura, mesmo retorno e mesmas conferências da 0051; cada item
-- ganha 'escolhas' (o retrato congelado em venda_itens.escolhas, nulo no item sem opções). O
-- preço continua sendo o preco_unitario, já com o acréscimo das escolhas.
-- entregador_minhas_entregas(_historico) não devolve itens e não muda: os itens do entregador vêm
-- de verPedidoEntregador (tracking.functions.ts), que lê venda_itens pelo servidor.
-- Idempotente (CREATE OR REPLACE, REVOKE/GRANT repetíveis).
CREATE OR REPLACE FUNCTION public.cliente_historico()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH loja AS (SELECT public.deposito_ativo(auth.uid()) AS id),
  meus AS (
    SELECT c.id FROM public.clientes c, loja
     WHERE auth.uid() IS NOT NULL
       AND c.portal_usuario_id = auth.uid()
       AND c.deposito_id = loja.id
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', v.id,
      'numero', v.numero,
      'tipo', v.tipo,
      'status', v.status,
      'total', v.total,
      'taxa_entrega', v.taxa_entrega,
      'taxa_servico', v.taxa_servico,
      'desconto', v.desconto,
      'forma_pagamento', v.forma_pagamento,
      'finalizada_em', v.finalizada_em,
      'created_at', v.created_at,
      'itens', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'descricao', p.descricao,
                 'quantidade', i.quantidade,
                 'preco_unitario', i.preco_unitario,
                 'observacoes', i.observacoes,
                 'escolhas', i.escolhas) ORDER BY i.created_at, i.id), '[]'::jsonb)
          FROM public.venda_itens i
          LEFT JOIN public.produtos p ON p.id = i.produto_id
         WHERE i.venda_id = v.id),
      'entrega', (
        SELECT jsonb_build_object(
                 'id', e.id,
                 'status', e.status,
                 'entregador_primeiro_nome', NULLIF(split_part(btrim(f.nome), ' ', 1), ''))
          FROM public.entregas e
          LEFT JOIN public.funcionarios f ON f.id = e.entregador_id
         WHERE e.venda_id = v.id
         ORDER BY e.created_at DESC
         LIMIT 1)
    ) ORDER BY v.created_at DESC, v.numero DESC), '[]'::jsonb)
  FROM public.vendas v, loja
  WHERE v.deposito_id = loja.id
    AND v.cliente_id IN (SELECT id FROM meus)
$$;

REVOKE ALL ON FUNCTION public.cliente_historico() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cliente_historico() TO authenticated;
