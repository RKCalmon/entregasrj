-- Ordem das categorias (0072). Rodar com: bash scripts/db-local/test.sh tests/ordem-categorias.sql
-- Pré-requisito: o banco tem a 0072 e o seed (L1 = ...a1 com Massas, Pizzas, Lanches e Bebidas do Bloco 3).
alter default privileges for role postgres grant execute on functions to public;

create function pg_temp.pessoa(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' || case p
    when 'gerente1' then 'b2' when 'caixa1' then 'b3' end)::uuid
$$;

create function pg_temp.como(p text, loja text default null) returns void
language plpgsql as $$
declare v_loja uuid;
begin
  execute 'reset role';
  if loja is not null then
    v_loja := ('00000000-0000-0000-0000-0000000000a' || right(loja, 1))::uuid;
    update public.profiles set deposito_ativo_id = v_loja where id = pg_temp.pessoa(p);
    if not found then
      raise exception 'como(%, %): perfil não encontrado', p, loja;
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

create temp table _falhas (rotulo text);
grant all on _falhas to public;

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

-- A mensagem do erro do comando (null = não deu erro).
create function pg_temp.erro(comando text) returns text
language plpgsql as $$
begin
  execute comando;
  return null;
exception when others then
  return sqlerrm;
end $$;

-- Os nomes das categorias da loja, na ordem gravada.
create function pg_temp.nomes(loja text) returns text
language sql security definer as $$
  select string_agg(nome, ',' order by ordem, nome)
    from public.categorias
   where deposito_id = ('00000000-0000-0000-0000-0000000000a' || right(loja, 1))::uuid
$$;

create function pg_temp.ordens(loja text) returns text
language sql security definer as $$
  select string_agg(nome || '=' || ordem, ',' order by ordem, nome)
    from public.categorias
   where deposito_id = ('00000000-0000-0000-0000-0000000000a' || right(loja, 1))::uuid
$$;

-- 1. a coluna existe e é obrigatória
select pg_temp.como('postgres');
select pg_temp.esperar(exists (select 1 from information_schema.columns
                                where table_schema = 'public' and table_name = 'categorias'
                                  and column_name = 'ordem' and is_nullable = 'NO' and data_type = 'integer'),
                       'categorias.ordem existe, int e not null');

-- 2. backfill: na ordem do cardápio de hoje (Promoção primeiro, depois alfabética), com folga de 10,
--    loja por loja, só nas linhas sem ordem (L1 fica como está).
insert into public.categorias (id, deposito_id, nome, prefixo) values
  ('00000000-0000-0000-0000-c70000000001', '00000000-0000-0000-0000-0000000000a2', 'Pizzas',   51);
select pg_temp.esperar((select ordem from public.categorias where id = '00000000-0000-0000-0000-c70000000001') = 10,
                       'primeira categoria de uma loja sem categorias fica com 10');
insert into public.categorias (id, deposito_id, nome, prefixo) values
  ('00000000-0000-0000-0000-c70000000002', '00000000-0000-0000-0000-0000000000a2', 'bebidas',  52),
  ('00000000-0000-0000-0000-c70000000003', '00000000-0000-0000-0000-0000000000a2', 'Promoção', 53),
  ('00000000-0000-0000-0000-c70000000004', '00000000-0000-0000-0000-0000000000a2', 'Açaí',     54);
create temp table _l1_antes as select id, ordem from public.categorias where deposito_id = '00000000-0000-0000-0000-0000000000a1';
alter table public.categorias alter column ordem drop not null;
update public.categorias set ordem = null where deposito_id = '00000000-0000-0000-0000-0000000000a2';
select public.categorias_preencher_ordem();
select pg_temp.esperar(pg_temp.ordens('L2') = 'Promoção=10,Açaí=20,bebidas=30,Pizzas=40',
                       'backfill da L2: Promoção, depois alfabética, de 10 em 10 (' || pg_temp.ordens('L2') || ')');
select pg_temp.esperar(not exists (select 1 from public.categorias c join _l1_antes a using (id) where c.ordem <> a.ordem),
                       'backfill não mexe em quem já tem ordem (L1)');
