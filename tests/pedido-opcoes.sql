-- Bloco 3 (estrutura do pedido): base de testes. Rodar com:
--   bash scripts/db-local/test.sh tests/pedido-opcoes.sql
-- Cada seção tem as suas asserções; o bloco FIM, no fim do arquivo, lista as que falharam.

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
    'public.venda_item_adicionar(uuid, uuid, text, numeric, jsonb, uuid, text)',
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

-- Desligar do produto um grupo de que outro grupo do MESMO produto depende é recusado (o "Sabor do
-- refri" só aparece se escolheu "Sim" no trio). Desligar o dependente antes, ou apagar o produto,
-- o grupo ou a loja (cascatas), passa. pg_temp.erro desfaz o efeito.
select pg_temp.esperar(pg_temp.erro($$delete from public.produto_opcao_grupos
                                       where produto_id = '00000000-0000-0000-0000-b30000000003'
                                         and grupo_id = '00000000-0000-0000-0000-b30000000121'$$)
                       = 'Antes, mude o ''só aparece se…'' de Sabor do refri.',
                       'estrutura: desligar o grupo de que outro grupo do produto depende é recusado');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.erro($$delete from public.produto_opcao_grupos
                                       where produto_id = '00000000-0000-0000-0000-b30000000003'
                                         and grupo_id = '00000000-0000-0000-0000-b30000000121'$$)
                       = 'Antes, mude o ''só aparece se…'' de Sabor do refri.',
                       'estrutura: gerente1 também recebe a recusa (o gatilho vê a ligação dependente)');
select pg_temp.como('postgres');
select pg_temp.esperar(pg_temp.erro($x$do $d$ begin
                                         delete from public.produto_opcao_grupos
                                          where produto_id = '00000000-0000-0000-0000-b30000000003'
                                            and grupo_id = '00000000-0000-0000-0000-b30000000122';
                                         delete from public.produto_opcao_grupos
                                          where produto_id = '00000000-0000-0000-0000-b30000000003'
                                            and grupo_id = '00000000-0000-0000-0000-b30000000121';
                                       end $d$$x$) is null,
                       'estrutura: desligado o dependente, o grupo de que ele dependia sai');
select pg_temp.esperar(pg_temp.erro($$delete from public.opcao_grupos where id = '00000000-0000-0000-0000-b30000000121'$$) is null,
                       'estrutura: apagar o grupo de que outro depende passa (cascata)');
select pg_temp.esperar(pg_temp.erro($$delete from public.produtos where id = '00000000-0000-0000-0000-b30000000003'$$) is null,
                       'estrutura: apagar o produto com grupo dependente passa (cascata)');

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
-- Trocar o grupo de sabores de um produto por outro grupo de sabores (a própria linha não conta).
select pg_temp.esperar(pg_temp.erro($$update public.produto_opcao_grupos set grupo_id = '00000000-0000-0000-0000-b30000000f01'
                                       where produto_id = '00000000-0000-0000-0000-b30000000002'
                                         and grupo_id = '00000000-0000-0000-0000-b30000000112'$$) is null,
                       'estrutura: trocar o grupo de sabores do produto por outro de sabores é aceito');

-- Produto ligado a uma opção não some com a opção: apagar dá 23503 (pela FK de opcoes, sem ON
-- DELETE), e a remoção do app (produto-remocao.ts) então o inativa. Produto novo, sem estoque nem
-- histórico, para a única FK em jogo ser a de opcoes.
insert into public.produtos (id, deposito_id, codigo, descricao, preco_venda)
values ('00000000-0000-0000-0000-b30000000f05', '00000000-0000-0000-0000-0000000000a1', 'B3F5', 'Lata avulsa', 5);
insert into public.opcoes (id, deposito_id, grupo_id, nome, produto_id)
values ('00000000-0000-0000-0000-b30000000f06', '00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-b30000000f02', 'Lata avulsa', '00000000-0000-0000-0000-b30000000f05');
do $$
declare v_estado text; v_msg text;
begin
  begin
    delete from public.produtos where id = '00000000-0000-0000-0000-b30000000f05';
    v_estado := 'apagou';
    raise exception using errcode = 'T0001', message = 'desfaz';
  exception
    when sqlstate 'T0001' then null;
    when others then v_estado := sqlstate; v_msg := sqlerrm;
  end;
  perform pg_temp.esperar(v_estado = '23503' and v_msg like '%opcoes%',
    'estrutura: apagar produto ligado a uma opção é recusado com 23503 (estado: ' || coalesce(v_estado, '?') || ')');
end $$;
select pg_temp.esperar(pg_temp.afeta($$update public.produtos set ativo = false
                                        where id = '00000000-0000-0000-0000-b30000000f05'$$) = 1
                       and (select produto_id from public.opcoes where id = '00000000-0000-0000-0000-b30000000f06')
                           = '00000000-0000-0000-0000-b30000000f05',
                       'estrutura: o produto ligado a uma opção pode ser inativado, e a opção continua ligada');

delete from public.opcao_grupos where id in ('00000000-0000-0000-0000-b30000000f01', '00000000-0000-0000-0000-b30000000f02',
                                             '00000000-0000-0000-0000-b30000000f03');
delete from public.produtos where id = '00000000-0000-0000-0000-b30000000f05';

-- ===================== PREÇO =====================
-- item_preco_calcular (Task 3): preço, conferências e retrato decididos no banco. Como postgres.
select pg_temp.como('postgres');

-- UUID dos dados do Bloco 3 pelo sufixo ('b30000001005' = Penne).
create function pg_temp.b3(s text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || s)::uuid
$$;
-- Escolhas com quantidade 1, na ordem dada.
create function pg_temp.esc(variadic s text[]) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object('opcao_id', pg_temp.b3(x), 'quantidade', 1) order by i), '[]'::jsonb)
    from unnest(s) with ordinality u(x, i)
$$;
-- Chama item_preco_calcular na L1.
create function pg_temp.preco(produto text, escolhas jsonb, modo text default 'deposito', embalagem text default null)
returns jsonb language plpgsql as $$
begin
  return public.item_preco_calcular('00000000-0000-0000-0000-0000000000a1', pg_temp.b3(produto), modo, escolhas,
                                    case when embalagem is null then null else pg_temp.b3(embalagem) end);
end $$;
-- A mensagem do erro de item_preco_calcular, ou NULL se passou.
create function pg_temp.preco_erro(produto text, escolhas jsonb, modo text default 'deposito', embalagem text default null)
returns text language plpgsql as $$
begin
  perform pg_temp.preco(produto, escolhas, modo, embalagem);
  return null;
exception when others then
  return sqlerrm;
end $$;

-- Exemplo 1: Monte sua massa (Penne; Alho, Bacon, Milho, Tomate, Camarão, Frango desfiado; Sugo; Parmesão Sim).
select pg_temp.preco('b30000000001', pg_temp.esc('b30000001005', 'b30000001101', 'b30000001104', 'b30000001109',
                     'b30000001114', 'b30000001115', 'b30000001117', 'b30000001204', 'b30000001301')) as massa \gset
select pg_temp.esperar((:'massa'::jsonb->>'preco_unitario')::numeric = 39.90, 'preço: massa do exemplo 1 custa 39,90');
select pg_temp.esperar((:'massa'::jsonb->>'unidades_estoque')::numeric = 1, 'preço: massa tira 1 unidade');
select pg_temp.esperar(exists (select 1 from jsonb_array_elements(:'massa'::jsonb->'escolhas'->'grupos') g
                                where g->>'nome' = 'Acompanhamentos' and (g->>'valor')::numeric = 10.00),
                       'preço: retrato da massa tem Acompanhamentos com valor 10,00');
select pg_temp.esperar((:'massa'::jsonb->'escolhas'->>'acrescimo')::numeric = 10.00
                       and (:'massa'::jsonb->'escolhas'->>'preco_base')::numeric = 29.90
                       and (:'massa'::jsonb->'escolhas'->>'v')::int = 1
                       and :'massa'::jsonb->'escolhas'->'embalagem' = 'null'::jsonb
                       and :'massa'::jsonb->'escolhas'->'regra_sabores' = 'null'::jsonb,
                       'preço: retrato v1 da massa com acréscimo 10,00, base 29,90, sem embalagem e sem regra de sabores');
select pg_temp.esperar((select array_agg(g->>'nome' order by i) from jsonb_array_elements(:'massa'::jsonb->'escolhas'->'grupos')
                         with ordinality x(g, i)) = array['Massa', 'Acompanhamentos', 'Molho', 'Parmesão'],
                       'preço: grupos do retrato na ordem do produto');
select pg_temp.esperar((select array_agg(o->>'nome' order by i)
                          from jsonb_array_elements(:'massa'::jsonb->'escolhas'->'grupos') g,
                               jsonb_array_elements(g->'opcoes') with ordinality x(o, i)
                         where g->>'nome' = 'Acompanhamentos')
                       = array['Alho', 'Bacon', 'Milho', 'Tomate', 'Camarão', 'Frango desfiado'],
                       'preço: opções do retrato na ordem do grupo');
select pg_temp.esperar((select (o->>'acrescimo')::numeric = 7.00 and (o->>'quantidade')::int = 1
                          from jsonb_array_elements(:'massa'::jsonb->'escolhas'->'grupos') g, jsonb_array_elements(g->'opcoes') o
                         where o->>'nome' = 'Camarão'),
                       'preço: Camarão no retrato com acréscimo 7,00 e quantidade 1');
select pg_temp.esperar(pg_temp.preco('b30000000001', pg_temp.esc('b30000001301', 'b30000001204', 'b30000001117', 'b30000001115',
                         'b30000001114', 'b30000001109', 'b30000001104', 'b30000001101', 'b30000001005'))
                       = :'massa'::jsonb,
                       'preço: a mesma escolha em outra ordem dá o mesmo retrato');
select pg_temp.esperar(pg_temp.preco_erro('b30000000001', pg_temp.esc('b30000001005', 'b30000001101', 'b30000001104',
                         'b30000001106', 'b30000001109', 'b30000001114', 'b30000001115', 'b30000001117', 'b30000001204',
                         'b30000001301')) = 'Acompanhamentos: escolha até 6.',
                       'preço: 7 acompanhamentos são recusados');
select pg_temp.esperar(pg_temp.preco_erro('b30000000001',
                         pg_temp.esc('b30000001005', 'b30000001204', 'b30000001301')
                         || jsonb_build_array(jsonb_build_object('opcao_id', pg_temp.b3('b30000001115'), 'quantidade', 2)))
                       = 'Acompanhamentos: não pode repetir Camarão.',
                       'preço: Camarão com quantidade 2 é recusado');
select pg_temp.esperar(pg_temp.preco_erro('b30000000001', pg_temp.esc('b30000001005', 'b30000001115', 'b30000001204',
                         'b30000001301', 'b30000001115')) = 'Acompanhamentos: não pode repetir Camarão.',
                       'preço: Camarão duas vezes na lista é recusado');
select pg_temp.esperar(pg_temp.preco_erro('b30000000001', pg_temp.esc('b30000001101', 'b30000001204', 'b30000001301'))
                       = 'Massa: escolha 1.', 'preço: massa sem massa é recusada');
