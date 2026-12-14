-- Bloco 3, Task 2: estrutura do pedido. Grupos de opções por loja (Monte sua massa, pizza
-- meio a meio, combos), preço de opção que muda conforme outra escolha, grupos ligados ao
-- produto (com condição) e embalagens (caixa, engradado). Colunas novas no item da venda
-- (retrato das escolhas, embalagem, unidades de estoque, quanto já foi para a cozinha), na
-- configuração (regra de sabores, comanda) e na categoria (vai para a cozinha).
-- O gerente edita as cinco tabelas direto, pela RLS; a equipe da loja ativa só lê; cliente e
-- visitante leem pelo servidor e por cardapio_publico (tasks seguintes). Idempotente.

-- 1) Grupos de opções.
CREATE TABLE IF NOT EXISTS public.opcao_grupos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deposito_id uuid NOT NULL DEFAULT public.deposito_atual_usuario() REFERENCES public.depositos(id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (btrim(nome) <> ''),
  instrucao text,
  tipo text NOT NULL DEFAULT 'comum' CHECK (tipo IN ('comum', 'sabores')),
  minimo int NOT NULL DEFAULT 0 CHECK (minimo >= 0),
  maximo int NOT NULL DEFAULT 1,
  permite_repetir boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT opcao_grupos_limites_check CHECK (maximo >= 1 AND maximo >= minimo),
  CONSTRAINT opcao_grupos_sabores_check CHECK (tipo <> 'sabores' OR NOT permite_repetir)
);
CREATE INDEX IF NOT EXISTS opcao_grupos_deposito_idx ON public.opcao_grupos (deposito_id);
DROP TRIGGER IF EXISTS opcao_grupos_set_updated ON public.opcao_grupos;
CREATE TRIGGER opcao_grupos_set_updated BEFORE UPDATE ON public.opcao_grupos
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 2) Opções do grupo. produto_id: a venda baixa 1 unidade desse produto por opção escolhida.
CREATE TABLE IF NOT EXISTS public.opcoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deposito_id uuid NOT NULL DEFAULT public.deposito_atual_usuario() REFERENCES public.depositos(id) ON DELETE CASCADE,
  grupo_id uuid NOT NULL REFERENCES public.opcao_grupos(id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (btrim(nome) <> ''),
  ordem int NOT NULL DEFAULT 0,
  ativo boolean NOT NULL DEFAULT true,
  acrescimo numeric(12,2) NOT NULL DEFAULT 0 CHECK (acrescimo >= 0),
  -- Sem ON DELETE: apagar o produto ligado dá 23503 e a remoção do produto o inativa (AGENTS.md).
  produto_id uuid REFERENCES public.produtos(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT opcoes_grupo_nome_key UNIQUE (grupo_id, nome)
);
CREATE INDEX IF NOT EXISTS opcoes_deposito_idx ON public.opcoes (deposito_id);
CREATE INDEX IF NOT EXISTS opcoes_produto_idx ON public.opcoes (produto_id) WHERE produto_id IS NOT NULL;

-- 3) Acréscimo da opção conforme outra escolha (borda mais cara na pizza grande).
CREATE TABLE IF NOT EXISTS public.opcao_precos (
  opcao_id uuid NOT NULL REFERENCES public.opcoes(id) ON DELETE CASCADE,
  quando_opcao_id uuid NOT NULL REFERENCES public.opcoes(id) ON DELETE CASCADE,
  acrescimo numeric(12,2) NOT NULL CHECK (acrescimo >= 0),
  deposito_id uuid NOT NULL DEFAULT public.deposito_atual_usuario() REFERENCES public.depositos(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (opcao_id, quando_opcao_id)
);
CREATE INDEX IF NOT EXISTS opcao_precos_quando_idx ON public.opcao_precos (quando_opcao_id);
CREATE INDEX IF NOT EXISTS opcao_precos_deposito_idx ON public.opcao_precos (deposito_id);

-- 4) Grupos de cada produto. depende_opcao_id: o grupo só vale se essa opção foi escolhida.
CREATE TABLE IF NOT EXISTS public.produto_opcao_grupos (
  produto_id uuid NOT NULL REFERENCES public.produtos(id) ON DELETE CASCADE,
  grupo_id uuid NOT NULL REFERENCES public.opcao_grupos(id) ON DELETE CASCADE,
  ordem int NOT NULL DEFAULT 0,
  depende_opcao_id uuid REFERENCES public.opcoes(id) ON DELETE CASCADE,
  deposito_id uuid NOT NULL DEFAULT public.deposito_atual_usuario() REFERENCES public.depositos(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (produto_id, grupo_id)
);
CREATE INDEX IF NOT EXISTS produto_opcao_grupos_grupo_idx ON public.produto_opcao_grupos (grupo_id);
CREATE INDEX IF NOT EXISTS produto_opcao_grupos_depende_idx ON public.produto_opcao_grupos (depende_opcao_id)
  WHERE depende_opcao_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS produto_opcao_grupos_deposito_idx ON public.produto_opcao_grupos (deposito_id);

-- 5) Embalagens: caixa, engradado, fardo. Preço próprio; tira `unidades` do estoque.
CREATE TABLE IF NOT EXISTS public.produto_embalagens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deposito_id uuid NOT NULL DEFAULT public.deposito_atual_usuario() REFERENCES public.depositos(id) ON DELETE CASCADE,
  produto_id uuid NOT NULL REFERENCES public.produtos(id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (btrim(nome) <> ''),
  unidades int NOT NULL CHECK (unidades >= 2),
  preco numeric(12,2) NOT NULL CHECK (preco > 0),
  preco_loja numeric(12,2) CHECK (preco_loja IS NULL OR preco_loja > 0),
  ativo boolean NOT NULL DEFAULT true,
  ordem int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT produto_embalagens_produto_nome_key UNIQUE (produto_id, nome)
);
CREATE INDEX IF NOT EXISTS produto_embalagens_deposito_idx ON public.produto_embalagens (deposito_id);