select pg_temp.esperar(public.categorias_preencher_ordem() = 0, 'backfill repetido não muda nada');
alter table public.categorias alter column ordem set not null;

-- 3. categoria nova vai para o fim da própria loja (max + 10), isolada por loja
insert into public.categorias (id, deposito_id, nome, prefixo) values
  ('00000000-0000-0000-0000-c70000000005', '00000000-0000-0000-0000-0000000000a2', 'Abacaxi', 55);
select pg_temp.esperar((select ordem from public.categorias where id = '00000000-0000-0000-0000-c70000000005') = 50,
                       'nova categoria na L2 vai para max(L2) + 10 = 50');
update public.categorias set ordem = 900 where id = '00000000-0000-0000-0000-c70000000001';
insert into public.categorias (id, deposito_id, nome, prefixo) values
  ('00000000-0000-0000-0000-c70000000006', '00000000-0000-0000-0000-0000000000a1', 'Sobremesas', 56);
select pg_temp.esperar((select ordem from public.categorias where id = '00000000-0000-0000-0000-c70000000006')
                         = (select max(ordem) from _l1_antes) + 10,
                       'nova categoria na L1 ignora a ordem 900 da L2 (max(L1) + 10)');
insert into public.categorias (id, deposito_id, nome, prefixo, ordem) values
  ('00000000-0000-0000-0000-c70000000008', '00000000-0000-0000-0000-0000000000a2', 'Fixa', 58, 5);
select pg_temp.esperar((select ordem from public.categorias where id = '00000000-0000-0000-0000-c70000000008') = 5,
                       'ordem informada no insert é mantida');
delete from public.categorias where id = '00000000-0000-0000-0000-c70000000008';

-- 4. mover: gerente da L1 troca com a vizinha, de forma atômica
update public.categorias set ordem = 10 where id = '00000000-0000-0000-0000-b30000000011'; -- Massas
update public.categorias set ordem = 20 where id = '00000000-0000-0000-0000-b30000000012'; -- Pizzas
update public.categorias set ordem = 30 where id = '00000000-0000-0000-0000-b30000000013'; -- Lanches
update public.categorias set ordem = 40 where id = '00000000-0000-0000-0000-b30000000014'; -- Bebidas
update public.categorias set ordem = 50 where id = '00000000-0000-0000-0000-c70000000006'; -- Sobremesas
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(public.categoria_mover('00000000-0000-0000-0000-b30000000012', true),
                       'gerente sobe Pizzas');
select pg_temp.esperar(pg_temp.nomes('L1') = 'Pizzas,Massas,Lanches,Bebidas,Sobremesas',
                       'Pizzas trocou com Massas (' || pg_temp.nomes('L1') || ')');
select pg_temp.esperar(public.categoria_mover('00000000-0000-0000-0000-b30000000013', false),
                       'gerente desce Lanches');
select pg_temp.esperar(pg_temp.nomes('L1') = 'Pizzas,Massas,Bebidas,Lanches,Sobremesas',
                       'Lanches trocou com Bebidas (' || pg_temp.nomes('L1') || ')');
select pg_temp.esperar(public.categoria_mover('00000000-0000-0000-0000-b30000000012', true) = false,
                       'subir a primeira não faz nada');
select pg_temp.esperar(public.categoria_mover('00000000-0000-0000-0000-c70000000006', false) = false,
                       'descer a última não faz nada');
select pg_temp.esperar(pg_temp.nomes('L1') = 'Pizzas,Massas,Bebidas,Lanches,Sobremesas',
                       'nas pontas a ordem fica igual');

-- 5. empate de ordem (dado legado): o mover desempata por nome e renumera de 10 em 10
select pg_temp.como('postgres');
update public.categorias set ordem = 10 where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.como('gerente1', 'L1');
-- empatadas, a ordem visível é por nome: Bebidas, Lanches, Massas, Pizzas, Sobremesas
select pg_temp.esperar(public.categoria_mover('00000000-0000-0000-0000-b30000000011', true),
                       'gerente sobe Massas com empate');
