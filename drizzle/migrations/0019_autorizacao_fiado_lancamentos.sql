CREATE OR REPLACE FUNCTION public.validar_autorizacao_debito_fiado() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NEW.tipo='debito' THEN
  IF TG_OP='UPDATE' AND OLD.tipo='debito' AND OLD.cliente_id IS NOT DISTINCT FROM NEW.cliente_id AND OLD.deposito_id IS NOT DISTINCT FROM NEW.deposito_id AND NEW.valor<=OLD.valor THEN RETURN NEW; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.clientes WHERE id=NEW.cliente_id AND deposito_id=NEW.deposito_id AND pode_comprar_fiado) THEN RAISE EXCEPTION 'Este cliente não está autorizado a comprar fiado.'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER validar_autorizacao_debito_fiado BEFORE INSERT OR UPDATE ON public.cliente_lancamentos FOR EACH ROW EXECUTE FUNCTION public.validar_autorizacao_debito_fiado();