select pg_temp.esperar(pg_temp.preco_erro('b30000000001', null) = 'Massa: escolha 1.',
                       'preço: escolhas nulas num produto com grupo obrigatório são recusadas');

-- Exemplo 2: Pizza meio a meio.
select pg_temp.esperar((pg_temp.preco('b30000000002', pg_temp.esc('b30000002003', 'b30000002101', 'b30000002102', 'b30000002201'))
                        ->>'preco_unitario')::numeric = 77.80,
                       'preço: pizza grande meio a meio com borda, regra maior, 77,80');
select pg_temp.esperar((pg_temp.preco('b30000000002', pg_temp.esc('b30000002002', 'b30000002102'))->>'preco_unitario')::numeric = 40.90,
                       'preço: pizza média inteira de Presunto, regra maior, 40,90');
select pg_temp.esperar(pg_temp.preco('b30000000002', pg_temp.esc('b30000002003', 'b30000002101', 'b30000002102'))
                         ->'escolhas'->>'regra_sabores' = 'maior',
                       'preço: o retrato da pizza guarda a regra de sabores');
update public.empresa_config set regra_sabores = 'media' where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.esperar((pg_temp.preco('b30000000002', pg_temp.esc('b30000002003', 'b30000002101', 'b30000002102', 'b30000002201'))
                        ->>'preco_unitario')::numeric = 69.80,
                       'preço: pizza grande meio a meio com borda, regra media, 69,80');
select pg_temp.esperar((pg_temp.preco('b30000000002', pg_temp.esc('b30000002002', 'b30000002102'))->>'preco_unitario')::numeric = 40.90,
                       'preço: pizza média inteira de Presunto, regra media, 40,90');
select pg_temp.esperar((pg_temp.preco('b30000000002', pg_temp.esc('b30000002003', 'b30000002103', 'b30000002104'))
                        ->>'preco_unitario')::numeric = 37.43,
                       'preço: média 37,425 arredonda para 37,43');
select pg_temp.esperar(pg_temp.preco('b30000000002', pg_temp.esc('b30000002003', 'b30000002103', 'b30000002104'))
                         ->'escolhas'->>'regra_sabores' = 'media',
                       'preço: o retrato guarda a regra media');
update public.empresa_config set regra_sabores = 'maior' where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.esperar(pg_temp.preco_erro('b30000000002', pg_temp.esc('b30000002003', 'b30000002102', 'b30000002102'))
                       = 'Sabores: não pode repetir Presunto.', 'preço: o mesmo sabor duas vezes é recusado');
select pg_temp.esperar(pg_temp.preco_erro('b30000000002', pg_temp.esc('b30000002003'))
                       = 'Sabores: escolha pelo menos 1.', 'preço: pizza sem sabor é recusada');
select pg_temp.esperar(pg_temp.preco_erro('b30000000002', pg_temp.esc('b30000002003', 'b30000002101', 'b30000002102', 'b30000002103'))
                       = 'Sabores: escolha até 2.', 'preço: três sabores são recusados');
select pg_temp.esperar(pg_temp.preco_erro('b30000000002', null) = 'Tamanho: escolha 1.',
                       'preço: pizza sem nenhuma escolha pede o tamanho');

-- Exemplo 3: Combo.
select pg_temp.preco('b30000000003', pg_temp.esc('b30000003001', 'b30000003101')) as combo \gset
select pg_temp.esperar((:'combo'::jsonb->>'preco_unitario')::numeric = 40.90, 'preço: hambúrguer com trio e Coca, 40,90');
select pg_temp.esperar((select o->>'produto_id' from jsonb_array_elements(:'combo'::jsonb->'escolhas'->'grupos') g,
                                                   jsonb_array_elements(g->'opcoes') o where o->>'nome' = 'Coca-Cola lata')
                       = '00000000-0000-0000-0000-b30000000004',
                       'preço: a Coca do retrato aponta para o produto Coca lata');
select pg_temp.esperar((pg_temp.preco('b30000000003', null)->>'preco_unitario')::numeric = 27.90
                       and pg_temp.preco('b30000000003', null)->'escolhas' = 'null'::jsonb,
                       'preço: hambúrguer sem trio, 27,90, sem retrato (o mínimo do refri desligado não conta)');
select pg_temp.esperar(pg_temp.preco_erro('b30000000003', pg_temp.esc('b30000003101'))
                       = 'Sabor do refri não vale para esta escolha.', 'preço: refri sem trio é recusado');
select pg_temp.esperar(pg_temp.preco_erro('b30000000003', pg_temp.esc('b30000003001'))
                       = 'Sabor do refri: escolha 1.', 'preço: trio sem refri é recusado');

-- Exemplo 4: Engradado.
select pg_temp.preco('b30000000005', null, 'deposito', 'b30000000006') as engr \gset
select pg_temp.esperar((:'engr'::jsonb->>'preco_unitario')::numeric = 179.90
                       and (:'engr'::jsonb->>'unidades_estoque')::numeric = 24,
                       'preço: engradado 24 a 179,90 tira 24 unidades');
select pg_temp.esperar(:'engr'::jsonb->'escolhas'->'embalagem'
                       = jsonb_build_object('id', pg_temp.b3('b30000000006'), 'nome', 'Engradado 24', 'unidades', 24)
                       and jsonb_array_length(:'engr'::jsonb->'escolhas'->'grupos') = 0,
                       'preço: o retrato do engradado guarda a embalagem');
insert into public.produto_embalagens (id, deposito_id, produto_id, nome, unidades, preco)
values (pg_temp.b3('b30000000f20'), '00000000-0000-0000-0000-0000000000a1', pg_temp.b3('b30000000004'), 'Fardo 12', 12, 60);
select pg_temp.esperar(pg_temp.preco_erro('b30000000005', null, 'deposito', 'b30000000f20')
                       = 'Embalagem não encontrada para este produto.', 'preço: embalagem de outro produto é recusada');
update public.produto_embalagens set preco_loja = 65 where id = pg_temp.b3('b30000000f20');
select pg_temp.esperar((pg_temp.preco('b30000000004', null, 'loja', 'b30000000f20')->>'preco_unitario')::numeric = 65
                       and (pg_temp.preco('b30000000004', null, 'deposito', 'b30000000f20')->>'preco_unitario')::numeric = 60,
                       'preço: embalagem usa preco_loja no modo loja');
update public.produto_embalagens set ativo = false where id = pg_temp.b3('b30000000006');
select pg_temp.esperar(pg_temp.preco_erro('b30000000005', null, 'deposito', 'b30000000006')
                       = 'Embalagem não encontrada para este produto.', 'preço: embalagem inativa é recusada');
update public.produto_embalagens set ativo = true where id = pg_temp.b3('b30000000006');
delete from public.produto_embalagens where id = pg_temp.b3('b30000000f20');

-- Isolamento e opções indisponíveis.
update public.opcoes set ativo = false where id = pg_temp.b3('b30000001115');
select pg_temp.esperar(pg_temp.preco_erro('b30000000001', pg_temp.esc('b30000001005', 'b30000001115', 'b30000001204', 'b30000001301'))
                       = 'Camarão não está disponível.', 'preço: opção pausada é recusada');
-- Catálogo (com o Camarão pausado).
select public.catalogo_opcoes('00000000-0000-0000-0000-0000000000a1') as cat \gset
select pg_temp.esperar((select count(*) from jsonb_array_elements(:'cat'::jsonb->'vinculos') v
                         where v->>'produto_id' = '00000000-0000-0000-0000-b30000000001') = 4,
                       'catálogo: 4 grupos ligados à massa');
select pg_temp.esperar(not exists (select 1 from jsonb_array_elements(:'cat'::jsonb->'grupos') g, jsonb_array_elements(g->'opcoes') o
                                    where o->>'id' = '00000000-0000-0000-0000-b30000001115')
                       and exists (select 1 from jsonb_array_elements(:'cat'::jsonb->'grupos') g, jsonb_array_elements(g->'opcoes') o
                                    where o->>'id' = '00000000-0000-0000-0000-b30000001117'),
                       'catálogo: a opção pausada não aparece');
select pg_temp.esperar(:'cat'::jsonb->>'regra_sabores' = 'maior'
                       and exists (select 1 from jsonb_array_elements(:'cat'::jsonb->'embalagens') e
                                    where e->>'id' = '00000000-0000-0000-0000-b30000000006' and (e->>'unidades')::int = 24)
                       and exists (select 1 from jsonb_array_elements(:'cat'::jsonb->'vinculos') v
                                    where v->>'grupo_id' = '00000000-0000-0000-0000-b30000000122'
                                      and v->>'depende_opcao_id' = '00000000-0000-0000-0000-b30000003001')
                       and (select jsonb_array_length(o->'precos') from jsonb_array_elements(:'cat'::jsonb->'grupos') g,
                              jsonb_array_elements(g->'opcoes') o where o->>'id' = '00000000-0000-0000-0000-b30000002201') = 3,
                       'catálogo: regra, embalagem, condição e preços por tamanho');
update public.opcoes set ativo = true where id = pg_temp.b3('b30000001115');
insert into public.opcao_grupos (id, deposito_id, nome, minimo, maximo)
values (pg_temp.b3('b30000000f21'), '00000000-0000-0000-0000-0000000000a2', 'Grupo da L2', 0, 1);
insert into public.opcoes (id, deposito_id, grupo_id, nome, acrescimo)
values (pg_temp.b3('b30000000f22'), '00000000-0000-0000-0000-0000000000a2', pg_temp.b3('b30000000f21'), 'Cebola da L2', 1);
select pg_temp.esperar(pg_temp.preco_erro('b30000000003', pg_temp.esc('b30000000f22')) = 'Opção não está disponível.',
                       'preço: opção da L2 é recusada sem mostrar o nome dela');
select pg_temp.esperar(pg_temp.preco_erro('b30000000003', pg_temp.esc('b30000001005')) = 'Penne não está disponível.',
                       'preço: opção de grupo não ligado ao produto é recusada');
select pg_temp.esperar(not exists (select 1 from jsonb_array_elements(
                                     public.catalogo_opcoes('00000000-0000-0000-0000-0000000000a1')->'grupos') g
                                    where g->>'id' = '00000000-0000-0000-0000-b30000000f21'),
                       'catálogo: grupo da L2 não aparece no catálogo da L1');
select pg_temp.esperar(pg_temp.erro($$select public.item_preco_calcular('00000000-0000-0000-0000-0000000000a2',
                                       '00000000-0000-0000-0000-b30000000003', 'deposito', null, null)$$)
                       = 'Produto não encontrado neste estabelecimento.', 'preço: produto de outra loja é recusado');
update public.produtos set ativo = false where id = pg_temp.b3('b30000000004');
select pg_temp.esperar(pg_temp.preco_erro('b30000000004', null) = 'Produto não encontrado neste estabelecimento.',
                       'preço: produto inativo é recusado');
update public.produtos set ativo = true where id = pg_temp.b3('b30000000004');

