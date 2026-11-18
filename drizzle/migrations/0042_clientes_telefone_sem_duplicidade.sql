CREATE OR REPLACE FUNCTION public.cliente_telefone_cadastrado(_deposito uuid,_telefone text,_ignorar uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
SELECT length(regexp_replace(coalesce(_telefone,''),'[^0-9]','','g'))>=10 AND EXISTS(SELECT 1 FROM public.clientes c WHERE c.deposito_id=_deposito AND c.id IS DISTINCT FROM _ignorar AND regexp_replace(coalesce(c.telefone,''),'[^0-9]','','g')=regexp_replace(_telefone,'[^0-9]','','g'));
$$;
REVOKE ALL ON FUNCTION public.cliente_telefone_cadastrado(uuid,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cliente_telefone_cadastrado(uuid,text,uuid) TO service_role,authenticated;
CREATE OR REPLACE FUNCTION public.validar_telefone_cliente_unico() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF TG_OP='UPDATE' AND regexp_replace(coalesce(NEW.telefone,''),'[^0-9]','','g')=regexp_replace(coalesce(OLD.telefone,''),'[^0-9]','','g') AND NEW.deposito_id=OLD.deposito_id THEN RETURN NEW; END IF;
 IF length(regexp_replace(coalesce(NEW.telefone,''),'[^0-9]','','g'))<10 THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.deposito_id::text,8163));
 IF public.cliente_telefone_cadastrado(NEW.deposito_id,NEW.telefone,NEW.id) THEN RAISE EXCEPTION 'Este telefone já está cadastrado neste estabelecimento. Utilize o cadastro existente.' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.validar_telefone_cliente_unico() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER clientes_telefone_unico BEFORE INSERT OR UPDATE OF telefone,deposito_id ON public.clientes FOR EACH ROW EXECUTE FUNCTION public.validar_telefone_cliente_unico();
NOTIFY pgrst,'reload schema';