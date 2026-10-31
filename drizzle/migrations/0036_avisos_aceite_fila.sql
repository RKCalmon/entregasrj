-- lovable-cron-fallback-reviewed: time-based 30-second delivery reminders; schedule wakes on enqueue and unschedules after drain, never polls while idle.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE TABLE public.entrega_avisos_pendentes (
 entrega_id uuid PRIMARY KEY REFERENCES public.entregas(id) ON DELETE CASCADE,
 entregador_id uuid NOT NULL,
 geracao uuid NOT NULL DEFAULT gen_random_uuid(),
 proximo_em timestamptz NOT NULL DEFAULT now(),
 requisicao_hash text,
 requisicao_expira timestamptz
);
GRANT ALL ON public.entrega_avisos_pendentes TO service_role;
ALTER TABLE public.entrega_avisos_pendentes ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.entrega_avisos_pendentes IS 'Private transient push queue; no operational or GPS history. Not published to Realtime.';
CREATE INDEX entrega_avisos_proximo_idx ON public.entrega_avisos_pendentes(proximo_em);
CREATE TABLE public.entrega_avisos_config(id boolean PRIMARY KEY DEFAULT true CHECK(id),url text NOT NULL);
GRANT ALL ON public.entrega_avisos_config TO service_role;
ALTER TABLE public.entrega_avisos_config ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.entrega_avisos_tick() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE r record; segredo text; destino text;
BEGIN
 PERFORM pg_advisory_xact_lock(87321451);
 DELETE FROM public.entrega_avisos_pendentes q WHERE NOT EXISTS (
 SELECT 1 FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id
 JOIN public.cargos c ON c.id=f.cargo_id JOIN public.vendas v ON v.id=e.venda_id
 WHERE e.id=q.entrega_id AND e.entregador_id=q.entregador_id AND e.aceite='pendente'
 AND e.status IN ('recebido','preparando') AND v.status='finalizada' AND f.ativo
 AND f.deposito_id=e.deposito_id AND lower(c.nome)='entregador'
 AND EXISTS (SELECT 1 FROM public.push_subscriptions s WHERE s.user_id=f.user_id));
 IF NOT EXISTS (SELECT 1 FROM public.entrega_avisos_pendentes) THEN
 PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname='entrega-avisos-aceite';
 RETURN;
 END IF;
 SELECT url INTO destino FROM public.entrega_avisos_config WHERE id=true;
 IF destino IS NULL THEN RETURN; END IF;
 FOR r IN SELECT * FROM public.entrega_avisos_pendentes WHERE proximo_em<=now() ORDER BY proximo_em LIMIT 50 FOR UPDATE SKIP LOCKED LOOP
 segredo := encode(gen_random_bytes(32),'hex');
 UPDATE public.entrega_avisos_pendentes SET requisicao_hash=encode(digest(segredo,'sha256'),'hex'), requisicao_expira=now()+interval '30 seconds',proximo_em=now()+interval '29 seconds' WHERE entrega_id=r.entrega_id;
 PERFORM net.http_post(url:=destino,
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||segredo),
 body:=jsonb_build_object('entregaId',r.entrega_id,'geracao',r.geracao),timeout_milliseconds:=5000);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.entrega_avisos_tick() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.entrega_avisos_tick() TO service_role;
CREATE OR REPLACE FUNCTION public.tg_entrega_avisos_fila() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(87321451);
 IF NEW.aceite='pendente' AND NEW.entregador_id IS NOT NULL AND NEW.status IN ('recebido','preparando') THEN
 IF EXISTS (SELECT 1 FROM public.vendas v WHERE v.id=NEW.venda_id AND v.status='finalizada') AND EXISTS (
 SELECT 1 FROM public.funcionarios f JOIN public.cargos c ON c.id=f.cargo_id JOIN public.push_subscriptions s ON s.user_id=f.user_id
 WHERE f.id=NEW.entregador_id AND f.ativo AND f.deposito_id=NEW.deposito_id AND lower(c.nome)='entregador') THEN
 INSERT INTO public.entrega_avisos_pendentes(entrega_id,entregador_id) VALUES(NEW.id,NEW.entregador_id)
 ON CONFLICT(entrega_id) DO UPDATE SET entregador_id=EXCLUDED.entregador_id,geracao=gen_random_uuid(),proximo_em=now(),requisicao_hash=NULL,requisicao_expira=NULL
 WHERE entrega_avisos_pendentes.entregador_id IS DISTINCT FROM EXCLUDED.entregador_id;
 END IF;
 ELSE DELETE FROM public.entrega_avisos_pendentes WHERE entrega_id=NEW.id;
 END IF;
 IF EXISTS(SELECT 1 FROM public.entrega_avisos_pendentes) THEN
 IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='entrega-avisos-aceite') THEN
 PERFORM cron.schedule('entrega-avisos-aceite','30 seconds','select public.entrega_avisos_tick()');
 END IF;
 ELSE PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname='entrega-avisos-aceite';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_entrega_avisos_fila() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER entregas_avisos_fila AFTER INSERT OR UPDATE OF entregador_id,aceite,status ON public.entregas FOR EACH ROW EXECUTE FUNCTION public.tg_entrega_avisos_fila();
CREATE OR REPLACE FUNCTION public.entrega_aviso_consumir(_entrega uuid,_geracao uuid,_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 UPDATE public.entrega_avisos_pendentes q SET requisicao_hash=NULL,requisicao_expira=NULL
 WHERE q.entrega_id=_entrega AND q.geracao=_geracao AND q.requisicao_hash=_hash AND q.requisicao_expira>now()
 AND EXISTS(SELECT 1 FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id JOIN public.cargos c ON c.id=f.cargo_id JOIN public.vendas v ON v.id=e.venda_id
 WHERE e.id=q.entrega_id AND e.entregador_id=q.entregador_id AND e.aceite='pendente' AND e.status IN('recebido','preparando') AND v.status='finalizada' AND f.ativo AND f.deposito_id=e.deposito_id AND lower(c.nome)='entregador');
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.entrega_aviso_consumir(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.entrega_aviso_consumir(uuid,uuid,text) TO service_role;