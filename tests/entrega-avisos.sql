-- Run transactionally: verifies real triggers without changing deliveries or sending pushes.
BEGIN;
DO $$
DECLARE entrega uuid; courier uuid; generation uuid;
BEGIN
 SELECT e.id,f.id INTO entrega,courier FROM public.entregas e
 JOIN public.vendas v ON v.id=e.venda_id
 JOIN public.funcionarios f ON f.deposito_id=e.deposito_id AND f.ativo
 JOIN public.cargos c ON c.id=f.cargo_id AND lower(c.nome)='entregador'
 WHERE v.status='finalizada' AND EXISTS(SELECT 1 FROM public.push_subscriptions s WHERE s.user_id=f.user_id)
 LIMIT 1;
 IF entrega IS NULL THEN RAISE EXCEPTION 'No finalized delivery and subscribed courier available to verify reminders'; END IF;
 UPDATE public.entregas SET entregador_id=NULL WHERE id=entrega;
 UPDATE public.entregas SET entregador_id=courier,status='pendente',aceite='pendente' WHERE id=entrega;
 SELECT geracao INTO generation FROM public.entrega_avisos_pendentes WHERE entrega_id=entrega;
 IF generation IS NULL THEN RAISE EXCEPTION 'Pending acceptance was not enqueued'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='entrega-avisos-aceite' AND schedule='30 seconds') THEN RAISE EXCEPTION '30-second schedule missing'; END IF;
 IF public.entrega_aviso_consumir(entrega,generation,repeat('0',64)) THEN RAISE EXCEPTION 'Invalid capability accepted'; END IF;
 UPDATE public.entregas SET aceite='aceito' WHERE id=entrega;
 IF EXISTS(SELECT 1 FROM public.entrega_avisos_pendentes WHERE entrega_id=entrega) THEN RAISE EXCEPTION 'Accepted delivery still queued'; END IF;
 UPDATE public.entregas SET aceite='pendente' WHERE id=entrega;
 UPDATE public.entregas SET aceite='recusado',entregador_id=NULL WHERE id=entrega;
 IF EXISTS(SELECT 1 FROM public.entrega_avisos_pendentes WHERE entrega_id=entrega) THEN RAISE EXCEPTION 'Refused delivery still queued'; END IF;
 UPDATE public.entregas SET entregador_id=courier,aceite='pendente' WHERE id=entrega;
 IF EXISTS(SELECT 1 FROM public.entrega_avisos_pendentes WHERE entrega_id=entrega AND geracao=generation) THEN RAISE EXCEPTION 'Assignment generation reused'; END IF;
 UPDATE public.entregas SET status='cancelada' WHERE id=entrega;
 IF EXISTS(SELECT 1 FROM public.entrega_avisos_pendentes WHERE entrega_id=entrega) THEN RAISE EXCEPTION 'Cancelled delivery still queued'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.entrega_avisos_pendentes) AND EXISTS(SELECT 1 FROM cron.job WHERE jobname='entrega-avisos-aceite') THEN RAISE EXCEPTION 'Idle schedule still running'; END IF;
END $$;
ROLLBACK;