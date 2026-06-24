
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'clientes','produtos','vendas','venda_itens','entregas','cliente_lancamentos',
    'caixa_movimentos','caixa_sessoes','estoque_movimentos','fornecedores',
    'funcionarios','categorias','cargos','empresa_config'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', t);
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;
