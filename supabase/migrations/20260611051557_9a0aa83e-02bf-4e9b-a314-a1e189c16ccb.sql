
CREATE OR REPLACE FUNCTION public.is_caixa(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.cargos c ON c.id = p.cargo_id
    WHERE p.id = _user_id AND lower(c.nome) = 'caixa'
  ) OR EXISTS (
    SELECT 1 FROM public.funcionarios f
    JOIN public.cargos c ON c.id = f.cargo_id
    WHERE (f.user_id = _user_id OR f.cpf = (SELECT cpf FROM public.profiles WHERE id = _user_id))
      AND lower(c.nome) = 'caixa'
  )
$$;

-- Funcionarios: admin/manager OU caixa (mas sem permitir cargo Diretor/Gerente)
DROP POLICY IF EXISTS "Admin/manager gerenciam funcionarios" ON public.funcionarios;
CREATE POLICY "Admin/manager/caixa gerenciam funcionarios"
ON public.funcionarios
FOR ALL
TO authenticated
USING (
  public.is_admin_or_manager(auth.uid())
  OR (
    public.is_caixa(auth.uid())
    AND (cargo_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.cargos c
      WHERE c.id = funcionarios.cargo_id AND lower(c.nome) IN ('diretor','gerente')
    ))
  )
)
WITH CHECK (
  public.is_admin_or_manager(auth.uid())
  OR (
    public.is_caixa(auth.uid())
    AND (cargo_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.cargos c
      WHERE c.id = funcionarios.cargo_id AND lower(c.nome) IN ('diretor','gerente')
    ))
  )
);

-- Categorias: admin/manager ou caixa
DROP POLICY IF EXISTS "Admin/manager gerenciam categorias" ON public.categorias;
CREATE POLICY "Admin/manager/caixa gerenciam categorias"
ON public.categorias
FOR ALL
TO authenticated
USING (public.is_admin_or_manager(auth.uid()) OR public.is_caixa(auth.uid()))
WITH CHECK (public.is_admin_or_manager(auth.uid()) OR public.is_caixa(auth.uid()));
