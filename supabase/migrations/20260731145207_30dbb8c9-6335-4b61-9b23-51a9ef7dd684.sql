CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count INT;
  v_cargo_id UUID;
  v_cpf TEXT;
  v_is_master BOOLEAN;
  v_role public.app_role;
  v_must_change BOOLEAN;
  v_dep_id UUID;
BEGIN
  v_cpf := regexp_replace(COALESCE(NEW.raw_user_meta_data->>'cpf',''), '\D', '', 'g');
  v_is_master := v_cpf = '12553244738';

  SELECT COUNT(*) INTO v_count FROM public.profiles;

  IF NEW.raw_user_meta_data ? 'role' THEN
    v_role := (NEW.raw_user_meta_data->>'role')::public.app_role;
  ELSIF v_count = 0 OR v_is_master THEN
    v_role := 'admin';
  ELSE
    v_role := 'staff';
  END IF;

  v_must_change := COALESCE((NEW.raw_user_meta_data->>'must_change_password')::BOOLEAN, true);
  IF v_count = 0 OR v_is_master THEN v_must_change := false; END IF;

  IF NEW.raw_user_meta_data ? 'deposito_id' THEN
    v_dep_id := (NEW.raw_user_meta_data->>'deposito_id')::uuid;
  ELSE
    SELECT id INTO v_dep_id FROM public.depositos WHERE slug = 'deposito-10';
  END IF;

  IF v_role = 'admin' THEN
    SELECT id INTO v_cargo_id FROM public.cargos WHERE nome = 'Diretor' AND deposito_id = v_dep_id LIMIT 1;
  END IF;

  INSERT INTO public.profiles (id, nome, email, cpf, cargo_id, must_change_password, deposito_id, deposito_ativo_id)
    VALUES (NEW.id,
            COALESCE(NEW.raw_user_meta_data->>'nome', split_part(NEW.email,'@',1)),
            NEW.email,
            NULLIF(v_cpf,''),
            v_cargo_id,
            v_must_change,
            v_dep_id,
            v_dep_id);

  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_role);
  INSERT INTO public.usuario_depositos (user_id, deposito_id) VALUES (NEW.id, v_dep_id) ON CONFLICT DO NOTHING;

  RETURN NEW;
END; $function$;