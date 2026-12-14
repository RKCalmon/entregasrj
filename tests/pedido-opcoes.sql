-- Bloco 3 (estrutura do pedido): base de testes. Rodar com:
--   bash scripts/db-local/test.sh tests/pedido-opcoes.sql
-- As seções entram nas tasks seguintes, ANTES do bloco FIM.
-- que só passa na Task 11.

-- Privilégios padrão: SÓ nesta transação de teste (o test.sh a desfaz no fim), PUBLIC volta a
-- executar as funções novas do postgres: os helpers pg_temp.* são chamados com a persona ativa.
alter default privileges for role postgres grant execute on functions to public;

-- ===================== HELPERS =====================

-- Pessoas fixas do seed.
create function pg_temp.pessoa(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || case p
    when 'master' then 'b0' when 'admin1' then 'b1' when 'gerente1' then 'b2'
    when 'caixa1' then 'b3' when 'entregador1' then 'b4' when 'caixa2' then 'b5'
    when 'clienteA' then 'c1' when 'clienteB' then 'c2' when 'clienteAmbas' then 'c3'
    when 'misto' then 'c4' when 'exfunc' then 'c5' end)::uuid
$$;

-- Assume a persona: 'postgres' (volta ao dono), 'anon' ou uma pessoa do seed.
-- Com loja ('L1' ou 'L2'), antes grava a loja ativa do perfil como postgres.
create function pg_temp.como(p text, loja text default null) returns void
language plpgsql as $$
declare v_loja uuid;
begin
  execute 'reset role';
  if loja is not null then
    v_loja := ('00000000-0000-0000-0000-0000000000a' || right(loja, 1))::uuid;
    update public.profiles set deposito_ativo_id = v_loja where id = pg_temp.pessoa(p);
    if not found then
      raise exception 'como(%, %): perfil não encontrado para trocar a loja ativa', p, loja;
    end if;
  end if;
  if p = 'postgres' then
    perform set_config('request.jwt.claims', '', true);
  elsif p = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', pg_temp.pessoa(p), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
end $$;

-- Falhas registradas pelas asserções; o bloco FIM no final do arquivo as lista.
create temp table _falhas (rotulo text);

-- Registra a falha (sem interromper o arquivo) quando a condição não vale.
-- SECURITY DEFINER: roda como o dono da tabela temporária mesmo com a persona ativa.
create function pg_temp.esperar(ok boolean, rotulo text) returns void
language plpgsql security definer as $$
begin
  if ok is not true then
    insert into _falhas values (rotulo);
    raise warning 'FALHOU: %', rotulo;
  else
    raise notice 'ok: %', rotulo;
  end if;
end $$;

-- Linhas visíveis na tabela como o papel atual; -1 se o acesso for NEGADO
-- (SQLSTATE 42501: permissão ou RLS). Qualquer outro erro (tabela/coluna
-- errada, sintaxe...) NÃO é tratado como negado: sobe e para o arquivo.
create function pg_temp.conta(tabela text, filtro text default 'true') returns int
language plpgsql as $$
declare n int;
begin
  execute format('select count(*) from public.%I where %s', tabela, filtro) into n;
  return n;
exception when insufficient_privilege then
  return -1;
end $$;

-- Linhas afetadas por um comando DML; -1 se for NEGADO (42501: permissão ou
-- RLS). Outros erros (NOT NULL, check, coluna errada...) sobem e param o
-- arquivo, para um erro de digitação nunca passar por "negado".
-- O efeito NUNCA persiste: o comando roda num bloco que é desfeito por uma
-- exceção sentinela (SQLSTATE T0001), então sondas não vazam entre seções.
create function pg_temp.afeta(comando text) returns int
language plpgsql as $$
declare n int;
begin
  begin
    execute comando;
    get diagnostics n = row_count;
    raise exception using errcode = 'T0001', message = n::text;
  exception
    when sqlstate 'T0001' then
      get stacked diagnostics n = message_text;
      return n;
    when insufficient_privilege then
      return -1;
  end;
end $$;

