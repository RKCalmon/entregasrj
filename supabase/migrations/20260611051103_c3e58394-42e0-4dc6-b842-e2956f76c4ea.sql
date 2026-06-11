
UPDATE public.profiles
SET nome = 'Roberto', must_change_password = true, updated_at = now()
WHERE cpf = '83840419700';

UPDATE auth.users
SET encrypted_password = crypt('123456', gen_salt('bf')),
    updated_at = now(),
    raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('nome','Roberto')
WHERE email = '83840419700@gestao.local';
