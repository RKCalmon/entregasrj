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
 -- Active employee identity already verified above; legacy couriers may lack usuario_depositos links.
 INSERT INTO public.auditoria(deposito_id,user_id,user_nome,acao,entidade,registro_id,descricao) SELECT dep,uid,p.nome,'update','entregador_traccar',uid,'Configuração do rastreador: '||_acao FROM public.profiles p WHERE p.id=uid;
 RETURN jsonb_build_object('identificador',segredo);
END; $$;
REVOKE ALL ON FUNCTION public.traccar_configurar(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.traccar_configurar(text) TO authenticated;