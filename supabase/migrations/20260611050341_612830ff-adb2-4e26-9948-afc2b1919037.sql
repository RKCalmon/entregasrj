UPDATE auth.users
SET encrypted_password = crypt('251231', gen_salt('bf')),
    updated_at = now()
WHERE id = (SELECT id FROM public.profiles WHERE cpf = '12553244738' LIMIT 1);

UPDATE public.profiles
SET must_change_password = false
WHERE cpf = '12553244738';