-- Forma das escolhas.
select pg_temp.esperar(pg_temp.preco_erro('b30000000003', '{"opcao_id": "x"}') = 'Escolhas inválidas.'
                       and pg_temp.preco_erro('b30000000003', '[{"opcao_id": "nao-e-uuid"}]') = 'Escolhas inválidas.'
                       and pg_temp.preco_erro('b30000000003', jsonb_build_array(jsonb_build_object(
                             'opcao_id', pg_temp.b3('b30000003001'), 'quantidade', 0))) = 'Escolhas inválidas.'
                       and pg_temp.preco_erro('b30000000003', jsonb_build_array(jsonb_build_object(
                             'opcao_id', pg_temp.b3('b30000003001'), 'quantidade', 1.5))) = 'Escolhas inválidas.'
                       and pg_temp.preco_erro('b30000000003', '[1]') = 'Escolhas inválidas.',
                       'preço: escolhas fora do formato são recusadas');
select pg_temp.esperar((pg_temp.preco('b30000000003', '[{"opcao_id": "00000000-0000-0000-0000-b30000003001"},
                                                        {"opcao_id": "00000000-0000-0000-0000-b30000003101"}]')
                        ->>'preco_unitario')::numeric = 40.90,
                       'preço: quantidade ausente vale 1');

-- Preço zero.
insert into public.produtos (id, deposito_id, codigo, descricao, categoria_id, categoria, preco_custo, preco_venda, estoque_atual)
values (pg_temp.b3('b30000000f23'), '00000000-0000-0000-0000-0000000000a1', 'B3F23', 'Prato zero',
        pg_temp.b3('b30000000011'), 'Massas', 0, 0, 0);
insert into public.produto_opcao_grupos (produto_id, grupo_id, ordem, deposito_id)
values (pg_temp.b3('b30000000f23'), pg_temp.b3('b30000000113'), 1, '00000000-0000-0000-0000-0000000000a1');
select pg_temp.esperar(pg_temp.preco_erro('b30000000f23', null) = 'Preço do item inválido.',
                       'preço: grupos opcionais com acréscimo 0 num produto de preço 0 são recusados');

-- Sem opções.
update public.produtos set preco_loja = 5.50 where id = pg_temp.b3('b30000000004');
select pg_temp.esperar((pg_temp.preco('b30000000004', null)->>'preco_unitario')::numeric = 6.00
                       and pg_temp.preco('b30000000004', null)->'escolhas' = 'null'::jsonb
                       and pg_temp.preco('b30000000004', '[]')->'escolhas' = 'null'::jsonb
                       and (pg_temp.preco('b30000000004', null)->>'unidades_estoque')::numeric = 1,
                       'preço: produto comum custa preco_venda, sem retrato e 1 unidade');
select pg_temp.esperar((pg_temp.preco('b30000000004', null, 'loja')->>'preco_unitario')::numeric = 5.50,
                       'preço: produto comum no modo loja custa preco_loja');
select pg_temp.esperar(pg_temp.preco_erro('b30000000004', null, 'outro') = 'Modo de preço inválido.',
                       'preço: modo de preço desconhecido é recusado');

-- O máximo conta as quantidades (grupo que permite repetir).
insert into public.opcao_grupos (id, deposito_id, nome, minimo, maximo, permite_repetir)
values (pg_temp.b3('b30000000f24'), '00000000-0000-0000-0000-0000000000a1', 'Extras', 0, 3, true);
insert into public.opcoes (id, deposito_id, grupo_id, nome, acrescimo)
values (pg_temp.b3('b30000000f25'), '00000000-0000-0000-0000-0000000000a1', pg_temp.b3('b30000000f24'), 'Queijo extra', 2.50);
insert into public.produto_opcao_grupos (produto_id, grupo_id, ordem, deposito_id)
values (pg_temp.b3('b30000000003'), pg_temp.b3('b30000000f24'), 3, '00000000-0000-0000-0000-0000000000a1');
select pg_temp.preco('b30000000003', jsonb_build_array(
         jsonb_build_object('opcao_id', pg_temp.b3('b30000000f25'), 'quantidade', 1),
         jsonb_build_object('opcao_id', pg_temp.b3('b30000000f25'), 'quantidade', 2))) as extras \gset
select pg_temp.esperar((:'extras'::jsonb->>'preco_unitario')::numeric = 35.40
                       and (select (o->>'quantidade')::int from jsonb_array_elements(:'extras'::jsonb->'escolhas'->'grupos') g,
                              jsonb_array_elements(g->'opcoes') o) = 3,
                       'preço: 3 queijos extras somam 7,50 e o retrato junta a quantidade');
select pg_temp.esperar(pg_temp.preco_erro('b30000000003', jsonb_build_array(
                         jsonb_build_object('opcao_id', pg_temp.b3('b30000000f25'), 'quantidade', 2),
                         jsonb_build_object('opcao_id', pg_temp.b3('b30000000f25'), 'quantidade', 2)))
                       = 'Extras: escolha até 3.', 'preço: o máximo conta as quantidades');
delete from public.produto_opcao_grupos where grupo_id = pg_temp.b3('b30000000f24');

-- Condição que não pode ser cumprida: o grupo nunca vale (nem erro, nem vale sempre).
--   a) o grupo da condição ("Transformar em trio?") foi desligado do hambúrguer. O gatilho
--      tg_produto_opcao_grupos_desligar recusa isso (seção estrutura); o estado é forjado com o
--      gatilho desligado, só nesta transação, para provar que o preço continua seguro mesmo assim.
alter table public.produto_opcao_grupos disable trigger tg_produto_opcao_grupos_desligar;
delete from public.produto_opcao_grupos
 where produto_id = pg_temp.b3('b30000000003') and grupo_id = pg_temp.b3('b30000000121');
alter table public.produto_opcao_grupos enable trigger tg_produto_opcao_grupos_desligar;
select pg_temp.esperar((pg_temp.preco('b30000000003', null)->>'preco_unitario')::numeric = 27.90,
                       'condição: grupo da condição desligado, o refri não é pedido');
select pg_temp.esperar(pg_temp.preco_erro('b30000000003', pg_temp.esc('b30000003101'))
                       = 'Sabor do refri não vale para esta escolha.',
                       'condição: grupo da condição desligado, o refri não vale');
select pg_temp.esperar(pg_temp.preco_erro('b30000000003', pg_temp.esc('b30000003001')) = 'Sim não está disponível.',
                       'condição: grupo da condição desligado, o trio não está disponível');
insert into public.produto_opcao_grupos (produto_id, grupo_id, ordem, deposito_id)
values (pg_temp.b3('b30000000003'), pg_temp.b3('b30000000121'), 1, '00000000-0000-0000-0000-0000000000a1');
--   b) a opção da condição foi movida para o próprio grupo condicional;
update public.opcoes set grupo_id = pg_temp.b3('b30000000122') where id = pg_temp.b3('b30000003001');
select pg_temp.esperar((pg_temp.preco('b30000000003', null)->>'preco_unitario')::numeric = 27.90,
                       'condição: opção da condição movida, o refri não é pedido');
select pg_temp.esperar(pg_temp.preco_erro('b30000000003', pg_temp.esc('b30000003001', 'b30000003101'))
                       = 'Sabor do refri não vale para esta escolha.',
                       'condição: opção da condição movida para o próprio grupo, o grupo nunca vale');
--   c) a opção da condição foi movida para um grupo que não está ligado ao produto.
update public.opcoes set grupo_id = pg_temp.b3('b30000000f24') where id = pg_temp.b3('b30000003001');
select pg_temp.esperar((pg_temp.preco('b30000000003', null)->>'preco_unitario')::numeric = 27.90
                       and pg_temp.preco_erro('b30000000003', pg_temp.esc('b30000003101'))
                           = 'Sabor do refri não vale para esta escolha.',
                       'condição: opção da condição num grupo desligado, o grupo nunca vale');
update public.opcoes set grupo_id = pg_temp.b3('b30000000121') where id = pg_temp.b3('b30000003001');
select pg_temp.esperar((pg_temp.preco('b30000000003', pg_temp.esc('b30000003001', 'b30000003101'))->>'preco_unitario')::numeric = 40.90,
                       'condição: de volta ao lugar, o combo vale de novo');
delete from public.produtos where id = pg_temp.b3('b30000000f23');
delete from public.opcao_grupos where id in (pg_temp.b3('b30000000f21'), pg_temp.b3('b30000000f24'));

-- Grants: funções internas; só o servidor (service_role) e as funções do banco chamam.
select pg_temp.esperar(not has_function_privilege('authenticated', 'public.item_preco_calcular(uuid,uuid,text,jsonb,uuid)', 'EXECUTE')
                       and not has_function_privilege('anon', 'public.item_preco_calcular(uuid,uuid,text,jsonb,uuid)', 'EXECUTE'),
                       'preço: item_preco_calcular fechada para authenticated e anon');
select pg_temp.esperar(not has_function_privilege('authenticated', 'public.catalogo_opcoes(uuid)', 'EXECUTE')
                       and not has_function_privilege('anon', 'public.catalogo_opcoes(uuid)', 'EXECUTE'),
                       'preço: catalogo_opcoes fechada para authenticated e anon');
select pg_temp.esperar(has_function_privilege('service_role', 'public.item_preco_calcular(uuid,uuid,text,jsonb,uuid)', 'EXECUTE')
                       and has_function_privilege('service_role', 'public.catalogo_opcoes(uuid)', 'EXECUTE'),
                       'preço: service_role executa as duas');
select pg_temp.esperar((select not prosecdef and provolatile = 's' from pg_proc
                         where oid = 'public.item_preco_calcular(uuid,uuid,text,jsonb,uuid)'::regprocedure)
                       and (select not prosecdef and provolatile = 's' from pg_proc
                             where oid = 'public.catalogo_opcoes(uuid)'::regprocedure),
                       'preço: as duas são SECURITY INVOKER e STABLE');

-- ===================== VENDA =====================
-- venda_item_adicionar com escolhas, embalagem e observação (Task 4). A mesma escolha junta na
-- linha; outra escolha, outra observação ou uma linha já enviada à cozinha separa. Como caixa1 na L1.
select pg_temp.como('postgres');
-- Massa do exemplo 1 (Penne; Alho, Bacon, Milho, Tomate, Camarão, Frango desfiado; Sugo; Parmesão Sim).
create function pg_temp.massa1(massa text default 'b30000001005') returns jsonb language sql immutable as $$
  select pg_temp.esc(massa, 'b30000001101', 'b30000001104', 'b30000001109', 'b30000001114', 'b30000001115',
                     'b30000001117', 'b30000001204', 'b30000001301')
$$;
-- Lança o item na venda com a persona ativa e devolve o id da linha.
create function pg_temp.lancar(venda uuid, produto text, escolhas jsonb default null, qtd numeric default 1,
                               embalagem text default null, obs text default null) returns uuid
language plpgsql as $$
begin
  return public.venda_item_adicionar(venda, pg_temp.b3(produto), 'deposito', qtd, escolhas,
                                     case when embalagem is null then null else pg_temp.b3(embalagem) end, obs);