-- Roda o comando num bloco desfeito por exceção sentinela (T0001): o efeito nunca persiste.
-- Devolve NULL se não houve erro; senão, a mensagem (SQLERRM) do erro.
create function pg_temp.erro(comando text) returns text
language plpgsql as $$
begin
  begin
    execute comando;
    raise exception using errcode = 'T0001', message = 'sem erro';
  exception
    when sqlstate 'T0001' then return null;
    when others then return sqlerrm;
  end;
end $$;

-- Grava uma autorização de uso único em caixa_autorizacoes e devolve o token em texto.
-- Só funciona depois da Task 2 (caixa_autorizacoes.motivos e a lista de motivos). Antes dela,
-- a coluna motivos não existe e é ignorada.
create function pg_temp.autorizar(operador text, responsavel text, tipo text, registro uuid,
                                  acao text, motivos text[], valores jsonb default '{}') returns text
language plpgsql security definer as $$
declare
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_loja uuid;
  v_versao text;
  v_id uuid;
begin
  v_loja := case when tipo = 'venda'
    then (select deposito_id from public.vendas where id = registro)
    else (select deposito_id from public.caixa_movimentos where id = registro) end;
  if v_loja is null then v_loja := '00000000-0000-0000-0000-0000000000a1'; end if;
  v_versao := public.caixa_registro_versao(tipo, registro, v_loja);
  insert into public.caixa_autorizacoes (token_hash, operador_id, responsavel_id, deposito_id,
                                         registro_id, tipo, acao, versao)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), pg_temp.pessoa(operador),
          pg_temp.pessoa(responsavel), v_loja, registro, tipo, acao, coalesce(v_versao, ''))
  returning id into v_id;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'caixa_autorizacoes' and column_name = 'motivos') then
    execute 'update public.caixa_autorizacoes set motivos = $1 where id = $2' using motivos, v_id;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'caixa_autorizacoes' and column_name = 'valores') then
    execute 'update public.caixa_autorizacoes set valores = $1 where id = $2' using valores, v_id;
  end if;
  return v_token;
end $$;

-- ===================== DADOS DO BLOCO 3 (todos na L1; desfeitos no ROLLBACK) =====================
select pg_temp.como('postgres');
update public.caixa_sessoes set status = 'fechada', fechado_em = now()
 where id = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(0) as op_caixa \gset
select pg_temp.como('postgres');

-- Produtos, grupos, opções e embalagem do Bloco 3: CÓPIA de scripts/db-local/seed-bloco3.sql
-- (ao mudar um, mude o outro). ON CONFLICT DO NOTHING: roda igual com ou sem o seed aplicado.
-- ===== INÍCIO DA CÓPIA DO SEED =====
-- Tag dos pratos (os produtos de cozinha não são "bebidas") e categorias.
insert into public.tags (id, deposito_id, nome, modo_preco, habilitada, ordem) values
  ('00000000-0000-0000-0000-b30000000021', '00000000-0000-0000-0000-0000000000a1', 'COZINHA', 'deposito', true, 3)
on conflict do nothing;

insert into public.categorias (id, deposito_id, nome, prefixo, imprime_cozinha) values
  ('00000000-0000-0000-0000-b30000000011', '00000000-0000-0000-0000-0000000000a1', 'Massas',  31, true),
  ('00000000-0000-0000-0000-b30000000012', '00000000-0000-0000-0000-0000000000a1', 'Pizzas',  32, true),
  ('00000000-0000-0000-0000-b30000000013', '00000000-0000-0000-0000-0000000000a1', 'Lanches', 33, true),
  ('00000000-0000-0000-0000-b30000000014', '00000000-0000-0000-0000-0000000000a1', 'Bebidas', 34, false)
on conflict do nothing;

