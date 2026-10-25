ALTER TABLE public.clientes ADD COLUMN portal_usuario_id uuid;
COMMENT ON COLUMN public.clientes.portal_usuario_id IS 'Vínculo estável com a conta que editou o próprio cadastro no portal; preserva acesso após alterar o telefone.';
CREATE INDEX clientes_portal_usuario_idx ON public.clientes(portal_usuario_id, deposito_id);
DROP POLICY "Dep tenant all" ON public.clientes;
CREATE POLICY "Clientes leitura deposito" ON public.clientes FOR SELECT TO authenticated USING (public.pertence_deposito(auth.uid(), deposito_id));
CREATE POLICY "Equipe gerencia clientes" ON public.clientes FOR ALL TO authenticated USING (public.pertence_deposito(auth.uid(), deposito_id) AND NOT public.has_role(auth.uid(), 'cliente')) WITH CHECK (public.pertence_deposito(auth.uid(), deposito_id) AND NOT public.has_role(auth.uid(), 'cliente'));
DROP POLICY "Dep tenant all" ON public.notificacoes;
CREATE POLICY "Equipe avisos deposito" ON public.notificacoes FOR ALL TO authenticated USING (public.pertence_deposito(auth.uid(), deposito_id) AND NOT public.has_role(auth.uid(), 'cliente')) WITH CHECK (public.pertence_deposito(auth.uid(), deposito_id) AND NOT public.has_role(auth.uid(), 'cliente'));
CREATE OR REPLACE FUNCTION public.atualizar_meu_cadastro(_dados jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.clientes%ROWTYPE; p public.profiles%ROWTYPE; celular text; novo public.clientes%ROWTYPE; dep uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'cliente') THEN RAISE EXCEPTION 'Acesso não autorizado.'; END IF;
 dep := public.deposito_ativo(auth.uid());
 SELECT * INTO p FROM public.profiles WHERE id=auth.uid();
 celular := substring(p.email from '^tel([0-9]{10,11})@gestao\.local$');
 SELECT * INTO c FROM public.clientes WHERE deposito_id=dep AND (portal_usuario_id=auth.uid() OR (portal_usuario_id IS NULL AND ((p.cpf IS NOT NULL AND cpf=p.cpf) OR (p.cpf IS NULL AND celular IS NOT NULL AND (telefone=celular OR whatsapp=celular))))) ORDER BY (portal_usuario_id=auth.uid()) DESC NULLS LAST LIMIT 1 FOR UPDATE;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Cadastro não encontrado neste depósito.'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(_dados) k WHERE k NOT IN ('nome','telefone','whatsapp','email','cep','logradouro','numero','complemento','bairro','cidade','uf','ponto_referencia')) THEN RAISE EXCEPTION 'Campo não permitido.'; END IF;
 IF length(trim(coalesce(_dados->>'nome',''))) < 2 THEN RAISE EXCEPTION 'Informe o nome.'; END IF;
 IF coalesce(_dados->>'telefone','') !~ '^[0-9]{10,11}$' THEN RAISE EXCEPTION 'Informe um telefone com DDD.'; END IF;
 novo := jsonb_populate_record(c,_dados);
 IF (to_jsonb(novo)-'updated_at'-'portal_usuario_id') = (to_jsonb(c)-'updated_at'-'portal_usuario_id') THEN RETURN false; END IF;
 UPDATE public.clientes SET nome=novo.nome, telefone=novo.telefone, whatsapp=novo.whatsapp, email=novo.email, cep=novo.cep, logradouro=novo.logradouro, numero=novo.numero, complemento=novo.complemento, bairro=novo.bairro, cidade=novo.cidade, uf=novo.uf, ponto_referencia=novo.ponto_referencia, portal_usuario_id=auth.uid() WHERE id=c.id;
 INSERT INTO public.notificacoes(tipo,titulo,mensagem,deposito_id) VALUES ('cliente_dados_atualizados','Cliente alterou o cadastro',novo.nome || ' alterou seus dados cadastrais pelo app.',c.deposito_id);
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.atualizar_meu_cadastro(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.atualizar_meu_cadastro(jsonb) TO authenticated;