end $$;
-- A mensagem do erro de pg_temp.lancar, ou NULL se passou (o efeito é desfeito).
create function pg_temp.lancar_erro(venda uuid, produto text, escolhas jsonb default null, qtd numeric default 1,
                                    embalagem text default null, obs text default null) returns text
language plpgsql as $$
begin
  begin
    perform pg_temp.lancar(venda, produto, escolhas, qtd, embalagem, obs);
    raise exception using errcode = 'T0001', message = 'sem erro';
  exception
    when sqlstate 'T0001' then return null;
    when others then return sqlerrm;
  end;
end $$;

select pg_temp.esperar(to_regprocedure('public.venda_item_adicionar(uuid, uuid, text, numeric)') is null,
                       'linhas: a assinatura antiga de venda_item_adicionar saiu');
select pg_temp.esperar((select prosecdef from pg_proc
                         where oid = to_regprocedure('public.venda_item_adicionar(uuid, uuid, text, numeric, jsonb, uuid, text)'))
                       and (select prosecdef from pg_proc where oid = to_regprocedure('public.venda_item_observacao(uuid, text)'))
                       and has_function_privilege('authenticated', 'public.venda_item_adicionar(uuid, uuid, text, numeric, jsonb, uuid, text)', 'EXECUTE')
                       and has_function_privilege('authenticated', 'public.venda_item_observacao(uuid, text)', 'EXECUTE')
                       and not has_function_privilege('anon', 'public.venda_item_adicionar(uuid, uuid, text, numeric, jsonb, uuid, text)', 'EXECUTE')
                       and not has_function_privilege('anon', 'public.venda_item_observacao(uuid, text)', 'EXECUTE'),
                       'linhas: venda_item_adicionar e venda_item_observacao são SECURITY DEFINER, só para authenticated');
select pg_temp.esperar((select not prosecdef from pg_proc where oid = to_regprocedure('public.venda_baixas_estoque(uuid)'))
                       and not has_function_privilege('authenticated', 'public.venda_baixas_estoque(uuid)', 'EXECUTE')
                       and not has_function_privilege('anon', 'public.venda_baixas_estoque(uuid)', 'EXECUTE')
                       and has_function_privilege('service_role', 'public.venda_baixas_estoque(uuid)', 'EXECUTE'),
                       'estoque: venda_baixas_estoque é interna (SECURITY INVOKER, sem grant para authenticated e anon)');

select pg_temp.como('caixa1', 'L1');
select public.venda_criar('balcao') as vd \gset
select pg_temp.lancar(:'vd', 'b30000000001', pg_temp.massa1()) as vd_i1 \gset
-- A mesma massa, com as escolhas em outra ordem.
select pg_temp.esperar(pg_temp.lancar(:'vd', 'b30000000001',
                         pg_temp.esc('b30000001301', 'b30000001204', 'b30000001117', 'b30000001115', 'b30000001114',
                                     'b30000001109', 'b30000001104', 'b30000001101', 'b30000001005')) = :'vd_i1'::uuid,
                       'linhas: juntar e separar: a mesma massa (em outra ordem) devolve a mesma linha');
select pg_temp.esperar((select count(*) = 1 and min(quantidade) = 2 and min(preco_unitario) = 39.90 and min(subtotal) = 79.80
                          from public.venda_itens where venda_id = :'vd'),
                       'linhas: juntar e separar: duas massas iguais, 1 linha, quantidade 2, 39,90, subtotal 79,80');
select pg_temp.esperar((select escolhas = :'massa'::jsonb->'escolhas'
                               and unidades_estoque = 1 and embalagem_id is null and observacoes is null
                          from public.venda_itens where id = :'vd_i1'),
                       'linhas: a linha guarda o retrato de item_preco_calcular e 1 unidade de estoque');
select pg_temp.lancar(:'vd', 'b30000000001', pg_temp.massa1('b30000001004')) as vd_i2 \gset
select pg_temp.esperar(:'vd_i2'::uuid <> :'vd_i1'::uuid
                       and (select quantidade = 1 and preco_unitario = 39.90 from public.venda_itens where id = :'vd_i2'),
                       'linhas: juntar e separar: a mesma massa com Fusilli vai para outra linha');
select pg_temp.lancar(:'vd', 'b30000000001', pg_temp.massa1(), 1, null, '  sem cebola ') as vd_i3 \gset
select pg_temp.esperar(:'vd_i3'::uuid not in (:'vd_i1'::uuid, :'vd_i2'::uuid)
                       and (select observacoes = 'sem cebola' and quantidade = 1 from public.venda_itens where id = :'vd_i3'),
                       'linhas: juntar e separar: com observação "sem cebola" vai para outra linha (sem os espaços das pontas)');
select pg_temp.esperar(pg_temp.lancar(:'vd', 'b30000000001', pg_temp.massa1(), 1, null, 'sem cebola') = :'vd_i3'::uuid
                       and pg_temp.lancar(:'vd', 'b30000000001', pg_temp.massa1(), 1, null, '   ') = :'vd_i1'::uuid,
                       'linhas: a mesma observação junta, e observação em branco vale como nenhuma');
select pg_temp.esperar(pg_temp.lancar_erro(:'vd', 'b30000000001') = 'Massa: escolha 1.',
                       'linhas: juntar e separar: a massa sem escolhas é recusada (Massa: escolha 1.)');
select pg_temp.esperar(pg_temp.lancar_erro(:'vd', 'b30000000001', pg_temp.massa1(), 1, null, repeat('a', 141))
                         = 'Observação muito longa (máximo 140 letras).'
                       and pg_temp.lancar_erro(:'vd', 'b30000000001', pg_temp.massa1(), 1, null, ' ' || repeat('a', 140) || ' ') is null,
                       'linhas: juntar e separar: observação de 141 letras é recusada; 140 com espaços nas pontas passa');
select pg_temp.esperar(pg_temp.lancar_erro(:'vd', 'b30000000001', pg_temp.massa1(), 0) = 'Quantidade inválida.',
                       'linhas: quantidade 0 é recusada');
select pg_temp.esperar((select count(*) from public.venda_itens where venda_id = :'vd') = 3,
                       'linhas: as tentativas recusadas não criaram linha');
-- Linha já enviada para a cozinha não junta.
select pg_temp.como('postgres');
update public.venda_itens set cozinha_qtd = quantidade where id = :'vd_i1';
select pg_temp.como('caixa1', 'L1');
select pg_temp.lancar(:'vd', 'b30000000001', pg_temp.massa1()) as vd_i4 \gset
select pg_temp.esperar(:'vd_i4'::uuid not in (:'vd_i1'::uuid, :'vd_i2'::uuid, :'vd_i3'::uuid)
                       and (select quantidade from public.venda_itens where id = :'vd_i1') = 3
                       and (select quantidade = 1 and cozinha_qtd = 0 from public.venda_itens where id = :'vd_i4'),
                       'linhas: juntar e separar: com cozinha_qtd gravado na linha, a mesma massa vai para uma linha nova');

-- venda_item_observacao.
select public.venda_item_observacao(:'vd_i2', '  bem passado  ');
select pg_temp.esperar((select observacoes from public.venda_itens where id = :'vd_i2') = 'bem passado',
                       'linhas: venda_item_observacao grava a observação sem os espaços das pontas');
select public.venda_item_observacao(:'vd_i2', '   ');
select pg_temp.esperar((select observacoes is null from public.venda_itens where id = :'vd_i2'),
                       'linhas: venda_item_observacao com texto em branco limpa a observação');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_observacao(%L, %L)', :'vd_i2', repeat('b', 141)))
                         = 'Observação muito longa (máximo 140 letras).',
                       'linhas: venda_item_observacao recusa 141 letras');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_observacao(%L, %L)',
                         (select id from public.venda_itens where venda_id = '00000000-0000-0000-0000-000000000a11' limit 1), 'x'))
                         = 'A venda já foi finalizada ou cancelada.',
                       'linhas: juntar e separar: venda_item_observacao numa venda finalizada é recusada');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_observacao(%L, %L)', gen_random_uuid(), 'x'))
                         = 'Item não encontrado neste estabelecimento.',
                       'linhas: venda_item_observacao num item que não existe é recusada');
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_observacao(%L, %L)', :'vd_i2', 'x')) is not null
                       and pg_temp.lancar_erro(:'vd', 'b30000000001', pg_temp.massa1()) is not null,
                       'linhas: caixa2 (L2) não lança nem muda observação na venda da L1');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_observacao(%L, %L)', :'vd_i2', 'x'))
                         = 'Você não tem permissão para isso.'
                       and pg_temp.lancar_erro(:'vd', 'b30000000001', pg_temp.massa1()) = 'Você não tem permissão para isso.',
                       'linhas: clienteA não lança nem muda observação');
select pg_temp.como('postgres');
select pg_temp.esperar((select observacoes is null from public.venda_itens where id = :'vd_i2'),
                       'linhas: as tentativas recusadas não mudaram a observação');
select pg_temp.como('caixa1', 'L1');
select public.cancelar_venda(:'vd');

-- ===================== ESTOQUE =====================
-- A baixa e a devolução saem do retrato (venda_baixas_estoque), nunca da tabela atual.
select pg_temp.como('postgres');
select estoque_atual as est_brahma0 from public.produtos where id = pg_temp.b3('b30000000005') \gset
select estoque_atual as est_coca0 from public.produtos where id = pg_temp.b3('b30000000004') \gset
select estoque_atual as est_hamb0 from public.produtos where id = pg_temp.b3('b30000000003') \gset
select pg_temp.esperar(:'est_brahma0'::numeric = 48, 'estoque: a Brahma começa com 48');
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('balcao') as ve \gset
select pg_temp.lancar(:'ve', 'b30000000005', null, 2, 'b30000000006') as ve_engr \gset
select pg_temp.lancar(:'ve', 'b30000000005', null, 3) as ve_solta \gset
select pg_temp.lancar(:'ve', 'b30000000003', pg_temp.esc('b30000003001', 'b30000003101')) as ve_hamb \gset
select pg_temp.esperar((select preco_unitario = 179.90 and quantidade = 2 and unidades_estoque = 24 and subtotal = 359.80
                               and embalagem_id = pg_temp.b3('b30000000006')
                          from public.venda_itens where id = :'ve_engr')
                       and :'ve_solta'::uuid <> :'ve_engr'::uuid
                       and (select preco_unitario = 7.99 and quantidade = 3 and unidades_estoque = 1 and escolhas is null
                              from public.venda_itens where id = :'ve_solta'),
                       'estoque: 2 Engradado 24 numa linha (179,90, 24 unidades) e 3 Brahma soltas em outra (7,99)');
select public.venda_conferir_finalizacao(:'ve', '[]') as ve_conf \gset
select pg_temp.esperar((select (a->>'pedido')::numeric = 51 and (a->>'estoque')::numeric = 48
                          from jsonb_array_elements(:'ve_conf'::jsonb->'avisos_estoque') a
                         where a->>'produto_id' = '00000000-0000-0000-0000-b30000000005'),
                       'estoque: venda_conferir_finalizacao avisa a Brahma com pedido = 51');