insert into public.produtos (id, deposito_id, codigo, descricao, categoria_id, categoria, preco_custo, preco_venda,
                             estoque_atual, mostrar_cardapio, mostrar_app) values
  ('00000000-0000-0000-0000-b30000000001', '00000000-0000-0000-0000-0000000000a1', 'B301', 'Monte sua massa',
   '00000000-0000-0000-0000-b30000000011', 'Massas', 0, 29.90, 0, true, true),
  ('00000000-0000-0000-0000-b30000000002', '00000000-0000-0000-0000-0000000000a1', 'B302', 'Pizza',
   '00000000-0000-0000-0000-b30000000012', 'Pizzas', 0, 0, 0, true, true),
  ('00000000-0000-0000-0000-b30000000003', '00000000-0000-0000-0000-0000000000a1', 'B303', 'Hambúrguer',
   '00000000-0000-0000-0000-b30000000013', 'Lanches', 0, 27.90, 0, true, true),
  ('00000000-0000-0000-0000-b30000000004', '00000000-0000-0000-0000-0000000000a1', 'B304', 'Coca lata',
   '00000000-0000-0000-0000-b30000000014', 'Bebidas', 0, 6.00, 20, true, true),
  ('00000000-0000-0000-0000-b30000000005', '00000000-0000-0000-0000-0000000000a1', 'B305', 'Brahma 600 ml',
   '00000000-0000-0000-0000-b30000000014', 'Bebidas', 0, 7.99, 48, true, true)
on conflict do nothing;

insert into public.produto_tags (produto_id, tag_id, deposito_id)
select p.id, coalesce(t21.id, tb.id), '00000000-0000-0000-0000-0000000000a1'
  from (values ('00000000-0000-0000-0000-b30000000001'::uuid, true), ('00000000-0000-0000-0000-b30000000002', true),
               ('00000000-0000-0000-0000-b30000000003', true), ('00000000-0000-0000-0000-b30000000004', false),
               ('00000000-0000-0000-0000-b30000000005', false)) p(id, cozinha)
  left join public.tags t21 on p.cozinha and t21.id = '00000000-0000-0000-0000-b30000000021'
  left join public.tags tb on not p.cozinha and tb.deposito_id = '00000000-0000-0000-0000-0000000000a1'
                          and tb.nome = 'BEBIDAS SEM GELO'
 where coalesce(t21.id, tb.id) is not null
on conflict do nothing;

insert into public.produto_embalagens (id, deposito_id, produto_id, nome, unidades, preco, ordem) values
  ('00000000-0000-0000-0000-b30000000006', '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-b30000000005', 'Engradado 24', 24, 179.90, 1)
on conflict do nothing;

-- Grupos.
insert into public.opcao_grupos (id, deposito_id, nome, instrucao, tipo, minimo, maximo, permite_repetir) values
  ('00000000-0000-0000-0000-b30000000101', '00000000-0000-0000-0000-0000000000a1', 'Massa',           'Escolha 1',     'comum',   1, 1, false),
  ('00000000-0000-0000-0000-b30000000102', '00000000-0000-0000-0000-0000000000a1', 'Acompanhamentos', 'Escolha até 6', 'comum',   0, 6, false),
  ('00000000-0000-0000-0000-b30000000103', '00000000-0000-0000-0000-0000000000a1', 'Molho',           'Escolha 1',     'comum',   1, 1, false),
  ('00000000-0000-0000-0000-b30000000104', '00000000-0000-0000-0000-0000000000a1', 'Parmesão',        'Queijo parmesão ralado?', 'comum', 1, 1, false),
  ('00000000-0000-0000-0000-b30000000111', '00000000-0000-0000-0000-0000000000a1', 'Tamanho',         'Escolha 1',     'comum',   1, 1, false),
  ('00000000-0000-0000-0000-b30000000112', '00000000-0000-0000-0000-0000000000a1', 'Sabores',         'Até 2 sabores', 'sabores', 1, 2, false),
  ('00000000-0000-0000-0000-b30000000113', '00000000-0000-0000-0000-0000000000a1', 'Borda',           null,            'comum',   0, 1, false),
  ('00000000-0000-0000-0000-b30000000121', '00000000-0000-0000-0000-0000000000a1', 'Transformar em trio?', null,       'comum',   0, 1, false),
  ('00000000-0000-0000-0000-b30000000122', '00000000-0000-0000-0000-0000000000a1', 'Sabor do refri',  'Escolha 1',     'comum',   1, 1, false)
