ALTER POLICY "Equipe e cliente leem seu rastreio" ON public.entrega_rastreios USING (
 deposito_id=public.deposito_atual_usuario() AND (
 public.entregador_da_entrega(entrega_id) OR public.is_admin_or_manager(auth.uid()) OR public.is_caixa(auth.uid()) OR EXISTS (
 SELECT 1 FROM public.entregas e JOIN public.vendas v ON v.id=e.venda_id JOIN public.clientes c ON c.id=v.cliente_id WHERE e.id=entrega_id AND c.portal_usuario_id=auth.uid()
 )));
COMMENT ON POLICY "Equipe e cliente leem seu rastreio" ON public.entrega_rastreios IS 'Token apenas para entregador atribuído, gestão/caixa e cliente proprietário no depósito ativo.';