select pg_temp.esperar(not exists (select 1 from jsonb_array_elements(:'ve_conf'::jsonb->'avisos_estoque') a
                                    where a->>'produto_id' = '00000000-0000-0000-0000-b30000000004'),
                       'estoque: a Coca do trio (1 de 20) não gera aviso');
select pg_temp.esperar((:'ve_conf'::jsonb->>'total')::numeric = 424.67, 'estoque: total 359,80 + 23,97 + 40,90 = 424,67');
select public.finalizar_venda(:'ve', '[{"forma":"pix","valor":424.67}]');
select pg_temp.como('postgres');
select pg_temp.esperar((select estoque_atual from public.produtos where id = pg_temp.b3('b30000000005')) = -3,
                       'estoque: a Brahma vai de 48 para -3 (estoque negativo é permitido)');
select pg_temp.esperar((select coalesce(sum(quantidade), 0) from public.estoque_movimentos
                         where venda_id = :'ve' and produto_id = pg_temp.b3('b30000000005') and motivo = 'venda' and tipo = 'saida') = 51,
                       'estoque: os movimentos de venda da Brahma somam 48 + 3 = 51');
select pg_temp.esperar((select estoque_atual from public.produtos where id = pg_temp.b3('b30000000004')) = :'est_coca0'::numeric - 1
                       and (select sum(quantidade) from public.estoque_movimentos
                             where venda_id = :'ve' and produto_id = pg_temp.b3('b30000000004') and motivo = 'venda') = 1,
                       'estoque: hambúrguer com trio e Coca baixa 1 Coca lata');
select pg_temp.esperar((select estoque_atual from public.produtos where id = pg_temp.b3('b30000000003')) = :'est_hamb0'::numeric - 1,
                       'estoque: o hambúrguer baixa 1');
select pg_temp.esperar((select array_agg(produto_id::text || '=' || trim_scale(quantidade)::text order by ord)
                          from public.venda_baixas_estoque(:'ve') with ordinality b(produto_id, quantidade, ord))
                       = array['00000000-0000-0000-0000-b30000000003=1', '00000000-0000-0000-0000-b30000000004=1',
                               '00000000-0000-0000-0000-b30000000005=51'],
                       'estoque: venda_baixas_estoque soma por produto, em ordem de id');
-- Mudar a embalagem depois não muda a devolução: ela sai do retrato.
update public.produto_embalagens set unidades = 12 where id = pg_temp.b3('b30000000006');
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'ve', 'teste do estoque pelo retrato');
select pg_temp.como('postgres');
select pg_temp.esperar((select estoque_atual from public.produtos where id = pg_temp.b3('b30000000005')) = 48,
                       'estoque: cancelar com a embalagem mudada para 12 devolve as 51 e a Brahma volta para 48');
select pg_temp.esperar((select estoque_atual from public.produtos where id = pg_temp.b3('b30000000004')) = :'est_coca0'::numeric
                       and (select estoque_atual from public.produtos where id = pg_temp.b3('b30000000003')) = :'est_hamb0'::numeric,
                       'estoque: cancelar devolve a Coca do trio e o hambúrguer');
update public.produto_embalagens set unidades = 24 where id = pg_temp.b3('b30000000006');

-- ===================== CICLO =====================
-- ciclo: retrato e estoque. Massa + pizza + engradado passam por finalizar, Voltar, finalizar,
-- correção e cancelamento; o retrato fica igual e o estoque volta ao inicial.
select pg_temp.como('postgres');
create temp table _est0 as
  select id, estoque_atual from public.produtos where deposito_id = '00000000-0000-0000-0000-0000000000a1';
-- Correção autorizada como o servidor (service_role): caixa1 opera na L1 com o código.
create function pg_temp.corrigir(token text, dados jsonb, motivo text) returns uuid
language sql security definer as $$
  select public.caixa_corrigir_autorizado(encode(extensions.digest(token, 'sha256'), 'hex'),
    '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000a1', dados, motivo)
$$;
-- O estoque de todos os produtos da L1 é igual ao inicial.
create function pg_temp.estoque_inicial() returns boolean language sql security definer as $$
  select not exists (select 1 from public.produtos p join _est0 e on e.id = p.id where p.estoque_atual <> e.estoque_atual)
$$;
-- O pix líquido do caixa aberto (caixa_resumo), lido como caixa1.
create function pg_temp.pix_caixa(s uuid) returns numeric language plpgsql as $$
begin
  perform pg_temp.como('caixa1', 'L1');
  return (public.caixa_resumo(s)->'por_forma'->>'pix')::numeric;
end $$;
select pg_temp.pix_caixa(:'op_caixa') as pix0 \gset

select pg_temp.como('caixa1', 'L1');
select public.venda_criar('balcao') as vc \gset
select pg_temp.lancar(:'vc', 'b30000000001', pg_temp.massa1()) as vc_m \gset
select pg_temp.lancar(:'vc', 'b30000000002', pg_temp.esc('b30000002003', 'b30000002101', 'b30000002102', 'b30000002201')) as vc_p \gset
select pg_temp.lancar(:'vc', 'b30000000005', null, 1, 'b30000000006') as vc_e \gset
select pg_temp.como('postgres');
create temp table _ret0 as select produto_id, escolhas from public.venda_itens where venda_id = :'vc';
-- O retrato de cada linha (por produto) é igual ao guardado em _ret0.
create function pg_temp.retrato_igual(venda uuid) returns boolean language sql security definer as $$
  select count(*) = 3 and bool_and(i.escolhas is not distinct from r.escolhas)
         and (select count(*) from public.venda_itens where venda_id = venda) = 3
    from public.venda_itens i join _ret0 r on r.produto_id = i.produto_id
   where i.venda_id = venda
$$;
select pg_temp.esperar((select count(*) = 3 and count(escolhas) = 3 from _ret0)
                       and (select sum(subtotal) from public.venda_itens where venda_id = :'vc') = 297.60,
                       'ciclo: retrato e estoque: 3 linhas com retrato, 39,90 + 77,80 + 179,90 = 297,60');

-- 1) Finalizar em pix.
select pg_temp.como('caixa1', 'L1');
select public.finalizar_venda(:'vc', '[{"forma":"pix","valor":297.60}]');
select pg_temp.como('postgres');
select pg_temp.esperar(pg_temp.retrato_igual(:'vc'), 'ciclo: retrato e estoque: retrato igual depois de finalizar');
select pg_temp.esperar((select estoque_atual from public.produtos where id = pg_temp.b3('b30000000005'))
                         = (select estoque_atual from _est0 where id = pg_temp.b3('b30000000005')) - 24,
                       'ciclo: retrato e estoque: finalizar baixa 24 Brahmas');
-- 2) Voltar (venda_reabrir_direto) e finalizar de novo.
select pg_temp.como('caixa1', 'L1');
select public.venda_reabrir_direto(:'vc');
select pg_temp.como('postgres');
select pg_temp.esperar(pg_temp.retrato_igual(:'vc'), 'ciclo: retrato e estoque: retrato igual depois do Voltar');
select pg_temp.esperar(pg_temp.estoque_inicial(), 'ciclo: retrato e estoque: o Voltar devolve o estoque ao inicial');
select pg_temp.como('caixa1', 'L1');
select public.finalizar_venda(:'vc', '[{"forma":"pix","valor":297.60}]');
select pg_temp.como('postgres');
select pg_temp.esperar(pg_temp.retrato_igual(:'vc'), 'ciclo: retrato e estoque: retrato igual depois de finalizar de novo');
-- 3) Correção autorizada: a massa passa para 2 pelo item_id, com escolhas falsas (ignoradas).
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'vc', 'editar', '{}') as vc_tok \gset
select pg_temp.corrigir(:'vc_tok', jsonb_build_object(
  'itens', jsonb_build_array(
    jsonb_build_object('item_id', :'vc_m', 'produto_id', pg_temp.b3('b30000000001'), 'quantidade', 2, 'preco_unitario', 39.90,
                       'escolhas', pg_temp.esc('b30000001004'), 'embalagem_id', pg_temp.b3('b30000000006'),
                       'observacao', '  sem cebola  '),
    jsonb_build_object('item_id', :'vc_p', 'produto_id', pg_temp.b3('b30000000002'), 'quantidade', 1, 'preco_unitario', 77.80),
    jsonb_build_object('item_id', :'vc_e', 'produto_id', pg_temp.b3('b30000000005'), 'quantidade', 1, 'preco_unitario', 179.90)),
  'pagamentos', jsonb_build_array(jsonb_build_object('forma', 'pix', 'valor', 337.50)),
  'cliente_id', null, 'desconto', 0, 'taxa_entrega', 0, 'servico', false, 'observacoes', ''),
  'massa dobrada');
select pg_temp.esperar(pg_temp.retrato_igual(:'vc'), 'ciclo: retrato e estoque: retrato igual depois da correção (escolhas falsas ignoradas)');
select pg_temp.esperar((select quantidade = 2 and unidades_estoque = 1 and embalagem_id is null and observacoes = 'sem cebola'
                          from public.venda_itens where id = :'vc_m')
                       and (select unidades_estoque = 24 and embalagem_id = pg_temp.b3('b30000000006')
                              from public.venda_itens where id = :'vc_e'),
                       'ciclo: a correção mantém o item_id, a embalagem e as unidades da linha, e grava a observação');
select pg_temp.esperar((select estoque_atual from public.produtos where id = pg_temp.b3('b30000000001'))
                         = (select estoque_atual from _est0 where id = pg_temp.b3('b30000000001')) - 2
                       and (select estoque_atual from public.produtos where id = pg_temp.b3('b30000000005'))
                         = (select estoque_atual from _est0 where id = pg_temp.b3('b30000000005')) - 24,
                       'ciclo: depois da correção saem 2 massas e 24 Brahmas');
select pg_temp.esperar(pg_temp.pix_caixa(:'op_caixa') - :'pix0'::numeric
                         = (select sum(subtotal) from public.venda_itens where venda_id = :'vc')
                       and pg_temp.pix_caixa(:'op_caixa') - :'pix0'::numeric = 337.50,
                       'ciclo: retrato e estoque: caixa_resumo mostra o pix igual à soma de subtotal (337,50)');
