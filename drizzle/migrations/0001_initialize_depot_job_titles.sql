CREATE OR REPLACE FUNCTION public.inicializar_cargos_deposito()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.cargos (deposito_id, nome, is_system)
  SELECT NEW.id, padrao.nome, true
  FROM (VALUES ('Atendente'), ('Auxiliar de Serviços Gerais'), ('Caixa'), ('Diretor'), ('Entregador'), ('Gerente')) AS padrao(nome)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.cargos existente
    WHERE existente.deposito_id = NEW.id
      AND lower(btrim(existente.nome)) = lower(padrao.nome)
  );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.inicializar_cargos_deposito() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_deposito_cargos_iniciais
AFTER INSERT ON public.depositos
FOR EACH ROW EXECUTE FUNCTION public.inicializar_cargos_deposito();