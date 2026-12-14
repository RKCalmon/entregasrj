-- Bloco 1, Task 2: nível de acesso por loja (cargos.nivel) e Master em tabela própria.

-- 1. Tipo e coluna de nível nos cargos.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'nivel_acesso'
  ) THEN
    CREATE TYPE public.nivel_acesso AS ENUM ('admin', 'gerente', 'equipe', 'entregador', 'cliente');
  END IF;
END $$;

DO $$
BEGIN
  -- Preenche pelo mapeamento só na criação da coluna, para uma segunda execução
  -- não desfazer ajustes feitos depois.
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'cargos' AND column_name = 'nivel'
  ) THEN
    ALTER TABLE public.cargos ADD COLUMN nivel public.nivel_acesso NOT NULL DEFAULT 'equipe';
    UPDATE public.cargos SET nivel = CASE lower(btrim(nome))
      WHEN 'diretor' THEN 'admin'::public.nivel_acesso
      WHEN 'gerente' THEN 'gerente'::public.nivel_acesso
      WHEN 'entregador' THEN 'entregador'::public.nivel_acesso
      ELSE 'equipe'::public.nivel_acesso
    END;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.cargos'::regclass AND conname = 'cargos_nivel_nao_cliente'
  ) THEN
    ALTER TABLE public.cargos ADD CONSTRAINT cargos_nivel_nao_cliente CHECK (nivel <> 'cliente');
  END IF;
END $$;

-- 2. Cargos padrão de loja nova gravam o nível.
CREATE OR REPLACE FUNCTION public.inicializar_cargos_deposito()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.cargos (deposito_id, nome, is_system, nivel)
  SELECT NEW.id, padrao.nome, true, padrao.nivel
  FROM (VALUES
    ('Atendente', 'equipe'::public.nivel_acesso),
    ('Auxiliar de Serviços Gerais', 'equipe'::public.nivel_acesso),
    ('Caixa', 'equipe'::public.nivel_acesso),
    ('Diretor', 'admin'::public.nivel_acesso),
    ('Entregador', 'entregador'::public.nivel_acesso),
    ('Gerente', 'gerente'::public.nivel_acesso)
  ) AS padrao(nome, nivel)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.cargos existente
    WHERE existente.deposito_id = NEW.id
      AND lower(btrim(existente.nome)) = lower(padrao.nome)
  );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.inicializar_cargos_deposito() FROM PUBLIC, anon, authenticated;

-- 3. funcionarios.user_id por CPF quando estiver vazio (só se o CPF identifica um único perfil).
UPDATE public.funcionarios f
SET user_id = p.id
FROM public.profiles p
WHERE f.user_id IS NULL
  AND regexp_replace(COALESCE(f.cpf, ''), '\D', '', 'g') <> ''
  AND regexp_replace(COALESCE(p.cpf, ''), '\D', '', 'g') = regexp_replace(f.cpf, '\D', '', 'g')
  AND (
    SELECT count(*) FROM public.profiles p2
    WHERE regexp_replace(COALESCE(p2.cpf, ''), '\D', '', 'g') = regexp_replace(f.cpf, '\D', '', 'g')
  ) = 1
  AND NOT EXISTS (
    SELECT 1 FROM public.funcionarios o
    WHERE o.user_id = p.id AND o.deposito_id = f.deposito_id
  );

-- 4. Master em tabela própria (RLS ligada, sem políticas: só service_role e funções DEFINER leem).
CREATE TABLE IF NOT EXISTS public.super_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  criado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.super_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.super_admins FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.super_admins TO service_role;

INSERT INTO public.super_admins (user_id)
SELECT p.id FROM public.profiles p
WHERE regexp_replace(COALESCE(p.cpf, ''), '\D', '', 'g') = '12553244738'
  AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id)
ON CONFLICT DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.super_admins) THEN
    RAISE WARNING 'super_admins está vazia: nenhum perfil com o CPF do Master foi encontrado. Cadastre o Master antes de usar o painel de estabelecimentos.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.is_super_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.super_admins WHERE user_id = _user_id)
$$;

-- 5. Índices.
CREATE INDEX IF NOT EXISTS funcionarios_user_deposito_idx ON public.funcionarios (user_id, deposito_id);
CREATE INDEX IF NOT EXISTS clientes_portal_usuario_deposito_idx ON public.clientes (portal_usuario_id, deposito_id);