-- Correção com item novo: passa por item_preco_calcular (refri sem trio é recusado).
select pg_temp.como('postgres');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'vc', 'editar', '{}') as vc_tok2 \gset
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'vc_tok2', jsonb_build_object(
  'itens', jsonb_build_array(
    jsonb_build_object('item_id', :'vc_m', 'produto_id', pg_temp.b3('b30000000001'), 'quantidade', 2, 'preco_unitario', 39.90),
    jsonb_build_object('item_id', :'vc_p', 'produto_id', pg_temp.b3('b30000000002'), 'quantidade', 1, 'preco_unitario', 77.80),
    jsonb_build_object('item_id', :'vc_e', 'produto_id', pg_temp.b3('b30000000005'), 'quantidade', 1, 'preco_unitario', 179.90),
    jsonb_build_object('produto_id', pg_temp.b3('b30000000003'), 'quantidade', 1, 'preco_unitario', 27.90,
                       'escolhas', pg_temp.esc('b30000003101'))),
  'pagamentos', jsonb_build_array(jsonb_build_object('forma', 'pix', 'valor', 365.40)),
  'cliente_id', null, 'desconto', 0, 'taxa_entrega', 0, 'servico', false, 'observacoes', ''), 'item novo'))
                       = 'Sabor do refri não vale para esta escolha.',
                       'ciclo: correção com item novo sem item_id: Coca sem trio é recusada');
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'vc_tok2', jsonb_build_object(
  'itens', jsonb_build_array(
    jsonb_build_object('item_id', :'vc_m', 'produto_id', pg_temp.b3('b30000000001'), 'quantidade', 2, 'preco_unitario', 39.90),
    jsonb_build_object('item_id', :'vc_p', 'produto_id', pg_temp.b3('b30000000002'), 'quantidade', 1, 'preco_unitario', 77.80),
    jsonb_build_object('item_id', (select id from public.venda_itens where venda_id = '00000000-0000-0000-0000-000000000a11' limit 1),
                       'produto_id', pg_temp.b3('b30000000005'), 'quantidade', 1, 'preco_unitario', 179.90)),
  'pagamentos', jsonb_build_array(jsonb_build_object('forma', 'pix', 'valor', 337.50)),
  'cliente_id', null, 'desconto', 0, 'taxa_entrega', 0, 'servico', false, 'observacoes', ''), 'item de outra venda'))
                       = 'Item não encontrado nesta venda.',
                       'ciclo: correção com item_id de outra venda é recusada');
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'vc_tok2', jsonb_build_object(
  'itens', jsonb_build_array(
    jsonb_build_object('item_id', :'vc_m', 'produto_id', pg_temp.b3('b30000000001'), 'quantidade', 2, 'preco_unitario', 39.90,
                       'observacao', repeat('c', 141)),
    jsonb_build_object('item_id', :'vc_p', 'produto_id', pg_temp.b3('b30000000002'), 'quantidade', 1, 'preco_unitario', 77.80),
    jsonb_build_object('item_id', :'vc_e', 'produto_id', pg_temp.b3('b30000000005'), 'quantidade', 1, 'preco_unitario', 179.90)),
  'pagamentos', jsonb_build_array(jsonb_build_object('forma', 'pix', 'valor', 337.50)),
  'cliente_id', null, 'desconto', 0, 'taxa_entrega', 0, 'servico', false, 'observacoes', ''), 'observação longa'))
                       = 'Observação muito longa (máximo 140 letras).',
                       'ciclo: correção com observação de 141 letras é recusada');
select pg_temp.esperar(pg_temp.retrato_igual(:'vc'), 'ciclo: as correções recusadas não mudaram o retrato');
-- 4) Cancelar como gerente1.
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'vc', 'fim do ciclo');
select pg_temp.como('postgres');
select pg_temp.esperar(pg_temp.retrato_igual(:'vc'), 'ciclo: retrato e estoque: retrato igual depois de cancelar');
select pg_temp.esperar(pg_temp.estoque_inicial(), 'ciclo: retrato e estoque: o estoque final é igual ao inicial');
select pg_temp.esperar(pg_temp.pix_caixa(:'op_caixa') = :'pix0'::numeric,
                       'ciclo: depois de cancelar, o pix do caixa volta ao de antes do ciclo');

-- ===================== APP =====================
-- Pedido do app com escolhas (Task 6): o servidor grava em pedidos_app.itens o preço e o retrato do
-- banco; vincular_pedido_app leva o retrato, a embalagem, as unidades e a observação para a venda.
select pg_temp.como('postgres');
select pg_temp.preco('b30000000001', pg_temp.esc('b30000001005', 'b30000001115', 'b30000001204', 'b30000001301')) as app_massa \gset
select pg_temp.preco('b30000000005', null, 'deposito', 'b30000000006') as app_eng \gset
insert into public.pedidos_app (deposito_id, cliente_nome, cliente_telefone, cliente_logradouro, itens, total, taxa_entrega,
                                status, forma_pagamento)
values ('00000000-0000-0000-0000-0000000000a1', 'Cliente App', '21999990000', 'Rua do App',
        jsonb_build_array(
          jsonb_build_object('produto_id', pg_temp.b3('b30000000001'), 'descricao', 'Monte sua massa', 'unidade', 'un',
                             'quantidade', 1, 'preco', (:'app_massa'::jsonb->>'preco_unitario')::numeric,
                             'modo_preco', 'deposito', 'embalagem_id', null, 'unidades_estoque', 1,
                             'escolhas', :'app_massa'::jsonb->'escolhas', 'observacao', 'sem cebola'),
          jsonb_build_object('produto_id', pg_temp.b3('b30000000005'), 'descricao', 'Brahma 600 ml', 'unidade', 'un',
                             'quantidade', 1, 'preco', (:'app_eng'::jsonb->>'preco_unitario')::numeric,
                             'modo_preco', 'deposito', 'embalagem_id', pg_temp.b3('b30000000006'),
                             'unidades_estoque', (:'app_eng'::jsonb->>'unidades_estoque')::numeric,
                             'escolhas', :'app_eng'::jsonb->'escolhas', 'observacao', null),
          jsonb_build_object('produto_id', pg_temp.b3('b30000000004'), 'descricao', 'Coca lata', 'unidade', 'un',
                             'quantidade', 2, 'preco', 6, 'sem_gelo', true)),
        36.90 + 179.90 + 12 + 7, 7, 'pendente', 'pix')
returning id as app_ped \gset
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('entrega') as app_venda \gset
select public.vincular_pedido_app(:'app_ped', :'app_venda', '{}') as app_entrega \gset
select pg_temp.como('postgres');
select pg_temp.esperar((select count(*) from public.venda_itens where venda_id = :'app_venda') = 3,
                       'app: o pedido com 3 itens vira 3 itens da venda');
select pg_temp.esperar((select escolhas = :'app_massa'::jsonb->'escolhas' and preco_unitario = 36.90
                               and observacoes = 'sem cebola' and unidades_estoque = 1 and embalagem_id is null
                          from public.venda_itens where venda_id = :'app_venda' and produto_id = pg_temp.b3('b30000000001')),
                       'app: o 1º item leva o retrato do pedido, o preço do pedido e a observação');
select pg_temp.esperar((select unidades_estoque = 24 and embalagem_id = pg_temp.b3('b30000000006') and preco_unitario = 179.90
                               and escolhas = :'app_eng'::jsonb->'escolhas' and observacoes is null
                          from public.venda_itens where venda_id = :'app_venda' and produto_id = pg_temp.b3('b30000000005')),
                       'app: o 2º item (engradado) leva unidades_estoque 24 e a embalagem');
select pg_temp.esperar((select observacoes = '(sem gelo)' and escolhas is null and unidades_estoque = 1 and embalagem_id is null
                               and quantidade = 2 and preco_unitario = 6
                          from public.venda_itens where venda_id = :'app_venda' and produto_id = pg_temp.b3('b30000000004')),
                       'app: o 3º item (pedido antigo, sem_gelo) continua com "(sem gelo)"');
select pg_temp.esperar((select taxa_entrega = 7 and taxa_entrega_calculada = 7 and taxa_calculada_em is not null
                          from public.vendas where id = :'app_venda'),
                       'app: a taxa que o cliente confirmou fica como a taxa calculada (manter é livre, baixar pede o gerente)');
select pg_temp.esperar((select status = 'convertido' and venda_id = :'app_venda'::uuid from public.pedidos_app where id = :'app_ped'),
                       'app: o pedido fica convertido');
-- O flag da taxa calculada não vaza depois da função: um update direto continua recusado.
select pg_temp.esperar(pg_temp.erro(format('update public.vendas set taxa_entrega_calculada = 1 where id = %L', :'app_venda'))
                         = 'Você não tem permissão para isso.',
                       'app: depois do vincular, gravar a taxa calculada direto continua recusado');
-- Um item com observação longa demais é recusado (o servidor já limita a 140).
select pg_temp.como('postgres');
insert into public.pedidos_app (deposito_id, cliente_nome, itens, total, taxa_entrega, status, forma_pagamento)
values ('00000000-0000-0000-0000-0000000000a1', 'Cliente App', jsonb_build_array(jsonb_build_object(
          'produto_id', pg_temp.b3('b30000000004'), 'quantidade', 1, 'preco', 6, 'observacao', repeat('x', 141))),
        6, 0, 'pendente', 'pix')
returning id as app_ped2 \gset
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('entrega') as app_venda2 \gset
select pg_temp.esperar(pg_temp.erro(format($q$select public.vincular_pedido_app(%L, %L, '{}')$q$, :'app_ped2', :'app_venda2'))
                         = 'Observação muito longa (máximo 140 letras).',
                       'app: observação de 141 letras no pedido é recusada');

-- Embalagem apagada com o pedido pendente: aceitar o pedido não trava. A venda fica sem a
-- embalagem (embalagem_id nulo, como o ON DELETE SET NULL das vendas já lançadas), mas com o
-- retrato e as unidades do pedido, que bastam para o estoque e o cupom.
select pg_temp.como('postgres');
insert into public.produto_embalagens (id, deposito_id, produto_id, nome, unidades, preco, ordem)
values (pg_temp.b3('b30000000007'), '00000000-0000-0000-0000-0000000000a1', pg_temp.b3('b30000000005'),
        'Fardo 12', 12, 95.00, 2);
select pg_temp.preco('b30000000005', null, 'deposito', 'b30000000007') as app_fardo \gset
insert into public.pedidos_app (deposito_id, cliente_nome, itens, total, taxa_entrega, status, forma_pagamento)
values ('00000000-0000-0000-0000-0000000000a1', 'Cliente App', jsonb_build_array(jsonb_build_object(
          'produto_id', pg_temp.b3('b30000000005'), 'descricao', 'Brahma 600 ml', 'quantidade', 1,
          'preco', (:'app_fardo'::jsonb->>'preco_unitario')::numeric, 'modo_preco', 'deposito',
          'embalagem_id', pg_temp.b3('b30000000007'),
          'unidades_estoque', (:'app_fardo'::jsonb->>'unidades_estoque')::numeric,
          'escolhas', :'app_fardo'::jsonb->'escolhas')),
        95, 0, 'pendente', 'pix')
returning id as app_ped3 \gset
delete from public.produto_embalagens where id = pg_temp.b3('b30000000007');
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('entrega') as app_venda3 \gset
select pg_temp.esperar(pg_temp.erro(format($q$select public.vincular_pedido_app(%L, %L, '{}')$q$, :'app_ped3', :'app_venda3'))
                         is null,
                       'app: embalagem apagada com o pedido pendente não impede aceitar o pedido');
select public.vincular_pedido_app(:'app_ped3', :'app_venda3', '{}');
select pg_temp.como('postgres');
select pg_temp.esperar((select embalagem_id is null and unidades_estoque = 12 and preco_unitario = 95
                               and escolhas = :'app_fardo'::jsonb->'escolhas'
                               and escolhas->'embalagem'->>'nome' = 'Fardo 12'
                          from public.venda_itens where venda_id = :'app_venda3'),
                       'app: sem a embalagem, o item fica com embalagem_id nulo, 12 unidades, o preço e o retrato do pedido');
