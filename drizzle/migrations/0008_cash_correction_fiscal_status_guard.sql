DO $migration$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)'::regprocedure) INTO definition;
 definition := replace(definition, $old$status NOT IN ('cancelada','erro','rejeitada')$old$, $new$status NOT IN ('cancelada','cancelado','erro','rejeitada','erro_autorizacao')$new$);
 EXECUTE definition;
END;
$migration$;