-- Perfil protegido: o usuário logado só altera nome e loja ativa do próprio perfil.
-- Caminhos do servidor (supabaseAdmin / service_role) continuam podendo gravar cpf,
-- email e must_change_password.

-- 1) Política de UPDATE: remove TODAS as existentes (UPDATE ou ALL) e recria só a própria.
DO $$
DECLARE pol record;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd IN ('UPDATE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Atualiza próprio profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- 2) Gatilho: defesa em profundidade contra troca de campos protegidos por usuário logado.
--    auth.role() é NULL em migrações/seed/superusuário e 'service_role' nas chamadas do servidor.
CREATE OR REPLACE FUNCTION public.tg_profiles_proteger_campos()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() IN ('authenticated', 'anon')
     AND (NEW.cpf IS DISTINCT FROM OLD.cpf
          OR NEW.email IS DISTINCT FROM OLD.email
          OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password) THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS profiles_proteger_campos ON public.profiles;
CREATE TRIGGER profiles_proteger_campos
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_profiles_proteger_campos();

-- 3) Grants por coluna: o navegador só atualiza nome e deposito_ativo_id.
REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (nome, deposito_ativo_id) ON public.profiles TO authenticated;