-- Embalagem de outra loja no JSON do pedido: não é gravada (só a da loja do pedido).
insert into public.produto_embalagens (id, deposito_id, produto_id, nome, unidades, preco, ordem)
select pg_temp.b3('b30000000008'), '00000000-0000-0000-0000-0000000000a2', p.id, 'Caixa L2', 6, 30, 1
  from public.produtos p where p.deposito_id = '00000000-0000-0000-0000-0000000000a2' order by p.id limit 1;
insert into public.pedidos_app (deposito_id, cliente_nome, itens, total, taxa_entrega, status, forma_pagamento)
values ('00000000-0000-0000-0000-0000000000a1', 'Cliente App', jsonb_build_array(jsonb_build_object(
          'produto_id', pg_temp.b3('b30000000005'), 'quantidade', 1, 'preco', 95,
          'embalagem_id', pg_temp.b3('b30000000008'), 'unidades_estoque', 12)),
        95, 0, 'pendente', 'pix')
returning id as app_ped4 \gset
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('entrega') as app_venda4 \gset
select public.vincular_pedido_app(:'app_ped4', :'app_venda4', '{}');
select pg_temp.como('postgres');
select pg_temp.esperar((select embalagem_id is null and unidades_estoque = 12
                          from public.venda_itens where venda_id = :'app_venda4'),
                       'app: embalagem de outra loja no pedido não é gravada na venda');

-- Cardápio público: ganha as opções da loja (catalogo_opcoes) e continua aberto ao visitante.
select pg_temp.como('anon');
select pg_temp.esperar(jsonb_array_length(public.cardapio_publico('loja-um')->'opcoes'->'grupos') > 0,
                       'app: cardapio_publico(loja-um)->opcoes->grupos não está vazio (visitante)');
select pg_temp.esperar(public.cardapio_publico('loja-um')->'opcoes' ? 'embalagens'
                       and jsonb_array_length(public.cardapio_publico('loja-um')->'produtos') > 0,
                       'app: cardapio_publico traz as embalagens e continua trazendo os produtos');
-- O cardápio só mostra as opções dos produtos do cardápio: escondendo a massa, os vínculos e os
-- grupos só dela somem; os grupos que voltam são todos de algum vínculo que voltou.
select pg_temp.como('postgres');
update public.produtos set mostrar_cardapio = false where id = pg_temp.b3('b30000000001');
update public.produto_embalagens set preco_loja = 189.90 where id = pg_temp.b3('b30000000006');
select public.cardapio_publico('loja-um')->'opcoes' as cp_op \gset
select pg_temp.esperar(
  not exists (select 1 from jsonb_array_elements(:'cp_op'::jsonb->'vinculos') v
               where (v->>'produto_id')::uuid = pg_temp.b3('b30000000001'))
  and not exists (select 1 from jsonb_array_elements(:'cp_op'::jsonb->'grupos') g
                   where (g->>'id')::uuid = pg_temp.b3('b30000000101'))
  and not exists (select 1 from jsonb_array_elements(:'cp_op'::jsonb->'grupos') g
                   where not exists (select 1 from jsonb_array_elements(:'cp_op'::jsonb->'vinculos') v
                                      where v->>'grupo_id' = g->>'id'))
  and exists (select 1 from jsonb_array_elements(:'cp_op'::jsonb->'vinculos') v
               where (v->>'produto_id')::uuid = pg_temp.b3('b30000000002')),
  'app: cardapio_publico só traz vínculos e grupos dos produtos do cardápio');
update public.produtos set mostrar_cardapio = true where id = pg_temp.b3('b30000000001');
update public.produtos set mostrar_cardapio = false where id = pg_temp.b3('b30000000005');
select pg_temp.esperar(jsonb_array_length(public.cardapio_publico('loja-um')->'opcoes'->'embalagens') = 0,
                       'app: cardapio_publico não traz a embalagem de produto fora do cardápio');
update public.produtos set mostrar_cardapio = true where id = pg_temp.b3('b30000000005');
-- Preço de loja da embalagem só aparece quando o cardápio mostra o preço de loja.
update public.empresa_config set cardapio_precos = 'estoque' where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.esperar((select bool_and(e->'preco_loja' = 'null'::jsonb) and bool_and((e->>'preco')::numeric = 179.90)
                          from jsonb_array_elements(public.cardapio_publico('loja-um')->'opcoes'->'embalagens') e),
                       'app: cardápio só de estoque não mostra o preço de loja da embalagem');
update public.empresa_config set cardapio_precos = 'ambos' where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.esperar((select bool_and((e->>'preco_loja')::numeric = 189.90)
                          from jsonb_array_elements(public.cardapio_publico('loja-um')->'opcoes'->'embalagens') e),
                       'app: cardápio com os dois preços mostra o preço de loja da embalagem');
update public.produto_embalagens set preco_loja = null where id = pg_temp.b3('b30000000006');
update public.empresa_config set cardapio_precos = 'loja' where deposito_id = '00000000-0000-0000-0000-0000000000a1';
do $$ begin raise notice 'app: tamanho de cardapio_publico(loja-um) = % caracteres',
  length(public.cardapio_publico('loja-um')::text); end $$;

-- ===================== COZINHA =====================
-- venda_itens_cozinha_marcar (Task 9, reserve-e-imprima): sob a trava da venda, separa o que falta
-- (quantidade − cozinha_qtd > 0) só das linhas de categoria da cozinha, marca e devolve exatamente o
-- que separou; a segunda chamada devolve vazio. Loja sem comanda não separa nada. Como caixa1 na L1.
select pg_temp.como('postgres');
select pg_temp.esperar(
  (select prosecdef from pg_proc where oid = to_regprocedure('public.venda_itens_cozinha_marcar(uuid)'))
  and has_function_privilege('authenticated', 'public.venda_itens_cozinha_marcar(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.venda_itens_cozinha_marcar(uuid)', 'EXECUTE')
  and to_regprocedure('public.venda_itens_cozinha_marcar(uuid, uuid[])') is null,
  'cozinha: venda_itens_cozinha_marcar(uuid) é SECURITY DEFINER, só para authenticated; a assinatura antiga sumiu');

select pg_temp.como('caixa1', 'L1');
select public.venda_criar('balcao') as vk \gset
select pg_temp.lancar(:'vk', 'b30000000001', pg_temp.massa1(), 3, null, 'sem cebola') as vk_m \gset
select pg_temp.lancar(:'vk', 'b30000000004') as vk_c \gset
select public.venda_criar('balcao') as vk2 \gset
select pg_temp.lancar(:'vk2', 'b30000000003', null, 2) as vk2_h \gset

select public.venda_itens_cozinha_marcar(:'vk') as vk_sep1 \gset
select public.venda_itens_cozinha_marcar(:'vk') as vk_sep2 \gset
select pg_temp.como('postgres');
select pg_temp.esperar(
  jsonb_array_length(:'vk_sep1'::jsonb) = 1
  and (:'vk_sep1'::jsonb)->0->>'id' = :'vk_m'
  and ((:'vk_sep1'::jsonb)->0->>'quantidade')::numeric = 3
  and (:'vk_sep1'::jsonb)->0->>'descricao' = 'Monte sua massa'
  and (:'vk_sep1'::jsonb)->0->>'observacoes' = 'sem cebola'
  and (:'vk_sep1'::jsonb)->0->'escolhas' = (select escolhas from public.venda_itens where id = :'vk_m'),
  'cozinha: a primeira chamada devolve só a massa (3, descrição, escolhas e observação); a Coca não é da cozinha');
select pg_temp.esperar(:'vk_sep2'::jsonb = '[]'::jsonb,
                       'cozinha: a segunda chamada devolve vazio (dois aparelhos não imprimem duas vezes)');
select pg_temp.esperar((select cozinha_qtd = quantidade and quantidade = 3 from public.venda_itens where id = :'vk_m'),
                       'cozinha: a linha separada fica com cozinha_qtd = quantidade');
select pg_temp.esperar((select cozinha_qtd = 0 from public.venda_itens where id = :'vk_c'),
                       'cozinha: a linha de categoria fora da cozinha não muda');
select pg_temp.esperar((select cozinha_qtd = 0 from public.venda_itens where id = :'vk2_h'),
                       'cozinha: a linha de outra venda não muda');

-- Depois de separar, mais uma unidade na mesma linha: a próxima chamada separa só essa 1.
select pg_temp.como('caixa1', 'L1');
select public.venda_item_quantidade(:'vk_m', 4);
select public.venda_itens_cozinha_marcar(:'vk') as vk_sep3 \gset
select pg_temp.como('postgres');
select pg_temp.esperar(
  jsonb_array_length(:'vk_sep3'::jsonb) = 1 and ((:'vk_sep3'::jsonb)->0->>'quantidade')::numeric = 1
  and (select cozinha_qtd = 4 from public.venda_itens where id = :'vk_m'),
  'cozinha: aumentar a linha enviada separa só a diferença (1) e marca 4');

-- Baixar a linha enviada e aumentar de novo: o que foi baixado volta a ir para a cozinha
-- (cozinha_qtd acompanha a baixa; sem isso, 4 → 2 → 4 nunca mais iria para a cozinha).
select pg_temp.como('caixa1', 'L1');
select public.venda_item_quantidade(:'vk_m', 2);
select pg_temp.como('postgres');
select pg_temp.esperar((select quantidade = 2 and cozinha_qtd = 2 from public.venda_itens where id = :'vk_m'),
                       'cozinha: baixar a linha enviada para 2 baixa cozinha_qtd para 2');
select pg_temp.como('caixa1', 'L1');
select public.venda_item_quantidade(:'vk_m', 4);
select public.venda_itens_cozinha_marcar(:'vk') as vk_sep5 \gset
select pg_temp.como('postgres');
select pg_temp.esperar(
  jsonb_array_length(:'vk_sep5'::jsonb) = 1 and ((:'vk_sep5'::jsonb)->0->>'quantidade')::numeric = 2
  and (select cozinha_qtd = 4 from public.venda_itens where id = :'vk_m'),
  'cozinha: baixar de 4 para 2 e voltar para 4 separa as 2 de novo e marca 4');
select pg_temp.esperar(
  (select prosecdef from pg_proc where oid = to_regprocedure('public.venda_item_quantidade(uuid, numeric)'))
  and has_function_privilege('authenticated', 'public.venda_item_quantidade(uuid, numeric)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.venda_item_quantidade(uuid, numeric)', 'EXECUTE'),
  'cozinha: venda_item_quantidade continua SECURITY DEFINER, só para authenticated');
-- A trava da venda é FOR NO KEY UPDATE, como o Bloco 2 nas vendas finalizadas: não segura o
-- KEY SHARE da chave estrangeira do gatilho de entregas.
select pg_temp.esperar(
  strpos(pg_get_functiondef('public.venda_itens_cozinha_marcar(uuid)'::regprocedure), 'FOR NO KEY UPDATE') > 0
  and strpos(regexp_replace(pg_get_functiondef('public.venda_itens_cozinha_marcar(uuid)'::regprocedure),
                            'FOR NO KEY UPDATE', '', 'g'), 'vendas WHERE id = _venda FOR UPDATE') = 0,
  'cozinha: venda_itens_cozinha_marcar trava a venda com FOR NO KEY UPDATE');

