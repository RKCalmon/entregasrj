CREATE TABLE public.entrega_rastreios (
 entrega_id uuid PRIMARY KEY REFERENCES public.entregas(id) ON DELETE CASCADE,
 deposito_id uuid NOT NULL REFERENCES public.depositos(id),
 token text NOT NULL DEFAULT encode(extensions.gen_random_bytes(32),'hex') UNIQUE,
 expira_em timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
 latitude double precision CHECK (latitude BETWEEN -90 AND 90),
 longitude double precision CHECK (longitude BETWEEN -180 AND 180),
 precisao double precision CHECK (precisao >= 0),
 atualizado_em timestamptz,
 destino_lat double precision CHECK (destino_lat BETWEEN -90 AND 90),
 destino_lng double precision CHECK (destino_lng BETWEEN -180 AND 180),
 destino_consultado boolean NOT NULL DEFAULT false,
 ativo boolean NOT NULL DEFAULT true
);
GRANT SELECT ON public.entrega_rastreios TO authenticated;
GRANT ALL ON public.entrega_rastreios TO service_role;
ALTER TABLE public.entrega_rastreios ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Equipe e cliente leem seu rastreio" ON public.entrega_rastreios FOR SELECT TO authenticated USING (
 deposito_id = public.deposito_atual_usuario() AND EXISTS (
 SELECT 1 FROM public.entregas e JOIN public.vendas v ON v.id=e.venda_id
 WHERE e.id=entrega_id AND (
 NOT public.has_role(auth.uid(),'cliente') OR EXISTS (SELECT 1 FROM public.clientes c WHERE c.id=v.cliente_id AND c.portal_usuario_id=auth.uid())
 )));