on conflict do nothing;

-- Opções (id, grupo, nome, ordem, acréscimo, produto que a opção baixa do estoque).
insert into public.opcoes (id, deposito_id, grupo_id, nome, ordem, acrescimo, produto_id)
select ('00000000-0000-0000-0000-' || o.id)::uuid, '00000000-0000-0000-0000-0000000000a1',
       ('00000000-0000-0000-0000-' || o.grupo)::uuid, o.nome, o.ordem, o.acrescimo,
       nullif(o.produto, '')::uuid
  from (values
    ('b30000001001', 'b30000000101', 'Espaguete', 1, 0, ''),
    ('b30000001002', 'b30000000101', 'Fetuccine', 2, 0, ''),
    ('b30000001003', 'b30000000101', 'Nhoque',    3, 0, ''),
    ('b30000001004', 'b30000000101', 'Fusilli',   4, 0, ''),
    ('b30000001005', 'b30000000101', 'Penne',     5, 0, ''),
    ('b30000001101', 'b30000000102', 'Alho',             1, 0, ''),
    ('b30000001102', 'b30000000102', 'Alho poró',        2, 0, ''),
    ('b30000001103', 'b30000000102', 'Azeitona',         3, 0, ''),
    ('b30000001104', 'b30000000102', 'Bacon',            4, 0, ''),
    ('b30000001105', 'b30000000102', 'Calabresa',        5, 0, ''),
    ('b30000001106', 'b30000000102', 'Cebola',           6, 0, ''),
    ('b30000001107', 'b30000000102', 'Champignon',       7, 0, ''),
    ('b30000001108', 'b30000000102', 'Ervilha',          8, 0, ''),
    ('b30000001109', 'b30000000102', 'Milho',            9, 0, ''),
    ('b30000001110', 'b30000000102', 'Mix de pimentões', 10, 0, ''),
    ('b30000001111', 'b30000000102', 'Mussarela',        11, 0, ''),
    ('b30000001112', 'b30000000102', 'Ovo de codorna',   12, 0, ''),
    ('b30000001113', 'b30000000102', 'Presunto',         13, 0, ''),
    ('b30000001114', 'b30000000102', 'Tomate',           14, 0, ''),
    ('b30000001115', 'b30000000102', 'Camarão',          15, 7.00, ''),
    ('b30000001116', 'b30000000102', 'Tiras de carne',   16, 7.00, ''),
    ('b30000001117', 'b30000000102', 'Frango desfiado',  17, 3.00, ''),
    ('b30000001201', 'b30000000103', 'Branco',         1, 0, ''),
    ('b30000001202', 'b30000000103', 'Bolonhesa',      2, 0, ''),
    ('b30000001203', 'b30000000103', 'Quatro queijos', 3, 0, ''),
    ('b30000001204', 'b30000000103', 'Sugo',           4, 0, ''),
    ('b30000001301', 'b30000000104', 'Sim', 1, 0, ''),
    ('b30000001302', 'b30000000104', 'Não', 2, 0, ''),
    ('b30000002001', 'b30000000111', 'Pequena', 1, 0, ''),
    ('b30000002002', 'b30000000111', 'Média',   2, 0, ''),
    ('b30000002003', 'b30000000111', 'Grande',  3, 0, ''),
    ('b30000002101', 'b30000000112', 'Camarão com catupiry', 1, 0, ''),
    ('b30000002102', 'b30000000112', 'Presunto',             2, 0, ''),
    ('b30000002103', 'b30000000112', 'Teste A',              3, 0, ''),
    ('b30000002104', 'b30000000112', 'Teste B',              4, 0, ''),
    ('b30000002201', 'b30000000113', 'Catupiry', 1, 0, ''),
    ('b30000003001', 'b30000000121', 'Sim', 1, 13.00, ''),
    ('b30000003101', 'b30000000122', 'Coca-Cola lata', 1, 0, '00000000-0000-0000-0000-b30000000004')
  ) o(id, grupo, nome, ordem, acrescimo, produto)
