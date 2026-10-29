DO $$
DECLARE tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['clientes','produtos','vendas','venda_itens','entregas','cliente_lancamentos','caixa_movimentos','caixa_sessoes','estoque_movimentos','fornecedores','funcionarios','categorias','subcategorias','cargos','empresa_config','auditoria','pedidos_app','notificacoes','produto_tags','tags','cliente_enderecos','cortesias','cortesia_itens','depositos','nfce_notas'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename=tabela) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tabela);
    END IF;
  END LOOP;
END $$;