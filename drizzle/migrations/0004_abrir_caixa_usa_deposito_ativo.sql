CREATE OR REPLACE FUNCTION public.abrir_caixa(_valor_abertura numeric, _observacoes text DEFAULT NULL::text, _deposito_id uuid DEFAULT NULL::uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_id UUID; v_aberta UUID; v_dep UUID;
BEGIN
  v_dep := COALESCE(_deposito_id, public.deposito_ativo(auth.uid()));
  IF v_dep IS NULL THEN RAISE EXCEPTION 'Depósito não informado'; END IF;
  IF NOT (public.is_super_admin(auth.uid()) OR public.pertence_deposito(auth.uid(), v_dep)) THEN
    RAISE EXCEPTION 'Você não tem acesso a este depósito';
  END IF;
  SELECT id INTO v_aberta FROM public.caixa_sessoes WHERE status='aberta' AND deposito_id=v_dep LIMIT 1;
  IF v_aberta IS NOT NULL THEN RAISE EXCEPTION 'Já existe um caixa aberto neste depósito'; END IF;
  INSERT INTO public.caixa_sessoes (aberto_por, valor_abertura, observacoes, deposito_id)
    VALUES (auth.uid(), COALESCE(_valor_abertura,0), _observacoes, v_dep)
    RETURNING id INTO v_id;
  RETURN v_id;
END; $function$;