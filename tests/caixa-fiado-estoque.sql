-- Bloco 2 (caixa, fiado e estoque): base de testes. Rodar com:
--   bash scripts/db-local/test.sh tests/caixa-fiado-estoque.sql
-- Passa em toda task. As seções entram nas tasks seguintes, ANTES do bloco FIM.
-- As asserções de gravação direta ficam em tests/caixa-fiado-estoque-gravacao-direta.sql,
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
                                  acao text, motivos text[]) returns text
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
  return v_token;
end $$;

-- ===================== DADOS DO BLOCO 2 (todos na L1; desfeitos no ROLLBACK) =====================
select pg_temp.como('postgres');
-- A sessão f1 do seed é fechada direto: cada seção abre o próprio caixa.
update public.caixa_sessoes set status = 'fechada', fechado_em = now()
 where id = '00000000-0000-0000-0000-0000000000f1';
insert into public.produtos (id, codigo, descricao, preco_venda, preco_loja, preco_custo, estoque_atual, deposito_id) values
  ('00000000-0000-0000-0000-0000000000d3', 'B2CERV', 'Cerveja', 8.00, 0, 4, 50, '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d4', 'B2REFR', 'Refri',   6.00, 7.00, 3,  3, '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d5', 'B2PORC', 'Porção', 35.00, 0, 15, 20, '00000000-0000-0000-0000-0000000000a1');

-- ===================== AUTORIZAÇÃO (Task 2) =====================
-- Vendas abertas da L1 só para esta seção: b201 (a autorizada) e b202 (a "outra venda").
select pg_temp.como('postgres');
insert into public.vendas (id, tipo, status, deposito_id) values
  ('00000000-0000-0000-0000-00000000b201', 'balcao', 'aberta', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-00000000b202', 'balcao', 'aberta', '00000000-0000-0000-0000-0000000000a1');
insert into public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id) values
  ('00000000-0000-0000-0000-00000000b201', '00000000-0000-0000-0000-0000000000d3', 2, 8, '00000000-0000-0000-0000-0000000000a1');

-- Responsáveis por nível (admin/gerente) ou Master, nunca pelo nome do cargo.
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(
  (select array_agg(id) from public.caixa_responsaveis('00000000-0000-0000-0000-0000000000a1'))
    @> array[pg_temp.pessoa('admin1'), pg_temp.pessoa('gerente1')],
  'autorização: caixa_responsaveis(L1) lista admin1 e gerente1');
select pg_temp.esperar(
  not exists (select 1 from public.caixa_responsaveis('00000000-0000-0000-0000-0000000000a1')
               where id = pg_temp.pessoa('caixa1')),
  'autorização: caixa_responsaveis(L1) não lista caixa1');
select pg_temp.esperar(
  not exists (select 1 from public.caixa_responsaveis('00000000-0000-0000-0000-0000000000a1')
               where id = pg_temp.pessoa('caixa2')),
  'autorização: caixa_responsaveis(L1) não lista gente de outra loja');
select pg_temp.como('postgres');
-- O nome do cargo não decide: um "Gerente" de nível equipe não é responsável.
select pg_temp.esperar(
  pg_temp.afeta($q$update public.cargos set nivel = 'equipe'
                    where deposito_id = '00000000-0000-0000-0000-0000000000a1' and nome = 'Gerente'$q$) = 1,
  'autorização: cargo Gerente da L1 existe (controle)');
select pg_temp.esperar(public.sou_responsavel(pg_temp.pessoa('gerente1'), '00000000-0000-0000-0000-0000000000a1'),
  'autorização: gerente1 é responsável na L1');
