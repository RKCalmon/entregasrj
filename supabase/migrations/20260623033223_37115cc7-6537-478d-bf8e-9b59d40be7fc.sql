
ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS valor_recebido NUMERIC;

-- Cleanup zero/negative value sales (and related rows via FK / explicit deletes)
DELETE FROM public.entregas WHERE venda_id IN (SELECT id FROM public.vendas WHERE COALESCE(total,0) <= 0);
DELETE FROM public.caixa_movimentos WHERE venda_id IN (SELECT id FROM public.vendas WHERE COALESCE(total,0) <= 0);
DELETE FROM public.estoque_movimentos WHERE venda_id IN (SELECT id FROM public.vendas WHERE COALESCE(total,0) <= 0);
DELETE FROM public.cliente_lancamentos WHERE venda_id IN (SELECT id FROM public.vendas WHERE COALESCE(total,0) <= 0);
DELETE FROM public.venda_itens WHERE venda_id IN (SELECT id FROM public.vendas WHERE COALESCE(total,0) <= 0);
DELETE FROM public.vendas WHERE COALESCE(total,0) <= 0;
