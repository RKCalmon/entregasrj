-- Preserve the existing wake/drain 30-second schedule; include the actual initial delivery status.
DO $$
DECLARE fn regprocedure; definition text;
BEGIN
 FOREACH fn IN ARRAY ARRAY['public.entrega_avisos_tick()'::regprocedure,'public.tg_entrega_avisos_fila()'::regprocedure,'public.entrega_aviso_consumir(uuid,uuid,text)'::regprocedure] LOOP
  definition := pg_get_functiondef(fn);
  definition := replace(definition, '(''recebido'',''preparando'')', '(''pendente'',''recebido'',''preparando'')');
  EXECUTE definition;
 END LOOP;
END $$;