-- 6) Colunas novas.
ALTER TABLE public.venda_itens ADD COLUMN IF NOT EXISTS escolhas jsonb;
ALTER TABLE public.venda_itens ADD COLUMN IF NOT EXISTS embalagem_id uuid
  REFERENCES public.produto_embalagens(id) ON DELETE SET NULL;
ALTER TABLE public.venda_itens ADD COLUMN IF NOT EXISTS unidades_estoque numeric(12,3) NOT NULL DEFAULT 1;
ALTER TABLE public.venda_itens ADD COLUMN IF NOT EXISTS cozinha_qtd numeric NOT NULL DEFAULT 0;
ALTER TABLE public.venda_itens DROP CONSTRAINT IF EXISTS venda_itens_unidades_estoque_check;
ALTER TABLE public.venda_itens ADD CONSTRAINT venda_itens_unidades_estoque_check CHECK (unidades_estoque > 0);
ALTER TABLE public.venda_itens DROP CONSTRAINT IF EXISTS venda_itens_cozinha_qtd_check;
ALTER TABLE public.venda_itens ADD CONSTRAINT venda_itens_cozinha_qtd_check CHECK (cozinha_qtd >= 0);
CREATE INDEX IF NOT EXISTS venda_itens_embalagem_idx ON public.venda_itens (embalagem_id) WHERE embalagem_id IS NOT NULL;
-- A embalagem do item é da mesma loja (o resto do gatilho é o da 0005).
DROP TRIGGER IF EXISTS trg_dep_venda_itens ON public.venda_itens;
CREATE TRIGGER trg_dep_venda_itens BEFORE INSERT OR UPDATE ON public.venda_itens
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('venda_id', 'vendas', 'produto_id', 'produtos',
                                                         'embalagem_id', 'produto_embalagens');

ALTER TABLE public.empresa_config ADD COLUMN IF NOT EXISTS regra_sabores text NOT NULL DEFAULT 'maior';
ALTER TABLE public.empresa_config DROP CONSTRAINT IF EXISTS empresa_config_regra_sabores_check;
ALTER TABLE public.empresa_config ADD CONSTRAINT empresa_config_regra_sabores_check
  CHECK (regra_sabores IN ('maior', 'media'));
ALTER TABLE public.empresa_config ADD COLUMN IF NOT EXISTS comanda_cozinha boolean NOT NULL DEFAULT false;
-- empresa_config tem SELECT por coluna (0040, 0044): a equipe lê as duas novas pela RLS da loja ativa.
GRANT SELECT (regra_sabores, comanda_cozinha) ON public.empresa_config TO authenticated;

ALTER TABLE public.categorias ADD COLUMN IF NOT EXISTS imprime_cozinha boolean NOT NULL DEFAULT false;

-- 7) Regras que um CHECK não alcança.
--    opcao_precos: as quando_opcao_id de uma opção são de um grupo só, e não do grupo dela.
CREATE OR REPLACE FUNCTION public.tg_opcao_precos_conferir()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_grupo uuid;
  v_grupo_quando uuid;