-- A correção "editar" que baixa uma linha enviada baixa junto o cozinha_qtd: depois do Voltar,
-- aumentar de novo separa a diferença para a cozinha. Total igual (preço da linha sobe), sem motivo.
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('balcao') as vkc \gset
select pg_temp.lancar(:'vkc', 'b30000000001', pg_temp.massa1(), 3) as vkc_m \gset
select public.venda_itens_cozinha_marcar(:'vkc') as vkc_sep1 \gset
select pg_temp.como('postgres');
select sum(subtotal) as vkc_tot from public.venda_itens where venda_id = :'vkc' \gset
select pg_temp.como('caixa1', 'L1');
select public.finalizar_venda(:'vkc', jsonb_build_array(jsonb_build_object('forma', 'pix', 'valor', :'vkc_tot'::numeric)));
select pg_temp.como('postgres');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'vkc', 'editar', '{}') as vkc_tok \gset
select pg_temp.corrigir(:'vkc_tok', jsonb_build_object(
  'itens', jsonb_build_array(
    jsonb_build_object('item_id', :'vkc_m', 'produto_id', pg_temp.b3('b30000000001'), 'quantidade', 1,
                       'preco_unitario', :'vkc_tot'::numeric)),
  'pagamentos', jsonb_build_array(jsonb_build_object('forma', 'pix', 'valor', :'vkc_tot'::numeric)),
  'cliente_id', null, 'desconto', 0, 'taxa_entrega', 0, 'servico', false, 'observacoes', ''),
  'massa de 3 para 1');
select pg_temp.esperar((select quantidade = 1 and cozinha_qtd = 1 from public.venda_itens where id = :'vkc_m'),
                       'cozinha: a correção que baixa a linha enviada de 3 para 1 baixa cozinha_qtd para 1');
select pg_temp.como('caixa1', 'L1');
select public.venda_reabrir_direto(:'vkc');
select public.venda_item_quantidade(:'vkc_m', 3);
select public.venda_itens_cozinha_marcar(:'vkc') as vkc_sep2 \gset
select pg_temp.como('postgres');
select pg_temp.esperar(
  jsonb_array_length(:'vkc_sep1'::jsonb) = 1 and ((:'vkc_sep1'::jsonb)->0->>'quantidade')::numeric = 3
  and jsonb_array_length(:'vkc_sep2'::jsonb) = 1 and ((:'vkc_sep2'::jsonb)->0->>'quantidade')::numeric = 2
  and (select cozinha_qtd = 3 from public.venda_itens where id = :'vkc_m'),
  'cozinha: depois da correção para 1, o Voltar e o aumento para 3 separam as 2 de novo');
-- A venda reaberta não fica pendente (o caixa não fecharia): cancelada pelo gerente.
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'vkc', 'fim do teste da cozinha');
select pg_temp.como('postgres');

-- Loja com a comanda desligada: não separa nem marca nada.
update public.empresa_config set comanda_cozinha = false where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.como('caixa1', 'L1');
select public.venda_itens_cozinha_marcar(:'vk2') as vk_sep4 \gset
select pg_temp.como('postgres');
select pg_temp.esperar(:'vk_sep4'::jsonb = '[]'::jsonb
                       and (select cozinha_qtd = 0 from public.venda_itens where id = :'vk2_h'),
                       'cozinha: loja sem comanda da cozinha não separa nem marca');
update public.empresa_config set comanda_cozinha = true where deposito_id = '00000000-0000-0000-0000-0000000000a1';

-- Cliente não separa.
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_itens_cozinha_marcar(%L)', :'vk'))
                         = 'Você não tem permissão para isso.',
                       'cozinha: clienteA → Você não tem permissão para isso.');

-- Venda cancelada não separa.
select pg_temp.como('caixa1', 'L1');
select public.cancelar_venda(:'vk2', null, null);
select pg_temp.esperar(pg_temp.erro(format('select public.venda_itens_cozinha_marcar(%L)', :'vk2'))
                         is not null,
                       'cozinha: venda cancelada não separa');
select pg_temp.como('postgres');

-- ===================== JUNÇÃO COM O BLOCO 2 =====================
-- A 0068 e a 0069 recriam funções que a revisão final do Bloco 2 mudou (0058, 0062) e que o
-- Bloco 4 mudou (0065). Estas conferências garantem que o corpo final traz as regras deles além
-- das do Bloco 3.
select pg_temp.como('postgres');
select pg_temp.esperar(
  strpos(pg_get_functiondef('public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)'::regprocedure),
         $t$FROM public.clientes WHERE id=NULLIF(_dados->>'cliente_id','')::uuid AND deposito_id=_deposito_id FOR NO KEY UPDATE$t$) >
  strpos(pg_get_functiondef('public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)'::regprocedure),
         'SELECT * INTO s FROM public.caixa_sessoes WHERE id=v.sessao_caixa_id AND deposito_id=_deposito_id FOR UPDATE')
  and strpos(pg_get_functiondef('public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)'::regprocedure),
             'SELECT * INTO s FROM public.caixa_sessoes WHERE id=v.sessao_caixa_id AND deposito_id=_deposito_id FOR UPDATE') > 0,
  'junção: caixa_corrigir_autorizado trava o cliente do fiado depois do caixa (Bloco 2, I1)');
select pg_temp.esperar(
  strpos(pg_get_functiondef('public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)'::regprocedure), 'Item não encontrado nesta venda.') > 0,
  'junção: caixa_corrigir_autorizado mantém o item_id e o retrato do Bloco 3');
select pg_temp.esperar(
  strpos(pg_get_functiondef('public.vincular_pedido_app(uuid,uuid,jsonb)'::regprocedure),
         'taxa_entrega_calculada=round(COALESCE(p.taxa_entrega,0),2)') > 0
  and strpos(pg_get_functiondef('public.vincular_pedido_app(uuid,uuid,jsonb)'::regprocedure), 'v_escolhas') > 0,
  'junção: vincular_pedido_app grava a taxa do pedido como o Bloco 2 e o retrato do Bloco 3');
select pg_temp.esperar(public.cardapio_publico('loja-um') ? 'corDestaque' and public.cardapio_publico('loja-um') ? 'opcoes',
  'junção: cardapio_publico traz corDestaque (Bloco 4) e opcoes (Bloco 3)');
-- Residuais e polimento do Bloco 2 (1d35e57): total menor da venda reaberta, caixa que não fecha
-- com venda reaberta e a correção "editar" que recusa motivo novo sem o responsável.
select pg_temp.esperar(
  strpos(pg_get_functiondef('public.venda_calcular(uuid,jsonb,numeric,numeric,boolean,uuid)'::regprocedure), 'total_menor_que_original') > 0
  and strpos(pg_get_functiondef('public.venda_calcular(uuid,jsonb,numeric,numeric,boolean,uuid)'::regprocedure), $t$'total_original', v_original$t$) > 0
  and strpos(pg_get_functiondef('public.venda_calcular(uuid,jsonb,numeric,numeric,boolean,uuid)'::regprocedure), 'public.venda_baixas_estoque(v.id)') > 0,
  'junção: venda_calcular traz o total menor que o original (Bloco 2) e os avisos pelo retrato (Bloco 3)');
select pg_temp.esperar(
  strpos(pg_get_functiondef('public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)'::regprocedure), 'Esta correção precisa do gerente para o valor') > 0
  and strpos(pg_get_functiondef('public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)'::regprocedure), 'NOT public.sou_responsavel(_operador_id,_deposito_id)') > 0
  and strpos(pg_get_functiondef('public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)'::regprocedure), $t$status='aberta',total_original=v.total$t$) > 0
  and strpos(pg_get_functiondef('public.caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)'::regprocedure), 'jsonb_to_recordset(v_novos)') > 0,
  'junção: caixa_corrigir_autorizado recusa motivo novo sem o responsável e guarda total_original (Bloco 2), com o retrato (Bloco 3)');
select pg_temp.esperar(
  strpos(pg_get_functiondef('public.finalizar_venda(uuid,jsonb,numeric,numeric,boolean,text)'::regprocedure), 'total_minimo') > 0,
  'junção: finalizar_venda prende o código do gerente ao total mínimo (Bloco 2)');
select pg_temp.esperar(
  strpos(pg_get_functiondef('public.fechar_caixa(uuid,numeric,text,text)'::regprocedure), 'Vendas reabertas') > 0
  and strpos(pg_get_functiondef('public.caixa_calcular(uuid)'::regprocedure), 'vendas_reabertas') > 0
  and strpos(pg_get_functiondef('public.venda_reabrir_direto(uuid)'::regprocedure), 'total_original=v.total') > 0
  and strpos(pg_get_functiondef('public.venda_reabrir_direto(uuid)'::regprocedure), 'no login dele') > 0,
  'junção: fechar_caixa, caixa_calcular e o Voltar são os do polimento do Bloco 2');

-- ===================== LEITURA =====================
-- As escolhas chegam a "Meus pedidos" (Task 8): cliente_historico() devolve o retrato de cada item.
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('balcao', '00000000-0000-0000-0000-0000000000e1') as leit_venda \gset
select pg_temp.lancar(:'leit_venda', 'b30000000001', pg_temp.massa1(), 1, null, 'sem cebola') as leit_item \gset
select pg_temp.como('clienteA', 'L1');
select public.cliente_historico() as leit_hist \gset
select pg_temp.como('postgres');
select pg_temp.esperar(
  (select count(*) = 1
     from jsonb_array_elements(:'leit_hist'::jsonb) v, jsonb_array_elements(v->'itens') i
    where v->>'id' = :'leit_venda'
      and jsonb_typeof(i->'escolhas') = 'object'
      and i->'escolhas' = (select escolhas from public.venda_itens where id = :'leit_item')
      and i->>'observacoes' = 'sem cebola'
      and (i->>'preco_unitario')::numeric = 39.90),
  'leitura: cliente_historico() devolve o item da massa com escolhas não nulas, a observação e 39,90');
select pg_temp.esperar(
  (select bool_and(i ? 'escolhas')
     from jsonb_array_elements(:'leit_hist'::jsonb) v, jsonb_array_elements(v->'itens') i),
  'leitura: todo item de cliente_historico() traz a chave escolhas (nula no item sem opções)');
select pg_temp.esperar(
  (select prosecdef from pg_proc where oid = to_regprocedure('public.cliente_historico()'))
  and has_function_privilege('authenticated', 'public.cliente_historico()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.cliente_historico()', 'EXECUTE'),
  'leitura: cliente_historico() continua SECURITY DEFINER, só para authenticated');
select pg_temp.esperar(
  strpos(pg_get_functiondef('public.entregador_minhas_entregas(boolean)'::regprocedure), 'venda_itens') = 0,
  'leitura: entregador_minhas_entregas não devolve itens (os itens do entregador vêm de verPedidoEntregador)');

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
