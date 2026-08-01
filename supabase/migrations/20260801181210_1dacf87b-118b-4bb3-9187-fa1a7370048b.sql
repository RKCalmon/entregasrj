INSERT INTO public.usuario_depositos (user_id, deposito_id)
SELECT p.id, c.deposito_id
FROM public.profiles p
JOIN public.clientes c ON regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g') = regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g')
WHERE regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') = '20071329749'
ON CONFLICT (user_id, deposito_id) DO NOTHING;

DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT conrelid::regclass AS child_table, conname
    FROM pg_constraint
    WHERE contype = 'f'
      AND confrelid = 'public.depositos'::regclass
      AND conrelid NOT IN ('public.profiles'::regclass, 'public.usuario_depositos'::regclass)
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', rec.child_table, rec.conname);
    EXECUTE format(
      'ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (deposito_id) REFERENCES public.depositos(id) ON DELETE CASCADE',
      rec.child_table,
      rec.conname
    );
  END LOOP;
END $$;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_deposito_id_fkey;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_deposito_id_fkey
  FOREIGN KEY (deposito_id) REFERENCES public.depositos(id) ON DELETE SET NULL;