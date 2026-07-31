CREATE OR REPLACE FUNCTION public.deposito_atual_usuario()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ud.deposito_id
  FROM public.usuario_depositos ud
  WHERE ud.user_id = auth.uid()
  LIMIT 1
$$;

GRANT EXECUTE ON FUNCTION public.deposito_atual_usuario() TO authenticated, anon, service_role;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'caixa_movimentos','caixa_sessoes','cargos','categorias','cliente_enderecos',
    'cliente_lancamentos','clientes','cortesia_itens','cortesias','entregas',
    'estoque_movimentos','fornecedores','funcionarios','notificacoes','pedidos_app',
    'produtos','profiles','subcategorias','venda_itens','vendas'
  ]
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN deposito_id SET DEFAULT public.deposito_atual_usuario()', t
    );
  END LOOP;
END $$;