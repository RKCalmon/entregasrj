-- Cor da loja (0065). Rodar com: bash scripts/db-local/test.sh tests/cor-loja.sql
-- Pré-requisito: o banco já tem a 0065 (ou ela roda antes, na mesma transação).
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

-- true só com SQLSTATE 23514 (check_violation).
create function pg_temp.viola(comando text) returns boolean
language plpgsql as $$
begin
  begin
    execute comando;
    raise exception using errcode = 'T0001', message = 'sem violação';
  exception
    when check_violation then return true;
    when sqlstate 'T0001' then return false;
  end;
end $$;

-- 1. sem cor gravada, o cardápio público traz a chave com null
select pg_temp.como('anon');
select pg_temp.esperar(public.cardapio_publico('loja-um') ? 'corDestaque'
                       and jsonb_typeof(public.cardapio_publico('loja-um') -> 'corDestaque') = 'null',
                       'cardapio_publico traz corDestaque nulo por padrão');

-- 2. cor gravada aparece no cardápio
select pg_temp.como('postgres');
update public.empresa_config set cor_destaque = '#2D6A3E' where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.como('anon');
select pg_temp.esperar(public.cardapio_publico('loja-um') ->> 'corDestaque' = '#2D6A3E',
                       'cardapio_publico devolve a cor gravada');

-- 3. gerente da L1 grava a cor da L1
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$update public.empresa_config set cor_destaque = '#B8321F' where deposito_id = '00000000-0000-0000-0000-0000000000a1'$q$) = 1,
                       'gerente grava a cor da própria loja');

-- 4. gerente da L1 não grava a da L2
select pg_temp.esperar(pg_temp.afeta($q$update public.empresa_config set cor_destaque = '#B8321F' where deposito_id = '00000000-0000-0000-0000-0000000000a2'$q$) <= 0,
                       'gerente não grava a cor de outra loja');

-- 5. caixa não grava
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$update public.empresa_config set cor_destaque = '#B8321F' where deposito_id = '00000000-0000-0000-0000-0000000000a1'$q$) <= 0,
                       'caixa não grava a cor');

-- 6. anon não grava
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.afeta($q$update public.empresa_config set cor_destaque = '#B8321F' where deposito_id = '00000000-0000-0000-0000-0000000000a1'$q$) <= 0,
                       'anon não grava a cor');

-- 7. a restrição recusa valores fora do formato
select pg_temp.como('postgres');
select pg_temp.esperar(pg_temp.viola($q$update public.empresa_config set cor_destaque = '#fff' where deposito_id = '00000000-0000-0000-0000-0000000000a1'$q$), 'CHECK recusa #fff');
select pg_temp.esperar(pg_temp.viola($q$update public.empresa_config set cor_destaque = 'red' where deposito_id = '00000000-0000-0000-0000-0000000000a1'$q$), 'CHECK recusa red');
select pg_temp.esperar(pg_temp.viola($q$update public.empresa_config set cor_destaque = '#b8321f' where deposito_id = '00000000-0000-0000-0000-0000000000a1'$q$), 'CHECK recusa minúsculas');
select pg_temp.esperar(pg_temp.viola($q$update public.empresa_config set cor_destaque = '#B8321F;}' where deposito_id = '00000000-0000-0000-0000-0000000000a1'$q$), 'CHECK recusa injeção de CSS');

-- 8. privilégio de coluna
select pg_temp.esperar(has_column_privilege('authenticated', 'public.empresa_config', 'cor_destaque', 'SELECT'), 'authenticated lê cor_destaque');
select pg_temp.esperar(not has_column_privilege('anon', 'public.empresa_config', 'cor_destaque', 'SELECT'), 'anon não lê cor_destaque direto');

-- 9. função
select pg_temp.esperar(has_function_privilege('anon', 'public.cardapio_publico(text)', 'EXECUTE'), 'anon executa cardapio_publico');
select pg_temp.esperar(has_function_privilege('authenticated', 'public.cardapio_publico(text)', 'EXECUTE'), 'authenticated executa cardapio_publico');

-- 10. a gravação do gerente foi auditada (o update da asserção 3 foi desfeito por afeta,
-- então grava de novo, como gerente, e confere a auditoria)
select pg_temp.como('gerente1', 'L1');
update public.empresa_config set cor_destaque = '#1D6FB8' where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.como('postgres');
select pg_temp.esperar(exists (select 1 from public.auditoria
                                where entidade = 'empresa_config'
                                  and deposito_id = '00000000-0000-0000-0000-0000000000a1'
                                  and detalhes::text like '%cor_destaque%'),
                       'a troca da cor foi auditada');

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