select pg_temp.esperar(pg_temp.ordens('L1') = 'Bebidas=10,Massas=20,Lanches=30,Pizzas=40,Sobremesas=50',
                       'empate desfeito por nome e Massas trocou com Lanches (' || pg_temp.ordens('L1') || ')');

-- 6. quem não pode
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.erro($q$select public.categoria_mover('00000000-0000-0000-0000-b30000000012', true)$q$) is not null,
                       'caixa não move categoria');
select pg_temp.esperar(pg_temp.erro($q$update public.categorias set ordem = 1 where id = '00000000-0000-0000-0000-b30000000012'$q$) is not null,
                       'caixa não muda a ordem por update direto');
select pg_temp.esperar(pg_temp.erro($q$update public.categorias set nome = 'Pizzas' where id = '00000000-0000-0000-0000-b30000000012'$q$) is null,
                       'caixa segue editando o resto da categoria');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.erro($q$update public.categorias set ordem = ordem where id = '00000000-0000-0000-0000-b30000000012'$q$) is null,
                       'gerente pode gravar a ordem direto');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.erro($q$select public.categoria_mover('00000000-0000-0000-0000-c70000000002', true)$q$) is not null,
                       'gerente da L1 não move categoria da L2');
select pg_temp.esperar(pg_temp.nomes('L2') = 'Promoção,Açaí,bebidas,Abacaxi,Pizzas',
                       'a L2 ficou como estava (' || pg_temp.nomes('L2') || ')');
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.erro($q$select public.categoria_mover('00000000-0000-0000-0000-b30000000012', true)$q$) is not null,
                       'anon não move categoria');

-- 7. privilégios
select pg_temp.como('postgres');
select pg_temp.esperar(has_function_privilege('authenticated', 'public.categoria_mover(uuid, boolean)', 'EXECUTE'),
                       'authenticated executa categoria_mover');
select pg_temp.esperar(not has_function_privilege('anon', 'public.categoria_mover(uuid, boolean)', 'EXECUTE'),
                       'anon não executa categoria_mover');
select pg_temp.esperar(not has_function_privilege('authenticated', 'public.categorias_preencher_ordem()', 'EXECUTE'),
                       'authenticated não executa categorias_preencher_ordem');
select pg_temp.esperar(not has_function_privilege('authenticated', 'public.tg_categorias_ordem()', 'EXECUTE'),
                       'authenticated não executa tg_categorias_ordem');
select pg_temp.esperar(not has_function_privilege('authenticated', 'public.tg_categorias_ordem_gerente()', 'EXECUTE'),
                       'authenticated não executa tg_categorias_ordem_gerente');

-- 8. o cardápio público segue a ordem: Bebidas no topo vem primeiro; no fim, depois das outras
update public.categorias set ordem = 1 where id = '00000000-0000-0000-0000-b30000000014';
select pg_temp.como('anon');
select pg_temp.esperar(public.cardapio_publico('loja-um') -> 'produtos' -> 0 ->> 'categoria' = 'Bebidas',
                       'cardápio começa pela categoria de menor ordem');
select pg_temp.esperar((public.cardapio_publico('loja-um') -> 'produtos' -> 0 ->> 'categoriaOrdem')::int = 1,
                       'cardápio traz categoriaOrdem');
select pg_temp.como('postgres');
update public.categorias set ordem = 999 where id = '00000000-0000-0000-0000-b30000000014';
select pg_temp.como('anon');
select pg_temp.esperar((select p ->> 'categoria' from jsonb_array_elements(public.cardapio_publico('loja-um') -> 'produtos') with ordinality t(p, n)
                         where p ->> 'categoriaId' is not null order by n desc limit 1) = 'Bebidas',
                       'categoria de maior ordem fica no fim do cardápio');

-- ===================== FIM =====================
select pg_temp.como('postgres');
do $$
declare n int; lista text;
begin
  select count(*), string_agg(rotulo, E'\n  - ') into n, lista from _falhas;
  if n > 0 then
    raise exception E'% asserção(ões) falharam:\n  - %', n, lista;
  end if;
end $$;