CREATE OR REPLACE FUNCTION public.entregador_da_entrega(_entrega uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id JOIN public.cargos c ON c.id=f.cargo_id WHERE e.id=_entrega AND e.deposito_id=public.deposito_atual_usuario() AND f.deposito_id=e.deposito_id AND f.user_id=auth.uid() AND f.ativo AND lower(c.nome)='entregador' AND NOT public.has_role(auth.uid(),'cliente'));
$$;
REVOKE ALL ON FUNCTION public.entregador_da_entrega(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entregador_da_entrega(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rastreio_sincronizar_entrega() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.status='em_rota' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.entregador_id IS DISTINCT FROM NEW.entregador_id) THEN
 INSERT INTO public.entrega_rastreios(entrega_id,deposito_id) VALUES(NEW.id,NEW.deposito_id)
 ON CONFLICT(entrega_id) DO UPDATE SET token=encode(extensions.gen_random_bytes(32),'hex'), expira_em=now()+interval '24 hours',ativo=true,latitude=NULL,longitude=NULL,atualizado_em=NULL,destino_lat=NULL,destino_lng=NULL,destino_consultado=false;
 ELSIF NEW.status<>'em_rota' THEN
 UPDATE public.entrega_rastreios SET ativo=false,latitude=NULL,longitude=NULL,atualizado_em=NULL WHERE entrega_id=NEW.id;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER entrega_rastreio_estado AFTER INSERT OR UPDATE OF status,entregador_id ON public.entregas FOR EACH ROW EXECUTE FUNCTION public.rastreio_sincronizar_entrega();

CREATE OR REPLACE FUNCTION public.entregador_alterar_status(_entrega uuid,_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e public.entregas%ROWTYPE;
BEGIN
 SELECT * INTO e FROM public.entregas WHERE id=_entrega FOR UPDATE;
 IF NOT public.entregador_da_entrega(_entrega) THEN RAISE EXCEPTION 'Você não é o entregador desta entrega.'; END IF;
 IF _status='em_rota' AND e.status IN ('pendente','recebido','preparando') THEN
 UPDATE public.entregas SET status='em_rota',saiu_em=now() WHERE id=_entrega;
 ELSIF _status='entregue' AND e.status='em_rota' THEN
 UPDATE public.entregas SET status='entregue',entregue_em=now() WHERE id=_entrega;
 ELSE RAISE EXCEPTION 'Esta entrega não permite essa alteração de status.';
 END IF;
END; $$;
REVOKE ALL ON FUNCTION public.entregador_alterar_status(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entregador_alterar_status(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.entregador_atualizar_gps(_entrega uuid,_lat double precision,_lng double precision,_precisao double precision) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.entregador_da_entrega(_entrega) THEN RAISE EXCEPTION 'Você não é o entregador desta entrega.'; END IF;
 IF _lat IS NULL OR _lng IS NULL OR _precisao IS NULL OR NOT (_lat BETWEEN -90 AND 90) OR NOT (_lng BETWEEN -180 AND 180) OR NOT (_precisao BETWEEN 0 AND 100000) THEN RAISE EXCEPTION 'Localização inválida.'; END IF;
 UPDATE public.entrega_rastreios r SET latitude=_lat,longitude=_lng,precisao=_precisao,atualizado_em=now() WHERE entrega_id=_entrega AND ativo AND expira_em>now() AND EXISTS(SELECT 1 FROM public.entregas e WHERE e.id=_entrega AND e.status='em_rota');
 IF NOT FOUND THEN RAISE EXCEPTION 'Rastreamento encerrado.'; END IF;
END; $$;
REVOKE ALL ON FUNCTION public.entregador_atualizar_gps(uuid,double precision,double precision,double precision) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entregador_atualizar_gps(uuid,double precision,double precision,double precision) TO authenticated;

CREATE OR REPLACE FUNCTION public.rastreio_publico(_token text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE resultado jsonb;
BEGIN
 IF _token IS NULL OR _token !~ '^[a-f0-9]{64}$' THEN RETURN jsonb_build_object('ativo',false); END IF;
 SELECT jsonb_build_object('ativo',true,'status',e.status,'numero',v.numero,'destino',concat_ws(', ',NULLIF(e.logradouro,''),NULLIF(e.numero,''),NULLIF(e.bairro,''),NULLIF(e.cidade,''),NULLIF(e.uf,'')), 'destino_lat',r.destino_lat,'destino_lng',r.destino_lng,'latitude',CASE WHEN r.atualizado_em >= now()-interval '35 seconds' THEN r.latitude END,'longitude',CASE WHEN r.atualizado_em >= now()-interval '35 seconds' THEN r.longitude END,'atualizado_em',r.atualizado_em,'disponivel',COALESCE(r.atualizado_em >= now()-interval '35 seconds' AND r.latitude IS NOT NULL AND r.longitude IS NOT NULL,false)) INTO resultado
 FROM public.entrega_rastreios r JOIN public.entregas e ON e.id=r.entrega_id JOIN public.vendas v ON v.id=e.venda_id WHERE r.token=_token AND r.ativo AND r.expira_em>now() AND e.status='em_rota';
 RETURN COALESCE(resultado,jsonb_build_object('ativo',false));
END; $$;
REVOKE ALL ON FUNCTION public.rastreio_publico(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rastreio_publico(text) TO anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.rastreio_topico_ativo(_topico text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.entrega_rastreios r JOIN public.entregas e ON e.id=r.entrega_id WHERE 'rastreio:'||r.token=_topico AND r.ativo AND r.expira_em>now() AND e.status='em_rota');
$$;
REVOKE ALL ON FUNCTION public.rastreio_topico_ativo(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rastreio_topico_ativo(text) TO anon,authenticated;
CREATE POLICY "Link ativo recebe aviso sem dados" ON realtime.messages FOR SELECT TO anon,authenticated USING (public.rastreio_topico_ativo(realtime.topic()));
CREATE OR REPLACE FUNCTION public.rastreio_avisar_atualizacao() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM realtime.send('{}'::jsonb,'posicao','rastreio:'||NEW.token,true);
 RETURN NEW;
END; $$;
CREATE TRIGGER rastreio_realtime AFTER INSERT OR UPDATE ON public.entrega_rastreios FOR EACH ROW EXECUTE FUNCTION public.rastreio_avisar_atualizacao();
COMMENT ON TABLE public.entrega_rastreios IS 'Última posição da entrega ativa; sem histórico GPS. Link aleatório, revogado na conclusão/cancelamento e validade máxima de 24h.';