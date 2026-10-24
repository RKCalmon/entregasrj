DO $$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)'::regprocedure) INTO definition;
 definition := replace(definition, 'DECLARE a public.caixa_autorizacoes%rowtype;', E'#variable_conflict use_variable\nDECLARE a public.caixa_autorizacoes%rowtype;');
 EXECUTE definition;
END;
$$;