on conflict do nothing;

-- Preço de cada sabor e da borda conforme o tamanho.
insert into public.opcao_precos (opcao_id, quando_opcao_id, acrescimo, deposito_id)
select ('00000000-0000-0000-0000-' || x.opcao)::uuid, ('00000000-0000-0000-0000-' || x.quando)::uuid,
       x.acrescimo, '00000000-0000-0000-0000-0000000000a1'
  from (values
    ('b30000002101', 'b30000002001', 48.90), ('b30000002101', 'b30000002002', 54.90), ('b30000002101', 'b30000002003', 62.90),
    ('b30000002102', 'b30000002001', 34.90), ('b30000002102', 'b30000002002', 40.90), ('b30000002102', 'b30000002003', 46.90),
    ('b30000002103', 'b30000002003', 40.95),
    ('b30000002104', 'b30000002003', 33.90),
    ('b30000002201', 'b30000002001', 8.90),  ('b30000002201', 'b30000002002', 11.90), ('b30000002201', 'b30000002003', 14.90)
  ) x(opcao, quando, acrescimo)
on conflict do nothing;

-- Grupos de cada produto (o do trio antes do sabor do refri, que depende dele).
insert into public.produto_opcao_grupos (produto_id, grupo_id, ordem, depende_opcao_id, deposito_id)
select ('00000000-0000-0000-0000-' || v.produto)::uuid, ('00000000-0000-0000-0000-' || v.grupo)::uuid, v.ordem,
       nullif(v.depende, '')::uuid, '00000000-0000-0000-0000-0000000000a1'
  from (values
    ('b30000000001', 'b30000000101', 1, ''),
    ('b30000000001', 'b30000000102', 2, ''),
    ('b30000000001', 'b30000000103', 3, ''),
    ('b30000000001', 'b30000000104', 4, ''),
    ('b30000000002', 'b30000000111', 1, ''),
    ('b30000000002', 'b30000000112', 2, ''),
    ('b30000000002', 'b30000000113', 3, ''),
    ('b30000000003', 'b30000000121', 1, ''),
    ('b30000000003', 'b30000000122', 2, '00000000-0000-0000-0000-b30000003001')
  ) v(produto, grupo, ordem, depende)
 order by v.produto, v.ordem
on conflict do nothing;

-- A L1 imprime a comanda da cozinha.
update public.empresa_config set comanda_cozinha = true
 where deposito_id = '00000000-0000-0000-0000-0000000000a1' and not comanda_cozinha;
-- ===== FIM DA CÓPIA DO SEED =====

-- ===== SEÇÃO: bloco 2 presente =====
select pg_temp.esperar(to_regprocedure(f) is not null, 'bloco 2 presente: ' || f)
  from unnest(array[
    'public.venda_criar(text, uuid, integer, numeric)',
    'public.venda_item_adicionar(uuid, uuid, text, numeric)',
    'public.venda_item_quantidade(uuid, numeric)',
    'public.venda_item_remover(uuid)',
    'public.finalizar_venda(uuid, jsonb, numeric, numeric, boolean, text)',
    'public.venda_lancar(uuid, uuid, uuid, jsonb)',
    'public.venda_estornar(uuid, uuid, uuid, text, text, boolean)',
    'public.estoque_mover(uuid, numeric, text, text, uuid, uuid, uuid)',
    'public.venda_calcular(uuid, jsonb, numeric, numeric, boolean, uuid)',
    'public.venda_reabrir_direto(uuid)',
    'public.cancelar_venda(uuid, text, text)',
    'public.caixa_corrigir_autorizado(text, uuid, uuid, jsonb, text)',
    'public.vincular_pedido_app(uuid, uuid, jsonb)',
    'public.venda_gravar_taxa_calculada(uuid, numeric, boolean)'
  ]) as f;
select pg_temp.esperar((select prosecdef from pg_proc
                         where oid = to_regprocedure('public.vincular_pedido_app(uuid, uuid, jsonb)')) is true,
  'bloco 2 presente: vincular_pedido_app é SECURITY DEFINER');