select pg_temp.esperar(public.sou_responsavel(pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1'),
  'autorização: admin1 é responsável na L1');
select pg_temp.esperar(public.sou_responsavel(pg_temp.pessoa('master'), '00000000-0000-0000-0000-0000000000a2'),
  'autorização: Master é responsável em qualquer loja');
select pg_temp.esperar(not public.sou_responsavel(pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1'),
  'autorização: caixa1 não é responsável');
select pg_temp.esperar(not public.sou_responsavel(pg_temp.pessoa('gerente1'), '00000000-0000-0000-0000-0000000000a2'),
  'autorização: gerente1 não é responsável na L2');
select pg_temp.esperar(not public.sou_responsavel(null, '00000000-0000-0000-0000-0000000000a1'),
  'autorização: usuário nulo não é responsável');
select pg_temp.esperar(pg_temp.erro($q$do $d$ begin
    update public.cargos set nivel = 'equipe' where deposito_id = '00000000-0000-0000-0000-0000000000a1' and nome = 'Gerente';
    if public.sou_responsavel('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1') then
      raise exception 'cargo Gerente de nível equipe ainda é responsável';
    end if;
  end $d$$q$) is null,
  'autorização: o nível, não o nome do cargo, decide o responsável');

-- Sem motivo não precisa de autorização.
select pg_temp.esperar(public.autorizacao_consumir(null, pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1',
  'venda', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{}') is null,
  'autorização: sem motivo devolve NULL');
-- Operador da equipe sem código.
select pg_temp.esperar(pg_temp.erro($q$select public.autorizacao_consumir(null, '00000000-0000-0000-0000-0000000000b3',
    '00000000-0000-0000-0000-0000000000a1', 'venda', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')$q$)
  like 'Esta operação precisa de autorização do gerente: Desconto acima do limite.',
  'autorização: caixa1 sem código recebe a mensagem com o motivo');
select pg_temp.esperar(pg_temp.erro($q$select public.autorizacao_consumir(null, '00000000-0000-0000-0000-0000000000b3',
    '00000000-0000-0000-0000-0000000000a1', 'venda', '00000000-0000-0000-0000-00000000b201', 'finalizar',
    '{fiado_acima_limite,desconto_acima_limite}')$q$)
  = 'Esta operação precisa de autorização do gerente: Desconto acima do limite, Fiado acima do limite.',
  'autorização: vários motivos aparecem separados por vírgula');
-- Gerente e Master não precisam de código.
select pg_temp.esperar(public.autorizacao_consumir(null, pg_temp.pessoa('gerente1'), '00000000-0000-0000-0000-0000000000a1',
  'venda', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}') = pg_temp.pessoa('gerente1'),
  'autorização: gerente1 como operador devolve gerente1');
select pg_temp.esperar(public.autorizacao_consumir(null, pg_temp.pessoa('master'), '00000000-0000-0000-0000-0000000000a1',
  'venda', '00000000-0000-0000-0000-00000000b201', 'cancelar', '{cancelamento}') = pg_temp.pessoa('master'),
  'autorização: Master como operador devolve o Master');

-- Código de uso único.
create temp table _tok (nome text primary key, token text);
insert into _tok values
  ('ok',     pg_temp.autorizar('caixa1', 'gerente1', 'venda', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')),
  ('canc',   pg_temp.autorizar('caixa1', 'gerente1', 'venda', '00000000-0000-0000-0000-00000000b201', 'cancelar', '{cancelamento}')),
  ('outra',  pg_temp.autorizar('caixa1', 'gerente1', 'venda', '00000000-0000-0000-0000-00000000b202', 'finalizar', '{desconto_acima_limite}')),
  ('mudou',  pg_temp.autorizar('caixa1', 'gerente1', 'venda', '00000000-0000-0000-0000-00000000b201', 'cancelar', '{cancelamento}')),
  ('acao',   pg_temp.autorizar('caixa1', 'gerente1', 'venda', '00000000-0000-0000-0000-00000000b201', 'cancelar', '{cancelamento}')),
  ('oper',   pg_temp.autorizar('caixa2', 'gerente1', 'venda', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')),
  ('vencido',pg_temp.autorizar('caixa1', 'gerente1', 'venda', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')),
  ('naoresp',pg_temp.autorizar('caixa1', 'caixa1',   'venda', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')),
  ('varios', pg_temp.autorizar('caixa1', 'admin1',   'venda', '00000000-0000-0000-0000-00000000b201', 'finalizar',
                               '{desconto_acima_limite,taxa_entrega_reduzida,fiado_acima_limite}'));
update public.caixa_autorizacoes set expira_em = now() - interval '1 second'
 where token_hash = encode(extensions.digest((select token from _tok where nome = 'vencido'), 'sha256'), 'hex');

create function pg_temp.consumir(tok text, operador text, registro uuid, acao text, motivos text[]) returns text
language sql as $$
  select pg_temp.erro(format('select public.autorizacao_consumir(%L, %L, %L, %L, %L, %L, %L)',
    (select token from _tok where nome = tok), pg_temp.pessoa(operador), '00000000-0000-0000-0000-0000000000a1',
    'venda', registro, acao, motivos))
$$;

select pg_temp.esperar(public.autorizacao_consumir((select token from _tok where nome = 'ok'), pg_temp.pessoa('caixa1'),
  '00000000-0000-0000-0000-0000000000a1', 'venda', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')
  = pg_temp.pessoa('gerente1'),
  'autorização: o código vale na primeira vez e devolve o gerente');
select pg_temp.esperar(pg_temp.consumir('ok', 'caixa1', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')
  like 'Autorização inválida ou expirada%',
  'autorização: o código não vale uma segunda vez');
select pg_temp.esperar(exists (select 1 from public.caixa_autorizacoes
   where token_hash = encode(extensions.digest((select token from _tok where nome = 'ok'), 'sha256'), 'hex') and usado_em is not null),
  'autorização: o uso grava usado_em');
select pg_temp.esperar(exists (select 1 from public.auditoria
   where acao = 'autorizacao_gerente' and entidade = 'venda'
     and registro_id = '00000000-0000-0000-0000-00000000b201'
     and deposito_id = '00000000-0000-0000-0000-0000000000a1'
     and user_id = pg_temp.pessoa('caixa1')
     and detalhes->>'acao' = 'finalizar'
     and detalhes->'motivos' = '["desconto_acima_limite"]'::jsonb
     and (detalhes->>'responsavel_id')::uuid = pg_temp.pessoa('gerente1')),
  'autorização: o uso fica na auditoria (autorizacao_gerente)');
select pg_temp.esperar(pg_temp.consumir('canc', 'caixa1', '00000000-0000-0000-0000-00000000b201', 'cancelar', '{fiado_acima_limite}')
  like 'Autorização inválida ou expirada%',
  'autorização: código de cancelamento não cobre fiado acima do limite');
select pg_temp.esperar(pg_temp.consumir('outra', 'caixa1', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')
  like 'Autorização inválida ou expirada%',
  'autorização: código de outra venda não vale');
select pg_temp.esperar(pg_temp.consumir('acao', 'caixa1', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{cancelamento}')
  like 'Autorização inválida ou expirada%',
  'autorização: código de cancelar não vale para finalizar');
select pg_temp.esperar(pg_temp.consumir('oper', 'caixa1', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')
  like 'Autorização inválida ou expirada%',
  'autorização: código de outro operador não vale');
select pg_temp.esperar(pg_temp.consumir('vencido', 'caixa1', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')
  like 'Autorização inválida ou expirada%',
  'autorização: código vencido não vale');
select pg_temp.esperar(pg_temp.consumir('naoresp', 'caixa1', '00000000-0000-0000-0000-00000000b201', 'finalizar', '{desconto_acima_limite}')
  like 'Autorização inválida ou expirada%',
  'autorização: código dado por quem não é responsável não vale');
-- Um código só cobre todos os motivos daquela venda (e qualquer subconjunto deles).
select pg_temp.esperar(pg_temp.consumir('varios', 'caixa1', '00000000-0000-0000-0000-00000000b201', 'finalizar',
    '{fiado_acima_limite,desconto_acima_limite}') is null,
  'autorização: um código cobre vários motivos da mesma venda');
-- Venda alterada depois do código: a versão não bate.
insert into public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id) values
  ('00000000-0000-0000-0000-00000000b201', '00000000-0000-0000-0000-0000000000d4', 1, 6, '00000000-0000-0000-0000-0000000000a1');
select pg_temp.esperar(pg_temp.consumir('mudou', 'caixa1', '00000000-0000-0000-0000-00000000b201', 'cancelar', '{cancelamento}')
  like 'Autorização inválida ou expirada%',
  'autorização: venda alterada depois do código invalida o código');
-- Motivo fora da lista é recusado pela tabela.
select pg_temp.esperar(pg_temp.erro($q$update public.caixa_autorizacoes set motivos = '{outro}'$q$) is not null,
  'autorização: motivos fora da lista são recusados');
-- Versão da sessão de caixa.
select pg_temp.esperar(public.caixa_registro_versao('sessao', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a1')
  = (select md5(to_jsonb(s)::text) from public.caixa_sessoes s where s.id = '00000000-0000-0000-0000-0000000000f1'),
  'autorização: caixa_registro_versao(sessao) é o md5 da sessão');
select pg_temp.esperar(public.caixa_registro_versao('sessao', '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a2') is null,
  'autorização: caixa_registro_versao(sessao) não vê sessão de outra loja');
select pg_temp.esperar((select desconto_limite_pct from public.empresa_config
                         where deposito_id = '00000000-0000-0000-0000-0000000000a1') = 10,
  'autorização: limite de desconto padrão é 10%');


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
