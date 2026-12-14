-- Transactional fixtures: all temporary records and notifications are rolled back.
BEGIN;
DO $$
DECLARE usuario uuid; a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); outro uuid := gen_random_uuid(); ca uuid := gen_random_uuid(); cb uuid := gen_random_uuid(); cx uuid := gen_random_uuid(); alterado boolean;
BEGIN
 SELECT r.user_id INTO usuario FROM public.user_roles r JOIN public.profiles p ON p.id=r.user_id WHERE r.role='cliente' LIMIT 1;
 IF usuario IS NULL THEN RAISE EXCEPTION 'A customer account is required for this test'; END IF;
 INSERT INTO public.depositos(id,nome,slug) VALUES (a,'Fixture rollback A',a::text),(b,'Fixture rollback B',b::text),(outro,'Fixture rollback other',outro::text);
 INSERT INTO public.usuario_depositos(user_id,deposito_id) VALUES (usuario,a),(usuario,b);
 UPDATE public.profiles SET deposito_ativo_id=a WHERE id=usuario;
 INSERT INTO public.clientes(id,nome,telefone,deposito_id,portal_usuario_id,limite_fiado,pode_comprar_fiado) VALUES
 (ca,'Fixture original','21900000001',a,usuario,100,true),
 (cb,'Fixture original','21900000001',b,NULL,0,false),
 (cx,'Unrelated','21900000002',outro,NULL,0,false);
 -- Ensure phone-only resolution independently of the chosen existing profile.
 -- 0d: a identidade sai só da conta (celular de login tel…@), nunca do telefone do cadastro.
 UPDATE public.profiles SET cpf=NULL, email='tel21900000001@gestao.local' WHERE id=usuario;
 PERFORM set_config('request.jwt.claim.sub',usuario::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',usuario,'role','authenticated')::text,true);
 SELECT public.atualizar_meu_cadastro('{"nome":"Fixture updated","telefone":"21900000002","logradouro":"Rua atualizada"}'::jsonb) INTO alterado;
 IF NOT alterado OR (SELECT count(*) FROM public.clientes WHERE id IN (ca,cb) AND nome='Fixture updated' AND telefone='21900000002' AND logradouro='Rua atualizada' AND portal_usuario_id=usuario)<>2 THEN RAISE EXCEPTION 'Personal fields must synchronize across both depots'; END IF;
 IF (SELECT count(*) FROM public.notificacoes WHERE deposito_id IN (a,b) AND tipo='cliente_dados_atualizados')<>2 THEN RAISE EXCEPTION 'Each registered depot must receive exactly one notification'; END IF;
 IF EXISTS(SELECT 1 FROM public.notificacoes WHERE deposito_id=outro AND tipo='cliente_dados_atualizados') OR (SELECT nome FROM public.clientes WHERE id=cx)<>'Unrelated' THEN RAISE EXCEPTION 'New phone must not target an unrelated identity or depot'; END IF;
 IF NOT (SELECT pode_comprar_fiado AND limite_fiado=100 FROM public.clientes WHERE id=ca) OR (SELECT pode_comprar_fiado OR limite_fiado<>0 FROM public.clientes WHERE id=cb) THEN RAISE EXCEPTION 'Local credit permissions must remain unchanged'; END IF;
 SELECT public.atualizar_meu_cadastro('{"nome":"Fixture updated","telefone":"21900000002","logradouro":"Rua atualizada"}'::jsonb) INTO alterado;
 IF alterado OR (SELECT count(*) FROM public.notificacoes WHERE deposito_id IN (a,b) AND tipo='cliente_dados_atualizados')<>2 THEN RAISE EXCEPTION 'No-op must not produce duplicate notifications'; END IF;
 BEGIN
  PERFORM public.atualizar_meu_cadastro('{"nome":"Fixture updated","telefone":"21900000002","limite_fiado":999}'::jsonb);
  RAISE EXCEPTION 'Credit escalation was accepted';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM<>'Campo não permitido.' THEN RAISE; END IF;
 END;
END; $$;
ROLLBACK;