select pg_temp.esperar((select count(*) from public.caixa_sessoes
                         where id = :'op_caixa' and status = 'aberta') = 1,
  'bloco 2 presente: caixa aberto na L1');

-- ===== SEÇÃO: estrutura =====
select pg_temp.como('postgres');
-- Tabelas novas: RLS, gatilhos de auditoria/loja/catálogo e tempo real.
select pg_temp.esperar((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)) is true,
                       'estrutura: RLS ligada em ' || t)
  from unnest(array['opcao_grupos', 'opcoes', 'opcao_precos', 'produto_opcao_grupos', 'produto_embalagens']) t;
select pg_temp.esperar((select count(distinct g.tgname) from pg_trigger g
                         where g.tgrelid = to_regclass('public.' || t) and not g.tgisinternal
                           and (g.tgfoid = 'public.tg_auditoria()'::regprocedure
                                or g.tgfoid = 'public.tg_catalogo_aviso()'::regprocedure)) = 2,
                       'estrutura: tg_auditoria e tg_catalogo_aviso em ' || t)
  from unnest(array['opcao_grupos', 'opcoes', 'opcao_precos', 'produto_opcao_grupos', 'produto_embalagens']) t;
select pg_temp.esperar(exists (select 1 from pg_trigger g
                                where g.tgrelid = to_regclass('public.' || t) and not g.tgisinternal
                                  and g.tgfoid = 'public.tg_mesmo_deposito()'::regprocedure),
                       'estrutura: tg_mesmo_deposito em ' || t)
  from unnest(array['opcoes', 'opcao_precos', 'produto_opcao_grupos', 'produto_embalagens', 'venda_itens']) t;
select pg_temp.esperar(exists (select 1 from pg_publication_tables
                                where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t),
                       'estrutura: ' || t || ' publicada no tempo real')
  from unnest(array['opcao_grupos', 'opcoes', 'opcao_precos', 'produto_opcao_grupos', 'produto_embalagens']) t;

-- Colunas novas e padrões.
select pg_temp.esperar((select count(*) from information_schema.columns
                         where table_schema = 'public' and table_name = 'venda_itens'
                           and column_name in ('escolhas', 'embalagem_id', 'unidades_estoque', 'cozinha_qtd')) = 4,
                       'estrutura: venda_itens tem escolhas, embalagem_id, unidades_estoque e cozinha_qtd');
select pg_temp.esperar((select unidades_estoque = 1 and cozinha_qtd = 0 and escolhas is null and embalagem_id is null
                          from public.venda_itens where venda_id = '00000000-0000-0000-0000-000000000a11' limit 1),
                       'estrutura: item antigo fica com 1 unidade, nada na cozinha e sem escolhas');
select pg_temp.esperar((select regra_sabores = 'maior' and not comanda_cozinha
                          from public.empresa_config where deposito_id = '00000000-0000-0000-0000-0000000000a2'),
                       'estrutura: empresa_config nasce com regra_sabores maior e sem comanda');
select pg_temp.esperar((select comanda_cozinha from public.empresa_config
                         where deposito_id = '00000000-0000-0000-0000-0000000000a1'),
                       'estrutura: a L1 dos dados de teste imprime a comanda');
select pg_temp.esperar(pg_temp.erro($$update public.empresa_config set regra_sabores = 'menor'
                                       where deposito_id = '00000000-0000-0000-0000-0000000000a2'$$) like '%check constraint%',
                       'estrutura: regra_sabores só aceita maior ou media');
select pg_temp.esperar((select imprime_cozinha from public.categorias where id = '00000000-0000-0000-0000-b30000000011')
                       and not (select imprime_cozinha from public.categorias where id = '00000000-0000-0000-0000-b30000000014'),
                       'estrutura: Massas vai para a cozinha e Bebidas não');

-- Dados de teste no lugar.
select pg_temp.esperar((select count(*) from public.opcoes where grupo_id = '00000000-0000-0000-0000-b30000000102') = 17,
                       'estrutura: Acompanhamentos tem 17 opções (14 + 3 especiais)');
