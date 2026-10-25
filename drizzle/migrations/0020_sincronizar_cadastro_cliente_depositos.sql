CREATE OR REPLACE FUNCTION public.atualizar_meu_cadastro(_dados jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.clientes%ROWTYPE; p public.profiles%ROWTYPE; celular text; novo public.clientes%ROWTYPE; dep uuid; ids uuid[]; telefones text[]; campos text[] := ARRAY['nome','telefone','whatsapp','email','cep','logradouro','numero','complemento','bairro','cidade','uf','ponto_referencia']; houve_alteracao boolean; destino record;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'cliente') THEN RAISE EXCEPTION 'Acesso não autorizado.'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=auth.uid();
 dep := public.deposito_ativo(auth.uid());
 celular := substring(p.email from '^tel([0-9]{10,11})@gestao\.local$');
 SELECT * INTO c FROM public.clientes WHERE deposito_id=dep AND (portal_usuario_id=auth.uid() OR (portal_usuario_id IS NULL AND ((p.cpf IS NOT NULL AND cpf=p.cpf) OR (p.cpf IS NULL AND celular IS NOT NULL AND (telefone=celular OR whatsapp=celular))))) ORDER BY (portal_usuario_id=auth.uid()) DESC NULLS LAST LIMIT 1 FOR UPDATE;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Cadastro não encontrado neste depósito.'; END IF;
 IF _dados IS NULL OR jsonb_typeof(_dados)<>'object' THEN RAISE EXCEPTION 'Confira os dados informados.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(_dados) k WHERE NOT k=ANY(campos)) THEN RAISE EXCEPTION 'Campo não permitido.'; END IF;
 IF length(trim(coalesce(_dados->>'nome',''))) < 2 THEN RAISE EXCEPTION 'Informe o nome.'; END IF;
 IF coalesce(_dados->>'telefone','') !~ '^[0-9]{10,11}$' THEN RAISE EXCEPTION 'Informe um telefone com DDD.'; END IF;
 novo := jsonb_populate_record(c,_dados);
 -- Resolve a identidade pelos dados ANTERIORES, nunca pelo telefone recém-informado.
 telefones := array_remove(ARRAY[celular,c.telefone,c.whatsapp],NULL);
 SELECT array_agg(id ORDER BY id) INTO ids FROM public.clientes alvo WHERE
 alvo.id=c.id OR alvo.portal_usuario_id=auth.uid() OR
 (alvo.portal_usuario_id IS NULL AND
  ((coalesce(p.cpf,c.cpf) IS NOT NULL AND alvo.cpf=coalesce(p.cpf,c.cpf)) OR
   (coalesce(p.cpf,c.cpf) IS NULL AND alvo.cpf IS NULL AND (alvo.telefone=ANY(telefones) OR alvo.whatsapp=ANY(telefones)))));
 PERFORM id FROM public.clientes WHERE id=ANY(ids) ORDER BY id FOR UPDATE;
 SELECT EXISTS(SELECT 1 FROM public.clientes alvo WHERE alvo.id=ANY(ids) AND EXISTS(SELECT 1 FROM unnest(campos) campo WHERE to_jsonb(alvo)->campo IS DISTINCT FROM to_jsonb(novo)->campo)) INTO houve_alteracao;
 IF NOT houve_alteracao THEN RETURN false; END IF;
 -- Só os campos pessoais são sincronizados. Fiado, permissões e histórico ficam locais.
 UPDATE public.clientes SET nome=novo.nome,telefone=novo.telefone,whatsapp=novo.whatsapp,email=novo.email,cep=novo.cep,logradouro=novo.logradouro,numero=novo.numero,complemento=novo.complemento,bairro=novo.bairro,cidade=novo.cidade,uf=novo.uf,ponto_referencia=novo.ponto_referencia,portal_usuario_id=auth.uid() WHERE id=ANY(ids);
 FOR destino IN SELECT DISTINCT deposito_id FROM public.clientes WHERE id=ANY(ids) LOOP
  INSERT INTO public.notificacoes(tipo,titulo,mensagem,deposito_id) VALUES ('cliente_dados_atualizados','Cliente alterou o cadastro',novo.nome || ' alterou seus dados cadastrais pelo app. Os dados foram atualizados em todos os depósitos onde está cadastrado.',destino.deposito_id);
 END LOOP;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.atualizar_meu_cadastro(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.atualizar_meu_cadastro(jsonb) TO authenticated;
COMMENT ON FUNCTION public.atualizar_meu_cadastro(jsonb) IS 'Sincroniza exclusivamente dados pessoais da mesma identidade em todos os depósitos e notifica cada depósito na mesma transação; preserva autorizações e finanças locais.';