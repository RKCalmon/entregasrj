ALTER TABLE public.entregas
  ADD COLUMN IF NOT EXISTS aceite text CHECK (aceite IN ('pendente','aceito','recusado')),
  ADD COLUMN IF NOT EXISTS aceite_entregador_nome text,
  ADD COLUMN IF NOT EXISTS aceite_respondido_em timestamptz,
  ADD COLUMN IF NOT EXISTS aceite_visto boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.tg_entregas_aceite()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_setting('app.aceite_rpc', true) = '1' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR NEW.entregador_id IS DISTINCT FROM OLD.entregador_id THEN
    IF NEW.entregador_id IS NULL THEN
      NEW.aceite := NULL;
    ELSE
      NEW.aceite := 'pendente';
      NEW.aceite_visto := true;
      NEW.aceite_entregador_nome := NULL;
      NEW.aceite_respondido_em := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS entregas_aceite ON public.entregas;
CREATE TRIGGER entregas_aceite BEFORE INSERT OR UPDATE OF entregador_id ON public.entregas
FOR EACH ROW EXECUTE FUNCTION public.tg_entregas_aceite();

CREATE OR REPLACE FUNCTION public.entregador_responder_entrega(_entrega uuid, _aceita boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e public.entregas%ROWTYPE; _nome text;
BEGIN
  SELECT * INTO e FROM public.entregas WHERE id = _entrega FOR UPDATE;
  IF NOT FOUND OR NOT public.entregador_da_entrega(_entrega) THEN
    RAISE EXCEPTION 'Você não é o entregador desta entrega.';
  END IF;
  IF e.aceite IS DISTINCT FROM 'pendente' THEN
    RAISE EXCEPTION 'Esta entrega já foi respondida.';
  END IF;
  SELECT nome INTO _nome FROM public.funcionarios WHERE id = e.entregador_id;
  PERFORM set_config('app.aceite_rpc', '1', true);
  UPDATE public.entregas SET
    aceite = CASE WHEN _aceita THEN 'aceito' ELSE 'recusado' END,
    aceite_entregador_nome = _nome,
    aceite_respondido_em = now(),
    aceite_visto = false,
    entregador_id = CASE WHEN _aceita THEN entregador_id ELSE NULL END
  WHERE id = _entrega;
  PERFORM set_config('app.aceite_rpc', '0', true);
END $$;

REVOKE ALL ON FUNCTION public.entregador_responder_entrega(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.entregador_responder_entrega(uuid, boolean) TO authenticated;