select pg_temp.esperar((select count(*) from public.produto_opcao_grupos where produto_id = '00000000-0000-0000-0000-b30000000001') = 4,
                       'estrutura: a massa tem 4 grupos');
select pg_temp.esperar((select count(*) from public.opcao_precos where deposito_id = '00000000-0000-0000-0000-0000000000a1'
                           and opcao_id::text like '00000000-0000-0000-0000-b3%') = 11,
                       'estrutura: 11 preços por tamanho (sabores e borda)');
select pg_temp.esperar((select unidades = 24 and preco = 179.90 from public.produto_embalagens
                         where id = '00000000-0000-0000-0000-b30000000006'),
                       'estrutura: Engradado 24 a 179,90');
select pg_temp.esperar((select count(*) from public.produtos where id::text like '00000000-0000-0000-0000-b3%'
                           and mostrar_cardapio and ativo) = 5,
                       'estrutura: os 5 produtos de teste aparecem no cardápio');

-- Regras das tabelas.
select pg_temp.esperar(pg_temp.erro($$insert into public.opcao_grupos (deposito_id, nome, minimo, maximo)
                                       values ('00000000-0000-0000-0000-0000000000a1', 'Errado', 3, 2)$$) like '%check constraint%',
                       'estrutura: mínimo maior que o máximo é recusado');
select pg_temp.esperar(pg_temp.erro($$insert into public.opcao_grupos (deposito_id, nome, minimo, maximo)
                                       values ('00000000-0000-0000-0000-0000000000a1', 'Errado', 0, 0)$$) like '%check constraint%',
                       'estrutura: máximo 0 é recusado');
select pg_temp.esperar(pg_temp.erro($$insert into public.opcao_grupos (deposito_id, nome, tipo, maximo, permite_repetir)
                                       values ('00000000-0000-0000-0000-0000000000a1', 'Errado', 'sabores', 2, true)$$) like '%check constraint%',
                       'estrutura: grupo de sabores não permite repetir');
