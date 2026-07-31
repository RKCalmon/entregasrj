ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deposito_ativo_id uuid REFERENCES public.depositos(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.deposito_ativo(_user_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT p.deposito_ativo_id
       FROM public.profiles p
      WHERE p.id = _user_id
        AND p.deposito_ativo_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.usuario_depositos ud
                     WHERE ud.user_id = _user_id AND ud.deposito_id = p.deposito_ativo_id)),
    (SELECT ud.deposito_id FROM public.usuario_depositos ud
      WHERE ud.user_id = _user_id LIMIT 1)
  )
$$;

GRANT EXECUTE ON FUNCTION public.deposito_ativo(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.deposito_atual_usuario()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.deposito_ativo(auth.uid())
$$;

CREATE OR REPLACE FUNCTION public.pertence_deposito(_user_id uuid, _deposito_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _deposito_id = public.deposito_ativo(_user_id)
$$;

-- Garante que o Master esteja vinculado a todos os depósitos existentes
INSERT INTO public.usuario_depositos (user_id, deposito_id)
SELECT p.id, d.id
FROM public.profiles p
CROSS JOIN public.depositos d
WHERE regexp_replace(COALESCE(p.cpf,''), '\D', '', 'g') = '12553244738'
ON CONFLICT DO NOTHING;