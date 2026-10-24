CREATE TABLE public.auditoria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deposito_id uuid REFERENCES public.depositos(id),
  user_id uuid,
  user_nome text,
  acao text NOT NULL,
  entidade text NOT NULL,
  registro_id uuid,
  descricao text NOT NULL DEFAULT '',
  valor numeric,
  detalhes jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.auditoria TO authenticated;
GRANT ALL ON public.auditoria TO service_role;

ALTER TABLE public.auditoria ENABLE ROW LEVEL SECURITY;

CREATE POLICY auditoria_select ON public.auditoria FOR SELECT TO authenticated
  USING (public.pertence_deposito(auth.uid(), deposito_id) OR public.is_super_admin(auth.uid()));

CREATE POLICY auditoria_insert ON public.auditoria FOR INSERT TO authenticated
  WITH CHECK (public.pertence_deposito(auth.uid(), deposito_id));

CREATE INDEX auditoria_deposito_data_idx ON public.auditoria (deposito_id, created_at DESC);
CREATE INDEX auditoria_entidade_idx ON public.auditoria (entidade);
CREATE INDEX auditoria_created_idx ON public.auditoria (created_at DESC);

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

CREATE TRIGGER trg_auditoria_vendas AFTER INSERT OR UPDATE OR DELETE ON public.vendas FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_venda_itens AFTER INSERT OR UPDATE OR DELETE ON public.venda_itens FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_produtos AFTER INSERT OR UPDATE OR DELETE ON public.produtos FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_clientes AFTER INSERT OR UPDATE OR DELETE ON public.clientes FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_cliente_enderecos AFTER INSERT OR UPDATE OR DELETE ON public.cliente_enderecos FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_cliente_lancamentos AFTER INSERT OR UPDATE OR DELETE ON public.cliente_lancamentos FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_funcionarios AFTER INSERT OR UPDATE OR DELETE ON public.funcionarios FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_fornecedores AFTER INSERT OR UPDATE OR DELETE ON public.fornecedores FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_categorias AFTER INSERT OR UPDATE OR DELETE ON public.categorias FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_subcategorias AFTER INSERT OR UPDATE OR DELETE ON public.subcategorias FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_cargos AFTER INSERT OR UPDATE OR DELETE ON public.cargos FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_entregas AFTER INSERT OR UPDATE OR DELETE ON public.entregas FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_cortesias AFTER INSERT OR UPDATE OR DELETE ON public.cortesias FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_cortesia_itens AFTER INSERT OR UPDATE OR DELETE ON public.cortesia_itens FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_pedidos_app AFTER INSERT OR UPDATE OR DELETE ON public.pedidos_app FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_caixa_sessoes AFTER INSERT OR UPDATE OR DELETE ON public.caixa_sessoes FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_caixa_movimentos AFTER INSERT OR UPDATE OR DELETE ON public.caixa_movimentos FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_estoque_movimentos AFTER INSERT OR UPDATE OR DELETE ON public.estoque_movimentos FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_nfce_notas AFTER INSERT OR UPDATE OR DELETE ON public.nfce_notas FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_empresa_config AFTER INSERT OR UPDATE OR DELETE ON public.empresa_config FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_depositos AFTER INSERT OR UPDATE OR DELETE ON public.depositos FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_profiles AFTER INSERT OR UPDATE OR DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_usuario_depositos AFTER INSERT OR UPDATE OR DELETE ON public.usuario_depositos FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();
CREATE TRIGGER trg_auditoria_user_roles AFTER INSERT OR UPDATE OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria();

CREATE OR REPLACE FUNCTION public.registrar_auditoria(
  _deposito_id uuid,
  _user_id uuid,
  _acao text,
  _entidade text,
  _descricao text,
  _registro_id uuid DEFAULT NULL,
  _valor numeric DEFAULT NULL,
  _detalhes jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_nome text;
  v_id uuid;
BEGIN
  IF _user_id IS NOT NULL AND NOT (public.pertence_deposito(_user_id, _deposito_id) OR public.is_super_admin(_user_id)) THEN
    RAISE EXCEPTION 'Usuário não pertence a este depósito.';
  END IF;
  IF _user_id IS NOT NULL THEN
    SELECT nome INTO v_nome FROM public.profiles WHERE id = _user_id;
  END IF;
  INSERT INTO public.auditoria (deposito_id, user_id, user_nome, acao, entidade, registro_id, descricao, valor, detalhes)
  VALUES (_deposito_id, _user_id, v_nome, _acao, _entidade, _registro_id, COALESCE(_descricao, ''), _valor, _detalhes)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.registrar_auditoria(uuid, uuid, text, text, text, uuid, numeric, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_auditoria(uuid, uuid, text, text, text, uuid, numeric, jsonb) TO service_role;