CREATE TABLE public.entregador_traccar (
 user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 guide_seen boolean NOT NULL DEFAULT false,
 token_hash text UNIQUE CHECK(token_hash IS NULL OR token_hash ~ '^[a-f0-9]{64}$'),
 notification_token text,
 last_contact_at timestamptz,
 command_status text NOT NULL DEFAULT 'nao_configurado',
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT(user_id,enabled,guide_seen,last_contact_at,command_status,updated_at) ON public.entregador_traccar TO authenticated;
GRANT ALL ON public.entregador_traccar TO service_role;
ALTER TABLE public.entregador_traccar ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Entregador le seu estado Traccar" ON public.entregador_traccar FOR SELECT TO authenticated USING(user_id=auth.uid());
CREATE OR REPLACE FUNCTION public.traccar_configurar(_acao text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid:=auth.uid(); segredo text; dep uuid;
BEGIN
 SELECT f.deposito_id INTO dep FROM public.funcionarios f JOIN public.cargos c ON c.id=f.cargo_id WHERE f.user_id=uid AND f.ativo AND lower(c.nome)='entregador' AND NOT public.has_role(uid,'cliente') LIMIT 1;
 IF uid IS NULL OR dep IS NULL THEN RAISE EXCEPTION 'Acesso exclusivo do entregador.'; END IF;
 INSERT INTO public.entregador_traccar(user_id) VALUES(uid) ON CONFLICT DO NOTHING;
 IF _acao='gerar' THEN
 segredo:=encode(extensions.gen_random_bytes(32),'hex');
 UPDATE public.entregador_traccar SET token_hash=encode(extensions.digest(segredo,'sha256'),'hex'),notification_token=NULL,enabled=true,guide_seen=true,last_contact_at=NULL,command_status='aguardando_celular',updated_at=now() WHERE user_id=uid;
 ELSIF _acao='desativar' THEN
 UPDATE public.entregador_traccar SET enabled=false,token_hash=NULL,notification_token=NULL,command_status='desativado',updated_at=now() WHERE user_id=uid;
 ELSIF _acao='guia' THEN
 UPDATE public.entregador_traccar SET guide_seen=true,updated_at=now() WHERE user_id=uid;
 ELSE RAISE EXCEPTION 'Opção inválida.'; END IF;
 PERFORM public.registrar_auditoria(dep,uid,'update','entregador_traccar','Configuração do rastreador: '||_acao,uid,NULL,NULL);
 RETURN jsonb_build_object('identificador',segredo);
END; $$;
REVOKE ALL ON FUNCTION public.traccar_configurar(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.traccar_configurar(text) TO authenticated;
CREATE OR REPLACE FUNCTION public.traccar_receber(_hash text,_lat double precision DEFAULT NULL,_lng double precision DEFAULT NULL,_precisao double precision DEFAULT NULL,_coleta timestamptz DEFAULT NULL,_notification text DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE uid uuid;
BEGIN
 SELECT user_id INTO uid FROM public.entregador_traccar WHERE token_hash=_hash AND enabled FOR UPDATE;
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM public.funcionarios f JOIN public.cargos c ON c.id=f.cargo_id WHERE f.user_id=uid AND f.ativo AND lower(c.nome)='entregador') OR public.has_role(uid,'cliente') THEN RETURN false; END IF;
 IF _notification IS NOT NULL THEN
 IF length(_notification) NOT BETWEEN 10 AND 4096 THEN RETURN false; END IF;
 UPDATE public.entregador_traccar SET notification_token=_notification,updated_at=now() WHERE user_id=uid;
 RETURN true;
 END IF;
 IF _lat IS NULL OR _lng IS NULL OR _coleta IS NULL OR NOT (_lat BETWEEN -90 AND 90) OR NOT (_lng BETWEEN -180 AND 180) OR _precisao IS NULL OR NOT (_precisao BETWEEN 0 AND 100000) OR _coleta>now()+interval '30 seconds' OR _coleta<now()-interval '2 minutes' THEN RETURN false; END IF;
 -- Serialize with delivery completion/reassignment before writing GPS.
 PERFORM e.id FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id JOIN public.cargos c ON c.id=f.cargo_id WHERE f.user_id=uid AND f.ativo AND lower(c.nome)='entregador' AND f.deposito_id=e.deposito_id AND e.status='em_rota' FOR UPDATE OF e;
 UPDATE public.entrega_rastreios r SET latitude=_lat,longitude=_lng,precisao=_precisao,atualizado_em=LEAST(_coleta,now()) FROM public.entregas e JOIN public.funcionarios f ON f.id=e.entregador_id JOIN public.cargos c ON c.id=f.cargo_id WHERE r.entrega_id=e.id AND r.deposito_id=e.deposito_id AND f.deposito_id=e.deposito_id AND f.user_id=uid AND f.ativo AND lower(c.nome)='entregador' AND e.status='em_rota' AND e.saiu_em IS NOT NULL AND _coleta>=e.saiu_em AND r.ativo AND r.expira_em>now() AND (r.atualizado_em IS NULL OR _coleta>r.atualizado_em);
 IF FOUND THEN UPDATE public.entregador_traccar SET last_contact_at=now() WHERE user_id=uid; END IF;
 -- Acknowledge inactive/old points without storing them or exposing delivery data.
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.traccar_receber(text,double precision,double precision,double precision,timestamptz,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.traccar_receber(text,double precision,double precision,double precision,timestamptz,text) TO service_role;
COMMENT ON TABLE public.entregador_traccar IS 'Private device credentials: hashed identifier only, no GPS history or Realtime publication. Configuration audited explicitly without secrets.';