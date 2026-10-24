CREATE OR REPLACE FUNCTION public.tg_auditoria()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_nome text;
  v_dep uuid;
  v_reg uuid;
  v_descricao text;
  v_valor numeric;
  v_row jsonb;
BEGIN
  -- Ignora atualizações que só mudam campos de controle (ex.: depósito ativo, updated_at),
  -- evitando registros em massa sem alteração real de dados.
  IF TG_OP = 'UPDATE'
     AND to_jsonb(NEW) - 'updated_at' - 'deposito_ativo_id'
         IS NOT DISTINCT FROM to_jsonb(OLD) - 'updated_at' - 'deposito_ativo_id' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  BEGIN
    v_reg := (v_row->>'id')::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_reg := NULL;
  END;
  IF v_row ? 'deposito_id' AND v_row->>'deposito_id' IS NOT NULL THEN
    BEGIN
      v_dep := (v_row->>'deposito_id')::uuid;
    EXCEPTION WHEN OTHERS THEN
      v_dep := NULL;
    END;
  END IF;
  IF v_uid IS NOT NULL THEN
    SELECT nome INTO v_nome FROM public.profiles WHERE id = v_uid;
  END IF;
  v_descricao := COALESCE(
    v_row->>'nome',
    v_row->>'descricao',
    v_row->>'razao_social',
    v_row->>'cliente_nome',
    v_row->>'titulo',
    ''
  );
  v_valor := COALESCE(
    CASE WHEN v_row ? 'total' AND v_row->>'total' ~ '^-?[0-9]+(\.[0-9]+)?$' THEN (v_row->>'total')::numeric END,
    CASE WHEN v_row ? 'valor' AND v_row->>'valor' ~ '^-?[0-9]+(\.[0-9]+)?$' THEN (v_row->>'valor')::numeric END,
    CASE WHEN v_row ? 'subtotal' AND v_row->>'subtotal' ~ '^-?[0-9]+(\.[0-9]+)?$' THEN (v_row->>'subtotal')::numeric END
  );
  INSERT INTO public.auditoria (deposito_id, user_id, user_nome, acao, entidade, registro_id, descricao, valor, detalhes)
  VALUES (
    v_dep,
    v_uid,
    v_nome,
    lower(TG_OP),
    TG_TABLE_NAME,
    v_reg,
    v_descricao,
    v_valor,
    CASE WHEN TG_OP = 'UPDATE'
      THEN jsonb_build_object('antes', to_jsonb(OLD), 'depois', to_jsonb(NEW))
      ELSE v_row
    END
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;