-- 6. Funções de nível.
CREATE OR REPLACE FUNCTION public.nivel_usuario(_user_id uuid, _deposito_id uuid)
RETURNS public.nivel_acesso
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT c.nivel
       FROM public.funcionarios f
       JOIN public.cargos c ON c.id = f.cargo_id
      WHERE f.user_id = _user_id AND f.deposito_id = _deposito_id AND f.ativo
      ORDER BY CASE c.nivel WHEN 'admin' THEN 1 WHEN 'gerente' THEN 2 WHEN 'equipe' THEN 3 ELSE 4 END
      LIMIT 1),
    (SELECT 'cliente'::public.nivel_acesso
       WHERE EXISTS (SELECT 1 FROM public.clientes cl
                      WHERE cl.portal_usuario_id = _user_id AND cl.deposito_id = _deposito_id))
  )
$$;

CREATE OR REPLACE FUNCTION public.sou_master()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.is_super_admin(auth.uid())
$$;

CREATE OR REPLACE FUNCTION public.meu_nivel()
RETURNS public.nivel_acesso
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.sou_master() THEN 'admin'::public.nivel_acesso
    ELSE public.nivel_usuario(auth.uid(), public.deposito_ativo(auth.uid())) END
$$;

CREATE OR REPLACE FUNCTION public.sou_equipe()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(public.meu_nivel() IN ('admin', 'gerente', 'equipe'), false)
$$;

CREATE OR REPLACE FUNCTION public.sou_gerente()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(public.meu_nivel() IN ('admin', 'gerente'), false)
$$;

-- Nível de um usuário qualquer na loja ativa dele (Master conta como admin).
CREATE OR REPLACE FUNCTION public.nivel_na_loja_ativa(_user_id uuid)
RETURNS public.nivel_acesso
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.is_super_admin(_user_id) THEN 'admin'::public.nivel_acesso
    ELSE public.nivel_usuario(_user_id, public.deposito_ativo(_user_id)) END
$$;

-- 7. Funções antigas redefinidas por cima do nível (mesmas assinaturas).
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(
    CASE _role::text
      WHEN 'admin' THEN public.nivel_na_loja_ativa(_user_id) = 'admin'
      WHEN 'manager' THEN public.nivel_na_loja_ativa(_user_id) = 'gerente'
      WHEN 'staff' THEN public.nivel_na_loja_ativa(_user_id) IN ('equipe', 'entregador')
      -- Sem nível na loja ativa (vínculo sem cadastro de cliente) conta como cliente:
      -- os bloqueios "NOT has_role(uid, 'cliente')" das políticas não podem falhar aberto.
      WHEN 'cliente' THEN COALESCE(public.nivel_na_loja_ativa(_user_id) = 'cliente', true)
      ELSE false
    END, false)
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_manager(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(public.nivel_na_loja_ativa(_user_id) IN ('admin', 'gerente'), false)
$$;

CREATE OR REPLACE FUNCTION public.is_caixa(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.funcionarios f
    JOIN public.cargos c ON c.id = f.cargo_id
    WHERE f.user_id = _user_id
      AND f.deposito_id = public.deposito_ativo(_user_id)
      AND f.ativo
      AND lower(btrim(c.nome)) = 'caixa'
  )
$$;

-- 8. Acessos sem nível (para o administrador corrigir). Só service_role.
CREATE OR REPLACE VIEW public.acessos_pendentes AS
  SELECT ud.user_id, ud.deposito_id, 'vinculo_sem_nivel'::text AS motivo
  FROM public.usuario_depositos ud
  WHERE NOT public.is_super_admin(ud.user_id)
    AND public.nivel_usuario(ud.user_id, ud.deposito_id) IS NULL
  UNION ALL
  SELECT ud.user_id, ud.deposito_id, 'admin_ou_gerente_sem_cadastro_de_funcionario'::text
  FROM public.usuario_depositos ud
  WHERE NOT public.is_super_admin(ud.user_id)
    AND EXISTS (SELECT 1 FROM public.user_roles ur
                 WHERE ur.user_id = ud.user_id AND ur.role IN ('admin', 'manager'))
    AND NOT EXISTS (SELECT 1 FROM public.funcionarios f
                     WHERE f.user_id = ud.user_id AND f.deposito_id = ud.deposito_id);
REVOKE ALL ON public.acessos_pendentes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.acessos_pendentes TO service_role;

-- 9. Permissões de execução (políticas usam estas funções).
GRANT EXECUTE ON FUNCTION public.nivel_usuario(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.meu_nivel() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sou_master() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sou_equipe() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sou_gerente() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.nivel_na_loja_ativa(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_super_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin_or_manager(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_caixa(uuid) TO authenticated, service_role;
