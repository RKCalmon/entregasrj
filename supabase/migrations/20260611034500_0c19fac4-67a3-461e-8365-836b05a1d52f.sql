
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cpf TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS profiles_cpf_uniq ON public.profiles(cpf) WHERE cpf IS NOT NULL;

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
BEGIN
  v_cpf := regexp_replace(COALESCE(NEW.raw_user_meta_data->>'cpf',''), '\D', '', 'g');
  v_is_master := v_cpf = '12553244738';

  SELECT COUNT(*) INTO v_count FROM public.profiles;

  IF v_count = 0 OR v_is_master THEN
    SELECT id INTO v_cargo_id FROM public.cargos WHERE nome = 'Diretor' LIMIT 1;
    INSERT INTO public.profiles (id, nome, email, cpf, cargo_id)
      VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'nome', split_part(NEW.email,'@',1)), NEW.email, NULLIF(v_cpf,''), v_cargo_id);
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'admin');
  ELSE
    INSERT INTO public.profiles (id, nome, email, cpf)
      VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'nome', split_part(NEW.email,'@',1)), NEW.email, NULLIF(v_cpf,''));
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'staff');
  END IF;
  RETURN NEW;
END; $function$;
