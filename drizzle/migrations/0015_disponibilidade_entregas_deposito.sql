ALTER TABLE public.empresa_config ADD COLUMN entregas_habilitadas boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.entregas_disponiveis(_deposito_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
 SELECT EXISTS (SELECT 1 FROM public.depositos d WHERE d.id = _deposito_id AND d.ativo)
 AND COALESCE((SELECT e.entregas_habilitadas FROM public.empresa_config e WHERE e.deposito_id = _deposito_id LIMIT 1), true)
 AND EXISTS (SELECT 1 FROM public.caixa_sessoes c WHERE c.deposito_id = _deposito_id AND c.status = 'aberta');
$$;
REVOKE ALL ON FUNCTION public.entregas_disponiveis(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entregas_disponiveis(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.definir_entregas_habilitadas(_deposito_id uuid, _habilitadas boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.pertence_deposito(auth.uid(), _deposito_id)
 OR NOT (public.is_super_admin(auth.uid()) OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid() AND r.role::text <> 'cliente')) THEN
  RAISE EXCEPTION 'Você não tem permissão para alterar as entregas deste depósito.';
 END IF;
 IF _habilitadas IS NULL THEN RAISE EXCEPTION 'Informe a disponibilidade das entregas.'; END IF;
 UPDATE public.empresa_config SET entregas_habilitadas = _habilitadas WHERE deposito_id = _deposito_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Configure a empresa deste depósito antes de alterar as entregas.'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.definir_entregas_habilitadas(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.definir_entregas_habilitadas(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.validar_disponibilidade_pedido_app()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
 IF NOT public.entregas_disponiveis(NEW.deposito_id) THEN
  RAISE EXCEPTION 'Não estamos fazendo entregas nesse momento, tente mais tarde.';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER trg_validar_disponibilidade_pedido_app BEFORE INSERT ON public.pedidos_app FOR EACH ROW EXECUTE FUNCTION public.validar_disponibilidade_pedido_app();