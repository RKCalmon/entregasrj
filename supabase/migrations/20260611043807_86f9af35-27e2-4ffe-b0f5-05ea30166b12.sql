
-- Add 'cliente' role
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'cliente';

-- must_change_password flag on profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;

-- Existing users keep false (already set password); new accounts created via trigger get true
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
BEGIN
  v_cpf := regexp_replace(COALESCE(NEW.raw_user_meta_data->>'cpf',''), '\D', '', 'g');
  v_is_master := v_cpf = '12553244738';

  SELECT COUNT(*) INTO v_count FROM public.profiles;

  -- Determine role: explicit from metadata, else default
  IF NEW.raw_user_meta_data ? 'role' THEN
    v_role := (NEW.raw_user_meta_data->>'role')::public.app_role;
  ELSIF v_count = 0 OR v_is_master THEN
    v_role := 'admin';
  ELSE
    v_role := 'staff';
  END IF;

  -- Must change password unless this is the master/first signup self-registering
  v_must_change := COALESCE((NEW.raw_user_meta_data->>'must_change_password')::BOOLEAN, true);
  IF v_count = 0 OR v_is_master THEN
    v_must_change := false;
  END IF;

  IF v_role = 'admin' THEN
    SELECT id INTO v_cargo_id FROM public.cargos WHERE nome = 'Diretor' LIMIT 1;
  END IF;

  INSERT INTO public.profiles (id, nome, email, cpf, cargo_id, must_change_password)
    VALUES (NEW.id,
            COALESCE(NEW.raw_user_meta_data->>'nome', split_part(NEW.email,'@',1)),
            NEW.email,
            NULLIF(v_cpf,''),
            v_cargo_id,
            v_must_change);

  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_role);

  RETURN NEW;
END; $function$;