select pg_temp.esperar(pg_temp.erro($$insert into public.produto_embalagens (deposito_id, produto_id, nome, unidades, preco)
                                       values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-b30000000005', 'Uma', 1, 7)$$) like '%check constraint%',
                       'estrutura: embalagem precisa de pelo menos 2 unidades');

-- Um segundo grupo de sabores na Pizza.
insert into public.opcao_grupos (id, deposito_id, nome, tipo, minimo, maximo)
values ('00000000-0000-0000-0000-b30000000f01', '00000000-0000-0000-0000-0000000000a1', 'Sabores 2', 'sabores', 0, 2);
select pg_temp.esperar(pg_temp.erro($$insert into public.produto_opcao_grupos (produto_id, grupo_id, ordem, deposito_id)
                                       values ('00000000-0000-0000-0000-b30000000002', '00000000-0000-0000-0000-b30000000f01', 9,
                                               '00000000-0000-0000-0000-0000000000a1')$$)
                       = 'O produto já tem um grupo de sabores.',
                       'estrutura: o produto tem no máximo um grupo de sabores');
-- Um grupo comum que vira sabores num produto que já tem um.
insert into public.opcao_grupos (id, deposito_id, nome, minimo, maximo)
values ('00000000-0000-0000-0000-b30000000f02', '00000000-0000-0000-0000-0000000000a1', 'Extra', 0, 1);
insert into public.produto_opcao_grupos (produto_id, grupo_id, ordem, deposito_id)
values ('00000000-0000-0000-0000-b30000000002', '00000000-0000-0000-0000-b30000000f02', 9, '00000000-0000-0000-0000-0000000000a1');
select pg_temp.esperar(pg_temp.erro($$update public.opcao_grupos set tipo = 'sabores'
                                       where id = '00000000-0000-0000-0000-b30000000f02'$$)
                       = 'O produto já tem um grupo de sabores.',
                       'estrutura: virar sabores num produto que já tem um grupo de sabores é recusado');
delete from public.produto_opcao_grupos where grupo_id = '00000000-0000-0000-0000-b30000000f02';

-- Condição com uma opção de um grupo que não está ligado ao produto (Penne, da Massa, no Hambúrguer).
select pg_temp.esperar(pg_temp.erro($$insert into public.produto_opcao_grupos (produto_id, grupo_id, ordem, depende_opcao_id, deposito_id)
                                       values ('00000000-0000-0000-0000-b30000000003', '00000000-0000-0000-0000-b30000000103', 3,
                                               '00000000-0000-0000-0000-b30000001005', '00000000-0000-0000-0000-0000000000a1')$$)
                       = 'A condição precisa ser uma opção de outro grupo deste produto.',
                       'estrutura: condição com opção de grupo não ligado é recusada');
-- Condição com uma opção do próprio grupo.
select pg_temp.esperar(pg_temp.erro($$update public.produto_opcao_grupos set depende_opcao_id = '00000000-0000-0000-0000-b30000003101'
                                       where produto_id = '00000000-0000-0000-0000-b30000000003'
                                         and grupo_id = '00000000-0000-0000-0000-b30000000122'$$)
                       = 'A condição precisa ser uma opção de outro grupo deste produto.',
                       'estrutura: condição com opção do próprio grupo é recusada');

-- Preço da Borda dependendo do Tamanho (já tem) e também de um Sabor.
select pg_temp.esperar(pg_temp.erro($$insert into public.opcao_precos (opcao_id, quando_opcao_id, acrescimo, deposito_id)
                                       values ('00000000-0000-0000-0000-b30000002201', '00000000-0000-0000-0000-b30000002102', 1,
                                               '00000000-0000-0000-0000-0000000000a1')$$)
                       = 'O preço só pode depender de um grupo, diferente do da opção.',
                       'estrutura: preço da opção dependendo de dois grupos é recusado');
-- Preço de um sabor dependendo de outro sabor (o próprio grupo).
select pg_temp.esperar(pg_temp.erro($$insert into public.opcao_precos (opcao_id, quando_opcao_id, acrescimo, deposito_id)
                                       values ('00000000-0000-0000-0000-b30000002103', '00000000-0000-0000-0000-b30000002104', 1,
                                               '00000000-0000-0000-0000-0000000000a1')$$)
                       = 'O preço só pode depender de um grupo, diferente do da opção.',
                       'estrutura: preço da opção dependendo do próprio grupo é recusado');

-- Isolamento: opção da L1 num grupo da L2.
insert into public.opcao_grupos (id, deposito_id, nome, minimo, maximo)
values ('00000000-0000-0000-0000-b30000000f03', '00000000-0000-0000-0000-0000000000a2', 'Grupo L2', 0, 1);
select pg_temp.esperar(pg_temp.erro($$insert into public.opcoes (deposito_id, grupo_id, nome)
                                       values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-b30000000f03', 'Intrusa')$$)
                       like 'Registro de outro depósito não pode ser usado aqui%',
                       'estrutura: opção da L1 num grupo da L2 é recusada (tg_mesmo_deposito)');
select pg_temp.esperar(pg_temp.erro($$insert into public.produto_embalagens (deposito_id, produto_id, nome, unidades, preco)
                                       values ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-b30000000005', 'Caixa', 12, 90)$$)
                       like 'Registro de outro depósito não pode ser usado aqui%',
                       'estrutura: embalagem da L2 de um produto da L1 é recusada');
delete from public.opcao_grupos where id in ('00000000-0000-0000-0000-b30000000f01', '00000000-0000-0000-0000-b30000000f02',
                                             '00000000-0000-0000-0000-b30000000f03');

-- ===================== FIM =====================
-- Deve ser o último bloco. Falha o arquivo uma vez, listando todas as falhas.
select pg_temp.como('postgres');
do $$
declare n int; lista text;
begin
  select count(*), string_agg(rotulo, E'\n  - ') into n, lista from _falhas;
  if n > 0 then
    raise exception E'% asserção(ões) falharam:\n  - %', n, lista;
  end if;
end $$;
