CREATE OR REPLACE FUNCTION public.gerar_codigo_produto(_categoria_id uuid)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_prefixo SMALLINT; v_seq INT; v_codigo TEXT; v_dep UUID;
BEGIN
  SELECT prefixo, deposito_id INTO v_prefixo, v_dep FROM public.categorias WHERE id=_categoria_id;
  IF v_prefixo IS NULL THEN RAISE EXCEPTION 'Categoria não encontrada'; END IF;
  PERFORM public.exigir_deposito_ativo(v_dep);

  FOR v_seq IN 1..99 LOOP
    v_codigo := LPAD(v_prefixo::TEXT,2,'0') || LPAD(v_seq::TEXT,2,'0');
    IF NOT EXISTS (
      SELECT 1 FROM public.produtos
      WHERE deposito_id=v_dep AND codigo=v_codigo
    ) THEN
      RETURN v_codigo;
    END IF;
  END LOOP;

  RAISE EXCEPTION 'Limite de 99 produtos por categoria atingido';
END; $function$;