BEGIN
  -- Duas gravações ao mesmo tempo nos preços da mesma opção não passam juntas pela conferência.
  PERFORM pg_advisory_xact_lock(hashtextextended('opcao_precos:' || NEW.opcao_id::text, 0));
  SELECT grupo_id INTO v_grupo FROM public.opcoes WHERE id = NEW.opcao_id;
  SELECT grupo_id INTO v_grupo_quando FROM public.opcoes WHERE id = NEW.quando_opcao_id;
  IF v_grupo_quando IS NOT DISTINCT FROM v_grupo
     OR EXISTS (SELECT 1 FROM public.opcao_precos pp JOIN public.opcoes q ON q.id = pp.quando_opcao_id
                 WHERE pp.opcao_id = NEW.opcao_id
                   AND pp.quando_opcao_id <> NEW.quando_opcao_id
                   AND q.grupo_id IS DISTINCT FROM v_grupo_quando) THEN
    RAISE EXCEPTION 'O preço só pode depender de um grupo, diferente do da opção.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_opcao_precos_conferir() FROM PUBLIC, anon, authenticated;

--    produto_opcao_grupos: a condição é uma opção de outro grupo ligado ao mesmo produto, e o
--    produto tem no máximo um grupo de sabores.
CREATE OR REPLACE FUNCTION public.tg_produto_opcao_grupos_conferir()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_grupo_cond uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('produto_opcao_grupos:' || NEW.produto_id::text, 0));
  IF NEW.depende_opcao_id IS NOT NULL THEN
    SELECT grupo_id INTO v_grupo_cond FROM public.opcoes WHERE id = NEW.depende_opcao_id;
    IF v_grupo_cond IS NULL OR v_grupo_cond = NEW.grupo_id
       OR NOT EXISTS (SELECT 1 FROM public.produto_opcao_grupos pg
                       WHERE pg.produto_id = NEW.produto_id AND pg.grupo_id = v_grupo_cond) THEN
      RAISE EXCEPTION 'A condição precisa ser uma opção de outro grupo deste produto.';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.opcao_grupos g WHERE g.id = NEW.grupo_id AND g.tipo = 'sabores')
     AND EXISTS (SELECT 1 FROM public.produto_opcao_grupos pg JOIN public.opcao_grupos g ON g.id = pg.grupo_id
                  WHERE pg.produto_id = NEW.produto_id AND pg.grupo_id <> NEW.grupo_id AND g.tipo = 'sabores'
                    -- Num UPDATE, a própria linha (chave antiga) não conta como "outro" grupo.
                    AND NOT (TG_OP = 'UPDATE' AND pg.produto_id = OLD.produto_id AND pg.grupo_id = OLD.grupo_id)) THEN
    RAISE EXCEPTION 'O produto já tem um grupo de sabores.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_produto_opcao_grupos_conferir() FROM PUBLIC, anon, authenticated;

--    produto_opcao_grupos (DELETE): não desliga do produto um grupo de que outra ligação do MESMO
--    produto depende ("só aparece se…" com uma opção dele). As cascatas de apagar o produto, o grupo
--    ou a loja passam: nelas a linha-pai já não existe.
CREATE OR REPLACE FUNCTION public.tg_produto_opcao_grupos_desligar()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_dependente text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.produtos WHERE id = OLD.produto_id)
     OR NOT EXISTS (SELECT 1 FROM public.opcao_grupos WHERE id = OLD.grupo_id)
     OR NOT EXISTS (SELECT 1 FROM public.depositos WHERE id = OLD.deposito_id) THEN
    RETURN OLD;
  END IF;
  SELECT g.nome INTO v_dependente
    FROM public.produto_opcao_grupos pg
    JOIN public.opcoes o ON o.id = pg.depende_opcao_id
    JOIN public.opcao_grupos g ON g.id = pg.grupo_id
   WHERE pg.produto_id = OLD.produto_id
     AND pg.grupo_id <> OLD.grupo_id
     AND o.grupo_id = OLD.grupo_id
   ORDER BY pg.ordem, g.nome
   LIMIT 1;
  IF v_dependente IS NOT NULL THEN
    RAISE EXCEPTION 'Antes, mude o ''só aparece se…'' de %.', v_dependente;
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_produto_opcao_grupos_desligar() FROM PUBLIC, anon, authenticated;

