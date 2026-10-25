ALTER TABLE public.clientes ADD COLUMN pode_comprar_fiado boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.clientes.pode_comprar_fiado IS 'Autorização explícita da equipe para compras fiado e acesso à conta corrente no app; desativada por padrão.';
CREATE OR REPLACE FUNCTION public.validar_autorizacao_fiado() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NEW.forma_pagamento='fiado' AND NEW.status='finalizada' THEN
  IF TG_OP='UPDATE' AND OLD.status='finalizada' AND OLD.forma_pagamento='fiado' AND OLD.cliente_id IS NOT DISTINCT FROM NEW.cliente_id AND NEW.total<=OLD.total THEN RETURN NEW; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.clientes WHERE id=NEW.cliente_id AND deposito_id=NEW.deposito_id AND pode_comprar_fiado) THEN RAISE EXCEPTION 'Este cliente não está autorizado a comprar fiado.'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER validar_autorizacao_fiado_venda BEFORE INSERT OR UPDATE ON public.vendas FOR EACH ROW EXECUTE FUNCTION public.validar_autorizacao_fiado();