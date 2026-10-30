CREATE OR REPLACE FUNCTION public.entregador_responder_entrega(_entrega uuid, _aceita boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e public.entregas%ROWTYPE; _nome text;
BEGIN
  SELECT * INTO e FROM public.entregas WHERE id = _entrega FOR UPDATE;
  -- Vale em qualquer depósito onde a pessoa é entregador ativo (não depende do depósito selecionado).
  IF NOT FOUND OR auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.funcionarios f JOIN public.cargos c ON c.id = f.cargo_id
    WHERE f.id = e.entregador_id AND f.deposito_id = e.deposito_id AND f.user_id = auth.uid()
      AND f.ativo AND lower(c.nome) = 'entregador'
  ) THEN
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