--    opcao_grupos: um grupo que vira "sabores" não pode dar dois grupos de sabores a um produto.
CREATE OR REPLACE FUNCTION public.tg_opcao_grupos_conferir()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.tipo = 'sabores' AND OLD.tipo IS DISTINCT FROM 'sabores'
     AND EXISTS (SELECT 1 FROM public.produto_opcao_grupos a
                   JOIN public.produto_opcao_grupos b ON b.produto_id = a.produto_id AND b.grupo_id <> a.grupo_id
                   JOIN public.opcao_grupos g ON g.id = b.grupo_id
                  WHERE a.grupo_id = NEW.id AND g.tipo = 'sabores') THEN
    RAISE EXCEPTION 'O produto já tem um grupo de sabores.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_opcao_grupos_conferir() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tg_opcao_precos_conferir ON public.opcao_precos;
CREATE TRIGGER tg_opcao_precos_conferir BEFORE INSERT OR UPDATE ON public.opcao_precos
  FOR EACH ROW EXECUTE FUNCTION public.tg_opcao_precos_conferir();
DROP TRIGGER IF EXISTS tg_produto_opcao_grupos_conferir ON public.produto_opcao_grupos;
CREATE TRIGGER tg_produto_opcao_grupos_conferir BEFORE INSERT OR UPDATE ON public.produto_opcao_grupos
  FOR EACH ROW EXECUTE FUNCTION public.tg_produto_opcao_grupos_conferir();
DROP TRIGGER IF EXISTS tg_produto_opcao_grupos_desligar ON public.produto_opcao_grupos;
CREATE TRIGGER tg_produto_opcao_grupos_desligar BEFORE DELETE ON public.produto_opcao_grupos
  FOR EACH ROW EXECUTE FUNCTION public.tg_produto_opcao_grupos_desligar();
DROP TRIGGER IF EXISTS tg_opcao_grupos_conferir ON public.opcao_grupos;
CREATE TRIGGER tg_opcao_grupos_conferir BEFORE UPDATE OF tipo ON public.opcao_grupos
  FOR EACH ROW EXECUTE FUNCTION public.tg_opcao_grupos_conferir();

-- 8) Mesma loja nas chaves para outra tabela da loja.
DROP TRIGGER IF EXISTS trg_dep_opcoes ON public.opcoes;
CREATE TRIGGER trg_dep_opcoes BEFORE INSERT OR UPDATE ON public.opcoes
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('grupo_id', 'opcao_grupos', 'produto_id', 'produtos');
DROP TRIGGER IF EXISTS trg_dep_opcao_precos ON public.opcao_precos;
CREATE TRIGGER trg_dep_opcao_precos BEFORE INSERT OR UPDATE ON public.opcao_precos
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('opcao_id', 'opcoes', 'quando_opcao_id', 'opcoes');
DROP TRIGGER IF EXISTS trg_dep_produto_opcao_grupos ON public.produto_opcao_grupos;
CREATE TRIGGER trg_dep_produto_opcao_grupos BEFORE INSERT OR UPDATE ON public.produto_opcao_grupos
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('produto_id', 'produtos', 'grupo_id', 'opcao_grupos',
                                                         'depende_opcao_id', 'opcoes');
DROP TRIGGER IF EXISTS trg_dep_produto_embalagens ON public.produto_embalagens;
CREATE TRIGGER trg_dep_produto_embalagens BEFORE INSERT OR UPDATE ON public.produto_embalagens
  FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('produto_id', 'produtos');

-- 9) Auditoria, aviso de catálogo, RLS por nível, grants e tempo real nas cinco tabelas.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['opcao_grupos', 'opcoes', 'opcao_precos', 'produto_opcao_grupos', 'produto_embalagens'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_auditoria_%s ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_auditoria_%s AFTER INSERT OR UPDATE OR DELETE ON public.%I '
                   'FOR EACH ROW EXECUTE FUNCTION public.tg_auditoria()', t, t);
    EXECUTE format('DROP TRIGGER IF EXISTS tg_catalogo_aviso ON public.%I', t);
    EXECUTE format('CREATE TRIGGER tg_catalogo_aviso AFTER INSERT OR UPDATE OR DELETE ON public.%I '
                   'FOR EACH ROW EXECUTE FUNCTION public.tg_catalogo_aviso()', t);

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Equipe lê a loja ativa" ON public.%I FOR SELECT TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe()))',
      t);
    EXECUTE format('DROP POLICY IF EXISTS "Gerente edita a loja ativa" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Gerente edita a loja ativa" ON public.%I FOR ALL TO authenticated '
      'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_gerente())) '
      'WITH CHECK (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_gerente()))',
      t);

    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);

    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
