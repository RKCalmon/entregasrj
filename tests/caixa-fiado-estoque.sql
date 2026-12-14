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
-- A correção de caixa (editar/excluir/reabrir) não aceita código de finalizar/cancelar/fechar
-- nem código com motivos; o código recusado continua sem uso.
insert into _tok values
  ('corr_canc', pg_temp.autorizar('caixa1', 'gerente1', 'venda', '00000000-0000-0000-0000-000000000a12', 'cancelar', '{cancelamento}')),
  ('corr_mot',  pg_temp.autorizar('caixa1', 'gerente1', 'venda', '00000000-0000-0000-0000-000000000a12', 'excluir', '{cancelamento}'));
create function pg_temp.corrigir(tok text) returns text language sql as $$
  select pg_temp.erro(format('select public.caixa_corrigir_autorizado(%L, %L, %L, null, %L)',
    encode(extensions.digest((select token from _tok where nome = tok), 'sha256'), 'hex'),
    pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1', 'Teste de código errado'))
$$;
select pg_temp.esperar(pg_temp.corrigir('corr_canc') = 'Autorização inválida ou expirada. Solicite uma nova autorização.',
  'autorização: caixa_corrigir_autorizado recusa código de cancelar');
select pg_temp.esperar(pg_temp.corrigir('corr_mot') = 'Autorização inválida ou expirada. Solicite uma nova autorização.',
  'autorização: caixa_corrigir_autorizado recusa código com motivos');
select pg_temp.esperar(not exists (select 1 from public.caixa_autorizacoes a join _tok t on a.token_hash = encode(extensions.digest(t.token, 'sha256'), 'hex')
                                    where t.nome in ('corr_canc', 'corr_mot') and a.usado_em is not null),
  'autorização: código recusado pela correção continua sem uso');


-- ===================== VENDA ABERTA (Task 3) =====================
-- Venda aberta só por função; o preço vem do produto, decidido pelo banco.
select pg_temp.como('postgres');
-- SQLSTATE do erro do comando (NULL sem erro); o efeito nunca persiste.
create function pg_temp.sqlstate(comando text) returns text
language plpgsql as $$
declare st text;
begin
  begin
    execute comando;
    raise exception using errcode = 'T0001', message = 'sem erro';
  exception
    when sqlstate 'T0001' then return null;
    when others then get stacked diagnostics st = returned_sqlstate; return st;
  end;
end $$;
select id as va_ped from public.pedidos_app where deposito_id = '00000000-0000-0000-0000-0000000000a1' limit 1 \gset

select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(0) as va_caixa \gset
select public.venda_criar('balcao') as va_v \gset
select pg_temp.esperar((select sessao_caixa_id from public.vendas where id = :'va_v') = :'va_caixa'::uuid,
  'venda aberta: venda_criar(balcao) entra no caixa aberto');
select pg_temp.esperar((select status = 'aberta' and tipo = 'balcao' and vendedor_id = pg_temp.pessoa('caixa1')
                               and deposito_id = '00000000-0000-0000-0000-0000000000a1'
                          from public.vendas where id = :'va_v'),
  'venda aberta: venda_criar grava aberta, balcão, vendedor e loja ativa');
select public.venda_criar('mesa', null, 7) as va_mesa \gset
select pg_temp.esperar((select mesa_numero from public.vendas where id = :'va_mesa') = 7,
  'venda aberta: venda_criar(mesa) grava o número da mesa');
select pg_temp.esperar(pg_temp.erro($q$select public.venda_criar('entrega', null, null, -1)$q$) = 'Taxa de entrega inválida.',
  'venda aberta: taxa de entrega negativa é recusada');
select pg_temp.esperar(pg_temp.erro($q$select public.venda_criar('balcao', '00000000-0000-0000-0000-0000000000e6')$q$) is not null,
  'venda aberta: venda_criar recusa cliente de outra loja');

-- Itens: preço de loja, soma na mesma linha, linha nova quando o preço muda.
select public.venda_item_adicionar(:'va_v', '00000000-0000-0000-0000-0000000000d4', 'loja') as va_i7 \gset
select pg_temp.esperar((select preco_unitario = 7 and quantidade = 1 from public.venda_itens where id = :'va_i7'),
  'venda aberta: item no modo loja grava preco_loja (7)');
select pg_temp.esperar(public.venda_item_adicionar(:'va_v', '00000000-0000-0000-0000-0000000000d4', 'loja') = :'va_i7'::uuid,
  'venda aberta: repetir o item devolve a mesma linha');
select pg_temp.esperar((select quantidade from public.venda_itens where id = :'va_i7') = 2,
  'venda aberta: repetir o item soma quantidade = 2');
select pg_temp.como('postgres');
update public.produtos set preco_loja = 9 where id = '00000000-0000-0000-0000-0000000000d4';
select pg_temp.como('caixa1', 'L1');
select public.venda_item_adicionar(:'va_v', '00000000-0000-0000-0000-0000000000d4', 'loja') as va_i9 \gset
select pg_temp.esperar(:'va_i9'::uuid <> :'va_i7'::uuid
    and (select preco_unitario = 9 and quantidade = 1 from public.venda_itens where id = :'va_i9'),
  'venda aberta: preço novo do produto cria linha nova a 9');
select pg_temp.esperar((select preco_unitario = 7 and quantidade = 2 from public.venda_itens where id = :'va_i7'),
  'venda aberta: a linha a 7 continua como estava');
select public.venda_item_adicionar(:'va_v', '00000000-0000-0000-0000-0000000000d4') as va_i6 \gset
select pg_temp.esperar((select preco_unitario from public.venda_itens where id = :'va_i6') = 6,
  'venda aberta: modo padrão (deposito) usa preco_venda (6)');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_adicionar(%L, %L, %L)', :'va_v',
    '00000000-0000-0000-0000-0000000000d4', 'outro')) is not null,
  'venda aberta: modo de preço fora da lista é recusado');

-- Quantidade e remoção.
select public.venda_item_quantidade(:'va_i7', 5);
select pg_temp.esperar((select quantidade from public.venda_itens where id = :'va_i7') = 5,
  'venda aberta: venda_item_quantidade muda a quantidade');
select public.venda_item_quantidade(:'va_i9', 0);
select pg_temp.esperar(not exists (select 1 from public.venda_itens where id = :'va_i9'),
  'venda aberta: quantidade 0 apaga a linha');
select public.venda_item_remover(:'va_i6');
select pg_temp.esperar(not exists (select 1 from public.venda_itens where id = :'va_i6'),
  'venda aberta: venda_item_remover apaga a linha');
select pg_temp.esperar((select count(*) from public.venda_itens where venda_id = :'va_v') = 1,
  'venda aberta: sobra só a linha a 7');

-- Cliente e observação; nenhuma outra chave.
select pg_temp.esperar(pg_temp.erro(format($q$select public.venda_atualizar(%L, '{"total":0}')$q$, :'va_v')) = 'Campo não permitido.',
  'venda aberta: venda_atualizar recusa outra chave (Campo não permitido.)');
select public.venda_atualizar(:'va_v', '{"cliente_id":"00000000-0000-0000-0000-0000000000e1","observacoes":"sem cebola"}');
select pg_temp.esperar((select cliente_id = '00000000-0000-0000-0000-0000000000e1' and observacoes = 'sem cebola'
                          from public.vendas where id = :'va_v'),
  'venda aberta: venda_atualizar grava cliente e observação');
select pg_temp.esperar(pg_temp.erro(format($q$select public.venda_atualizar(%L, '{"cliente_id":"00000000-0000-0000-0000-0000000000e6"}')$q$, :'va_v'))
    = 'Cliente não encontrado neste estabelecimento.',
  'venda aberta: venda_atualizar recusa cliente de outra loja');
select public.venda_atualizar(:'va_v', '{"cliente_id":null}');
select pg_temp.esperar((select cliente_id is null and observacoes = 'sem cebola' from public.vendas where id = :'va_v'),
  'venda aberta: cliente_id nulo tira o cliente e mantém a observação');

-- Produto de outra loja ou inativo.
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_adicionar(%L, %L)', :'va_v', '00000000-0000-0000-0000-0000000000d2'))
    = 'Produto não encontrado neste estabelecimento.',
  'venda aberta: produto de outra loja é recusado');
select pg_temp.como('postgres');
update public.produtos set ativo = false where id = '00000000-0000-0000-0000-0000000000d5';
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_adicionar(%L, %L)', :'va_v', '00000000-0000-0000-0000-0000000000d5'))
    = 'Produto não encontrado neste estabelecimento.',
  'venda aberta: produto inativo é recusado');
select pg_temp.como('postgres');
update public.produtos set ativo = true where id = '00000000-0000-0000-0000-0000000000d5';

-- Venda que não está aberta.
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.erro($q$select public.venda_item_adicionar('00000000-0000-0000-0000-000000000a11', '00000000-0000-0000-0000-0000000000d4')$q$)
    = 'A venda já foi finalizada ou cancelada.',
  'venda aberta: venda finalizada não recebe item');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_quantidade(%L, 1)',
    (select id from public.venda_itens where venda_id = '00000000-0000-0000-0000-000000000a11' limit 1)))
    = 'A venda já foi finalizada ou cancelada.',
  'venda aberta: item de venda finalizada não muda');

-- Outra loja e quem não é da equipe.
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_adicionar(%L, %L)', :'va_v', '00000000-0000-0000-0000-0000000000d2')) is not null,
  'venda aberta: caixa2 (L2) não lança item na venda da L1');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_quantidade(%L, 9)', :'va_i7')) is not null,
  'venda aberta: caixa2 (L2) não muda item da L1');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_descartar_rascunho(%L)', :'va_mesa')) is not null,
  'venda aberta: caixa2 (L2) não descarta rascunho da L1');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro($q$select public.venda_criar('balcao')$q$) = 'Você não tem permissão para isso.',
  'venda aberta: clienteA não cria venda');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_item_adicionar(%L, %L)', :'va_v', '00000000-0000-0000-0000-0000000000d4'))
    = 'Você não tem permissão para isso.',
  'venda aberta: clienteA não lança item');
select pg_temp.como('postgres');
select pg_temp.esperar((select quantidade from public.venda_itens where id = :'va_i7') = 5,
  'venda aberta: as tentativas recusadas não mudaram o item');

-- Rascunho: só a venda vazia some; a entrega pendente cai junto.
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(public.venda_descartar_rascunho(:'va_mesa'), 'venda aberta: descartar venda vazia devolve true');
select pg_temp.esperar(not exists (select 1 from public.vendas where id = :'va_mesa'), 'venda aberta: a venda vazia some');
select pg_temp.esperar(not public.venda_descartar_rascunho(:'va_v'), 'venda aberta: descartar venda com item devolve false');
select pg_temp.esperar(exists (select 1 from public.vendas where id = :'va_v'), 'venda aberta: a venda com item continua');
select public.venda_criar('entrega') as va_rasc \gset
insert into public.entregas (venda_id, destinatario, logradouro, deposito_id)
  values (:'va_rasc', 'Fulano', 'Rua A', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.esperar(public.venda_descartar_rascunho(:'va_rasc'), 'venda aberta: descartar entrega vazia devolve true');
select pg_temp.esperar(not exists (select 1 from public.entregas where venda_id = :'va_rasc'),
  'venda aberta: a entrega pendente cai junto com o rascunho');

-- Pedido do app: agora SECURITY DEFINER, com a conferência de equipe e loja.
select pg_temp.como('postgres');
update public.pedidos_app set itens = '[{"produto_id":"00000000-0000-0000-0000-0000000000d1","quantidade":1,"preco":10}]'
 where id = :'va_ped';
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('entrega') as va_ent \gset
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro(format($q$select public.vincular_pedido_app(%L, %L, '{}')$q$, :'va_ped', :'va_ent'))
    = 'Você não tem permissão para isso.',
  'venda aberta: clienteA não atende pedido do app');
select pg_temp.esperar(pg_temp.sqlstate(format($q$select public.vincular_pedido_app(%L, %L, '{}')$q$, :'va_ped', :'va_ent')) = '42501',
  'venda aberta: clienteA no pedido do app recebe 42501');
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.sqlstate(format($q$select public.vincular_pedido_app(%L, %L, '{}')$q$, :'va_ped', :'va_ent')) = '42501',
  'venda aberta: caixa2 (L2) não atende pedido da L1 (42501)');
select pg_temp.como('postgres');
select pg_temp.esperar((select status = 'pendente' and venda_id is null from public.pedidos_app where id = :'va_ped')
    and not exists (select 1 from public.venda_itens where venda_id = :'va_ent')
    and not exists (select 1 from public.entregas where venda_id = :'va_ent'),
  'venda aberta: as tentativas recusadas não gravaram nada');
select pg_temp.como('caixa1', 'L1');
select public.vincular_pedido_app(:'va_ped', :'va_ent', '{"logradouro":"Rua do Pedido"}') as va_entrega \gset
select pg_temp.esperar((select status = 'convertido' and venda_id = :'va_ent'::uuid from public.pedidos_app where id = :'va_ped')
    and (select count(*) from public.venda_itens where venda_id = :'va_ent') = 1
    and (select venda_id from public.entregas where id = :'va_entrega') = :'va_ent'::uuid,
  'venda aberta: vincular_pedido_app continua convertendo o pedido');
select pg_temp.esperar((select v.taxa_calculada_em is not null and v.taxa_entrega_calculada is not null
                               and v.taxa_entrega_calculada = p.taxa_entrega and v.taxa_entrega = p.taxa_entrega
                          from public.vendas v join public.pedidos_app p on p.venda_id = v.id where v.id = :'va_ent'),
  'venda aberta: pedido do app fica com a taxa que o cliente viu como taxa calculada');

-- Taxa calculada: só o servidor grava.
select pg_temp.esperar(pg_temp.erro(format('select public.venda_gravar_taxa_calculada(%L, 8)', :'va_ent'))
    = 'permission denied for function venda_gravar_taxa_calculada',
  'venda aberta: caixa1 não chama venda_gravar_taxa_calculada');
select pg_temp.esperar(pg_temp.sqlstate(format('select public.venda_gravar_taxa_calculada(%L, 8)', :'va_ent')) = '42501',
  'venda aberta: venda_gravar_taxa_calculada recusa authenticated com 42501');
select pg_temp.como('postgres');
select public.venda_gravar_taxa_calculada(:'va_ent', 8);
select pg_temp.esperar((select taxa_entrega_calculada = 8 and taxa_calculada_em is not null from public.vendas where id = :'va_ent'),
  'venda aberta: como postgres, grava a taxa calculada 8');
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('entrega') as va_ent2 \gset
select pg_temp.como('postgres');
select public.venda_gravar_taxa_calculada(:'va_ent2', 7, false);
select pg_temp.esperar((select taxa_entrega = 7 and taxa_entrega_calculada is null and taxa_calculada_em is not null
                          from public.vendas where id = :'va_ent2'),
  'venda aberta: sem geocodificação, a taxa 7 é só sugerida (taxa_entrega 7, calculada nula)');
select public.venda_gravar_taxa_calculada(:'va_ent2', 9);
select pg_temp.esperar((select taxa_entrega = 7 and taxa_entrega_calculada = 9 from public.vendas where id = :'va_ent2'),
  'venda aberta: taxa_entrega já preenchida não é sobrescrita pelo cálculo');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_gravar_taxa_calculada(%L, -1)', :'va_ent2')) = 'Taxa de entrega inválida.',
  'venda aberta: venda_gravar_taxa_calculada recusa taxa negativa');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_gravar_taxa_calculada(%L, 5)', :'va_v')) is not null,
  'venda aberta: venda_gravar_taxa_calculada recusa venda que não é de entrega');

-- Endereço novo exige cálculo novo.
update public.entregas set logradouro = 'Rua Nova' where venda_id = :'va_ent';
select pg_temp.esperar((select taxa_entrega_calculada is null and taxa_calculada_em is null from public.vendas where id = :'va_ent'),
  'venda aberta: mudar o endereço da entrega zera a taxa calculada');

-- Limpeza: as vendas desta seção saem e o caixa fecha, para as próximas seções abrirem o seu.
select pg_temp.como('postgres');
delete from public.vendas where id in (:'va_v', :'va_ent', :'va_ent2');
update public.produtos set preco_loja = 7 where id = '00000000-0000-0000-0000-0000000000d4';
update public.caixa_sessoes set status = 'fechada', fechado_em = now() where id = :'va_caixa';


-- ===================== FINALIZAR (Task 4) =====================
-- Pagamento dividido e finalizar numa transação só. Como caixa1 na L1, caixa aberto com 100.
-- Toda venda de entrega criada neste arquivo chama, como postgres, venda_gravar_taxa_calculada
-- antes de finalizar.
select pg_temp.como('postgres');
\set cerv '00000000-0000-0000-0000-0000000000d3'
\set refr '00000000-0000-0000-0000-0000000000d4'
\set porc '00000000-0000-0000-0000-0000000000d5'
\set arre '00000000-0000-0000-0000-0000000000d6'
\set cliA '00000000-0000-0000-0000-0000000000e1'
\set cliB '00000000-0000-0000-0000-0000000000e2'
-- Produto de 33,35 para o arredondamento da taxa de serviço.
insert into public.produtos (id, codigo, descricao, preco_venda, preco_loja, preco_custo, estoque_atual, deposito_id) values
  (:'arre', 'B2ARRE', 'Prato 33,35', 33.35, 0, 10, 10, '00000000-0000-0000-0000-0000000000a1');

-- Motivos devolvidos (jsonb) como text[].
create function pg_temp.motivos(r jsonb) returns text[] language sql as $$
  select coalesce(array(select jsonb_array_elements_text(r->'motivos') order by 1), '{}')
$$;
-- Cria a venda aberta na loja ativa (persona atual) com os itens [[produto, quantidade], ...].
create function pg_temp.venda(tipo text, itens jsonb, cliente uuid default null) returns uuid
language plpgsql as $$
declare v uuid; x jsonb;
begin
  v := public.venda_criar(tipo, cliente);
  for x in select value from jsonb_array_elements(itens) loop
    perform public.venda_item_adicionar(v, (x->>0)::uuid, 'deposito', (x->>1)::numeric);
  end loop;
  return v;
end $$;
-- 2 Cerveja + 1 Porção = 51,00.
create function pg_temp.itens51() returns jsonb language sql as $$
  select '[["00000000-0000-0000-0000-0000000000d3", 2], ["00000000-0000-0000-0000-0000000000d5", 1]]'::jsonb
$$;
-- 3 Cerveja + 1 Porção + 1 Refri = 65,00.
create function pg_temp.itens65() returns jsonb language sql as $$
  select '[["00000000-0000-0000-0000-0000000000d3", 3], ["00000000-0000-0000-0000-0000000000d5", 1],
           ["00000000-0000-0000-0000-0000000000d4", 1]]'::jsonb
$$;

select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(100) as fz_s1 \gset

-- Balcão dividido: pix 20 + dinheiro 31 (recebido 50).
select pg_temp.venda('balcao', pg_temp.itens51()) as fz_b \gset
select public.finalizar_venda(:'fz_b', '[{"forma":"pix","valor":20},{"forma":"dinheiro","valor":31,"recebido":50}]') as fz_rb \gset
select pg_temp.esperar((:'fz_rb'::jsonb->>'total')::numeric = 51.00 and (:'fz_rb'::jsonb->>'troco')::numeric = 19.00
    and (:'fz_rb'::jsonb->>'venda_id')::uuid = :'fz_b'::uuid,
  'finalizar: balcão dividido devolve total 51,00 e troco 19,00');
select pg_temp.esperar((select status = 'finalizada' and forma_pagamento = 'misto' and valor_recebido = 50
                               and subtotal = 51 and total = 51 and sessao_caixa_id = :'fz_s1'::uuid and finalizada_em is not null
                          from public.vendas where id = :'fz_b'),
  'finalizar: venda dividida fica misto, recebido 50, no caixa aberto');
select pg_temp.esperar((select count(*) from public.venda_pagamentos where venda_id = :'fz_b') = 2,
  'finalizar: 2 linhas em venda_pagamentos');
select pg_temp.esperar((select array_agg(forma || ':' || valor order by forma) from public.caixa_movimentos
                         where venda_id = :'fz_b' and tipo = 'venda') = '{dinheiro:31.00,pix:20.00}',
  'finalizar: 2 movimentos de venda no caixa (pix 20, dinheiro 31)');
select pg_temp.esperar((select bool_and(m.venda_pagamento_id = p.id and m.sessao_id = :'fz_s1'::uuid and not m.na_rua)
                          from public.caixa_movimentos m join public.venda_pagamentos p on p.id = m.venda_pagamento_id
                         where m.venda_id = :'fz_b'),
  'finalizar: cada movimento liga ao seu pagamento, no caixa aberto e fora da rua');
select pg_temp.esperar((select valor_recebido from public.venda_pagamentos where venda_id = :'fz_b' and forma = 'dinheiro') = 50,
  'finalizar: a parte em dinheiro guarda o recebido 50');
select pg_temp.esperar((select estoque_atual from public.produtos where id = :'cerv') = 48,
  'finalizar: estoque da Cerveja baixa para 48');
select pg_temp.esperar((select count(*) from public.estoque_movimentos
                         where venda_id = :'fz_b' and produto_id = :'cerv' and motivo = 'venda' and tipo = 'saida' and quantidade = 2) = 1,
  'finalizar: 1 estoque_movimentos da Cerveja com motivo venda');
select pg_temp.esperar(pg_temp.conta('venda_pagamentos', format('venda_id = %L', :'fz_b')) = 2,
  'finalizar: caixa1 lê os pagamentos da loja ativa');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'fz_b', '[{"forma":"pix","valor":51}]'))
    = 'Venda já finalizada ou cancelada.',
  'finalizar: finalizar de novo a mesma venda é recusado');
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.conta('venda_pagamentos', format('venda_id = %L', :'fz_b')) = 0,
  'finalizar: caixa2 (L2) não lê pagamentos da L1');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.conta('venda_pagamentos') = 0, 'finalizar: clienteA não lê venda_pagamentos');
select pg_temp.como('caixa1', 'L1');

-- Mesa com 10%: 65,00 + 6,50 = 71,50, dividido por 3.
select pg_temp.venda('mesa', pg_temp.itens65()) as fz_m \gset
select public.venda_conferir_finalizacao(:'fz_m', '[]', 0, 0, true) as fz_cm \gset
select pg_temp.esperar((:'fz_cm'::jsonb->>'subtotal')::numeric = 65 and (:'fz_cm'::jsonb->>'taxa_servico')::numeric = 6.50
    and (:'fz_cm'::jsonb->>'total')::numeric = 71.50 and (:'fz_cm'::jsonb->>'falta')::numeric = 71.50
    and (:'fz_cm'::jsonb->>'pago')::numeric = 0 and pg_temp.motivos(:'fz_cm'::jsonb) = '{}'
    and :'fz_cm'::jsonb->'fiado' = 'null'::jsonb,
  'finalizar: conferir a mesa com 10% devolve taxa 6,50, total 71,50 e falta 71,50');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, 0, true)', :'fz_m',
    '[{"forma":"pix","valor":23.83},{"forma":"debito","valor":23.83},{"forma":"credito","valor":23.83}]'))
    = 'A soma dos pagamentos (R$ 71,49) não bate com o total (R$ 71,50).',
  'finalizar: soma 71,49 é recusada com os dois valores');
select public.finalizar_venda(:'fz_m', '[{"forma":"pix","valor":23.83},{"forma":"debito","valor":23.83},{"forma":"credito","valor":23.84}]',
                              0, 0, true) as fz_rm \gset
select pg_temp.esperar((:'fz_rm'::jsonb->>'total')::numeric = 71.50 and (:'fz_rm'::jsonb->>'troco')::numeric = 0,
  'finalizar: mesa dividida por 3 (23,83 + 23,83 + 23,84) é aceita');
select pg_temp.esperar((select taxa_servico = 6.50 and total = 71.50 and forma_pagamento = 'misto' and valor_recebido is null
                          from public.vendas where id = :'fz_m'),
  'finalizar: a mesa grava taxa 6,50 e total 71,50 (o total inclui a taxa)');
select pg_temp.esperar((select sum(valor) from public.caixa_movimentos where venda_id = :'fz_m' and tipo = 'venda') = 71.50,
  'finalizar: o caixa recebe 71,50 da mesa');

-- Arredondamento: 33,35 com serviço = 3,335 → 3,34.
select pg_temp.venda('mesa', format('[["%s", 1]]', :'arre')::jsonb) as fz_a \gset
select pg_temp.esperar((public.venda_conferir_finalizacao(:'fz_a', '[]', 0, 0, true)->>'taxa_servico')::numeric = 3.34,
  'finalizar: taxa de serviço de 33,35 arredonda para 3,34');
select pg_temp.esperar((public.venda_conferir_finalizacao(:'fz_a', '[]', 0, 0, false)->>'taxa_servico')::numeric = 0,
  'finalizar: sem cobrar serviço a taxa é 0');
select pg_temp.venda('balcao', pg_temp.itens51()) as fz_b2 \gset
select pg_temp.esperar((public.venda_conferir_finalizacao(:'fz_b2', '[]', 0, 0, true)->>'taxa_servico')::numeric = 0,
  'finalizar: balcão não cobra serviço');

-- Validações dos valores.
select pg_temp.venda('balcao', pg_temp.itens51()) as fz_d \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, -1)', :'fz_d', '[{"forma":"pix","valor":52}]'))
    = 'O desconto não pode ser negativo.',
  'finalizar: desconto -1 é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 51)', :'fz_d', '[{"forma":"pix","valor":1}]'))
    = 'O desconto precisa ser menor que o subtotal.',
  'finalizar: desconto igual ao subtotal é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_conferir_finalizacao(%L, %L)', :'fz_d', '[{"forma":"cheque","valor":51}]'))
    = 'Forma de pagamento inválida.',
  'finalizar: forma fora da lista é recusada');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_conferir_finalizacao(%L, %L)', :'fz_d', '[{"valor":51}]'))
    = 'Forma de pagamento inválida.',
  'finalizar: parte sem a chave forma é recusada');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_conferir_finalizacao(%L, %L)', :'fz_d', '[{"forma":"pix","valor":0}]'))
    = 'Valor de pagamento inválido.',
  'finalizar: parte de valor 0 é recusada');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_conferir_finalizacao(%L, %L)', :'fz_d', '[{"forma":"pix","valor":"51"}]'))
    = 'Valor de pagamento inválido.',
  'finalizar: valor em texto é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_conferir_finalizacao(%L, %L)', :'fz_d', '[{"forma":"pix","valor":51,"recebido":60}]'))
    = 'Valor recebido só vale para dinheiro e não pode ser menor que a parte.',
  'finalizar: recebido no pix é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_conferir_finalizacao(%L, %L)', :'fz_d', '[{"forma":"dinheiro","valor":51,"recebido":50}]'))
    = 'Valor recebido só vale para dinheiro e não pode ser menor que a parte.',
  'finalizar: recebido menor que a parte é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_conferir_finalizacao(%L, %L, 0, 5)', :'fz_d', '[]'))
    = 'Taxa de entrega inválida.',
  'finalizar: taxa de entrega fora da venda de entrega é recusada');
select public.venda_criar('balcao') as fz_vazia \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'fz_vazia', '[{"forma":"pix","valor":1}]'))
    = 'Venda sem itens.',
  'finalizar: venda sem itens é recusada');
select pg_temp.esperar(jsonb_array_length(public.venda_conferir_finalizacao(:'fz_d', '[{"forma":"pix","valor":20}]')->'avisos_estoque') = 0
    and (public.venda_conferir_finalizacao(:'fz_d', '[{"forma":"pix","valor":20}]')->>'falta')::numeric = 31,
  'finalizar: conferir devolve a falta (31) e nenhum aviso de estoque');
select pg_temp.venda('balcao', format('[["%s", 5]]', :'refr')::jsonb) as fz_e \gset
select pg_temp.esperar((select x->>'produto_id' = :'refr' and (x->>'pedido')::numeric = 5
                               and (x->>'estoque')::numeric = (select estoque_atual from public.produtos where id = :'refr')
                          from jsonb_array_elements(public.venda_conferir_finalizacao(:'fz_e', '[]')->'avisos_estoque') x),
  'finalizar: pedido acima do estoque aparece em avisos_estoque (sem bloquear)');

-- Limite de desconto: 6 em 51 (limite 5,10).
select public.venda_conferir_finalizacao(:'fz_d', '[{"forma":"pix","valor":45}]', 6) as fz_cd \gset
select pg_temp.esperar(pg_temp.motivos(:'fz_cd'::jsonb) = '{desconto_acima_limite}'
    and (:'fz_cd'::jsonb->>'limite_desconto')::numeric = 5.10 and (:'fz_cd'::jsonb->>'desconto_efetivo')::numeric = 6
    and (:'fz_cd'::jsonb->>'falta')::numeric = 0,
  'finalizar: desconto 6 em 51 pede desconto_acima_limite (limite 5,10)');
select pg_temp.esperar(pg_temp.motivos(public.venda_conferir_finalizacao(:'fz_d', '[{"forma":"pix","valor":45.90}]', 5.10)) = '{}',
  'finalizar: desconto igual ao limite não pede autorização');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 6)', :'fz_d', '[{"forma":"pix","valor":45}]'))
    = 'Esta operação precisa de autorização do gerente: Desconto acima do limite.',
  'finalizar: caixa1 sem código não dá desconto acima do limite');
-- O código fica preso ao valor autorizado (desconto 6).
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'fz_d', 'finalizar', '{desconto_acima_limite}') as fz_tok0 \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 6, 0, false, %L)', :'fz_d', '[{"forma":"pix","valor":45}]', :'fz_tok0'))
    = 'A autorização do gerente não cobre este valor.',
  'finalizar: código de desconto sem o valor autorizado é recusado');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'fz_d', 'finalizar', '{desconto_acima_limite}', '{"desconto":6}') as fz_tok \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 7, 0, false, %L)', :'fz_d', '[{"forma":"pix","valor":44}]', :'fz_tok'))
    = 'A autorização do gerente não cobre este valor.',
  'finalizar: código para desconto 6 não vale para desconto 7');
select pg_temp.esperar((public.finalizar_venda(:'fz_d', '[{"forma":"pix","valor":45}]', 6, 0, false, :'fz_tok')->>'total')::numeric = 45,
  'finalizar: com o código do gerente o desconto 6 passa');
select pg_temp.esperar((select desconto = 6 and total = 45 from public.vendas where id = :'fz_d'),
  'finalizar: a venda grava desconto 6 e total 45');
select pg_temp.como('gerente1', 'L1');
select pg_temp.venda('balcao', pg_temp.itens51()) as fz_g \gset
select pg_temp.esperar(pg_temp.motivos(public.venda_conferir_finalizacao(:'fz_g', '[{"forma":"pix","valor":45}]', 6)) = '{}',
  'finalizar: gerente1 não tem limite de desconto (sem motivo)');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 6)', :'fz_g', '[{"forma":"pix","valor":45}]')) is null,
  'finalizar: gerente1 dá desconto 6 sem código');
select pg_temp.como('caixa1', 'L1');

-- Taxa de entrega reduzida conta como desconto.
select pg_temp.venda('entrega', pg_temp.itens51()) as fz_t \gset
select pg_temp.como('postgres');
select public.venda_gravar_taxa_calculada(:'fz_t', 8);
select pg_temp.como('caixa1', 'L1');
select public.venda_conferir_finalizacao(:'fz_t', '[{"forma":"pix","valor":53}]', 0, 2) as fz_ct \gset
select pg_temp.esperar(pg_temp.motivos(:'fz_ct'::jsonb) = '{taxa_entrega_reduzida}'
    and (:'fz_ct'::jsonb->>'desconto_efetivo')::numeric = 6 and (:'fz_ct'::jsonb->>'total')::numeric = 53,
  'finalizar: baixar a taxa calculada de 8 para 2 pede taxa_entrega_reduzida');
select pg_temp.esperar(pg_temp.motivos(public.venda_conferir_finalizacao(:'fz_t', '[]', 0, 8)) = '{}',
  'finalizar: taxa igual à calculada não pede autorização');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, -1)', :'fz_t', '[{"forma":"pix","valor":50}]'))
    = 'Taxa de entrega inválida.',
  'finalizar: taxa de entrega negativa é recusada');
-- O código fica preso à taxa autorizada (baixar para 2, não menos).
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'fz_t', 'finalizar', '{taxa_entrega_reduzida}', '{"taxa_entrega":2}') as fz_tokt \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, 1, false, %L)', :'fz_t', '[{"forma":"pix","valor":52}]', :'fz_tokt'))
    = 'A autorização do gerente não cobre este valor.',
  'finalizar: código para taxa 2 não vale para taxa 1');
select pg_temp.esperar((public.finalizar_venda(:'fz_t', '[{"forma":"pix","valor":53}]', 0, 2, false, :'fz_tokt')->>'total')::numeric = 53,
  'finalizar: código para taxa 2 vale para a taxa 2');
-- Taxa com taxa_calculada_em preenchido e taxa calculada nula: nada para comparar.
select pg_temp.venda('entrega', pg_temp.itens51()) as fz_app \gset
select pg_temp.como('postgres');
update public.vendas set taxa_entrega = 8, taxa_entrega_calculada = null, taxa_calculada_em = now() where id = :'fz_app';
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.motivos(public.venda_conferir_finalizacao(:'fz_app', '[]', 0, 2)) = '{}',
  'finalizar: taxa calculada nula não pede autorização');
select pg_temp.venda('entrega', pg_temp.itens51()) as fz_sug \gset
select pg_temp.como('postgres');
select public.venda_gravar_taxa_calculada(:'fz_sug', 7, false);
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.motivos(public.venda_conferir_finalizacao(:'fz_sug', '[]', 0, 2)) = '{}',
  'finalizar: taxa só sugerida (sem geocodificação) não pede autorização');
-- Entrega da equipe sem cálculo da taxa.
select pg_temp.venda('entrega', pg_temp.itens51()) as fz_sem \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'fz_sem', '[{"forma":"pix","valor":51}]'))
    = 'Calcule a taxa de entrega do endereço antes de finalizar.',
  'finalizar: entrega sem taxa calculada é recusada');

-- Fiado: clienteA com limite 50 e saldo 10 do seed.
select pg_temp.como('postgres');
update public.clientes set limite_fiado = 50 where id = :'cliA';
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('balcao', pg_temp.itens51(), :'cliA') as fz_f \gset
select public.venda_conferir_finalizacao(:'fz_f', '[{"forma":"fiado","valor":43},{"forma":"pix","valor":8}]') as fz_cf \gset
select pg_temp.esperar('fiado_acima_limite' = any(pg_temp.motivos(:'fz_cf'::jsonb))
    and (:'fz_cf'::jsonb->'fiado'->>'saldo')::numeric = 10 and (:'fz_cf'::jsonb->'fiado'->>'limite')::numeric = 50
    and (:'fz_cf'::jsonb->'fiado'->>'depois')::numeric = 53,
  'finalizar: fiado 43 com saldo 10 e limite 50 pede fiado_acima_limite (depois 53)');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'fz_f', '[{"forma":"fiado","valor":43},{"forma":"pix","valor":8}]'))
    = 'Esta operação precisa de autorização do gerente: Fiado acima do limite.',
  'finalizar: fiado acima do limite sem código é recusado');
-- O código fica preso ao saldo devedor que o gerente viu (53): sem o valor, ou com mais fiado, é recusado.
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'fz_f', 'finalizar', '{fiado_acima_limite}') as fz_tokf0 \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, 0, false, %L)', :'fz_f',
                                           '[{"forma":"fiado","valor":43},{"forma":"pix","valor":8}]', :'fz_tokf0'))
    = 'A autorização do gerente não cobre este valor.',
  'finalizar: código de fiado sem o valor autorizado é recusado');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'fz_f', 'finalizar', '{fiado_acima_limite}', '{"fiado":53}') as fz_tokf \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, 0, false, %L)', :'fz_f',
                                           '[{"forma":"fiado","valor":51}]', :'fz_tokf'))
    = 'A autorização do gerente não cobre este valor.',
  'finalizar: código para o cliente devendo 53 não vale com o pix passado para o fiado (61)');
select public.finalizar_venda(:'fz_f', '[{"forma":"fiado","valor":43},{"forma":"pix","valor":8}]', 0, 0, false, :'fz_tokf');
select pg_temp.esperar((select count(*) from public.cliente_lancamentos
                         where venda_id = :'fz_f' and cliente_id = :'cliA' and tipo = 'debito' and valor = 43) = 1,
  'finalizar: com o código, um débito de fiado 43 ligado à venda');
select pg_temp.esperar((select array_agg(forma || ':' || valor) from public.caixa_movimentos where venda_id = :'fz_f') = '{pix:8.00}',
  'finalizar: a parte fiado não entra no caixa; só o pix 8');
select pg_temp.esperar((select count(*) from public.venda_pagamentos where venda_id = :'fz_f' and forma = 'fiado' and valor = 43) = 1,
  'finalizar: a parte fiado fica em venda_pagamentos');
select pg_temp.como('postgres');
select pg_temp.esperar(public.cliente_saldo_fiado(:'cliA') = 53, 'finalizar: cliente_saldo_fiado(clienteA) = 53');
select pg_temp.esperar(not has_function_privilege('authenticated', 'public.cliente_saldo_fiado(uuid)', 'EXECUTE'),
  'finalizar: cliente_saldo_fiado é interna');
-- clienteB sem autorização de fiado, e fiado sem cliente.
select pg_temp.como('postgres');
update public.clientes set pode_comprar_fiado = false where id = :'cliB';
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('balcao', pg_temp.itens51(), :'cliB') as fz_fb \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'fz_fb', '[{"forma":"fiado","valor":51}]'))
    = 'Fiado exige cliente autorizado.',
  'finalizar: fiado para clienteB sem autorização é recusado');
select pg_temp.venda('balcao', pg_temp.itens51()) as fz_fs \gset
select pg_temp.esperar(pg_temp.erro(format('select public.venda_conferir_finalizacao(%L, %L)', :'fz_fs', '[{"forma":"fiado","valor":51}]'))
    = 'Fiado exige cliente autorizado.',
  'finalizar: fiado sem cliente é recusado');
-- limite_fiado = 0: sem limite.
select pg_temp.como('postgres');
update public.clientes set limite_fiado = 0 where id = :'cliA';
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('balcao', pg_temp.itens51(), :'cliA') as fz_f0 \gset
select public.venda_conferir_finalizacao(:'fz_f0', '[{"forma":"fiado","valor":51}]') as fz_cf0 \gset
select pg_temp.esperar(pg_temp.motivos(:'fz_cf0'::jsonb) = '{}' and (:'fz_cf0'::jsonb->'fiado'->>'depois')::numeric = 104,
  'finalizar: limite_fiado 0 não pede autorização (qualquer valor)');
-- Mesa no fiado com 10%: o débito é o total, já com a taxa.
select pg_temp.venda('mesa', pg_temp.itens65(), :'cliA') as fz_fm \gset
select public.finalizar_venda(:'fz_fm', '[{"forma":"fiado","valor":71.50}]', 0, 0, true);
select pg_temp.esperar((select l.valor = v.total and v.total = 71.50 and v.forma_pagamento = 'fiado'
                          from public.cliente_lancamentos l join public.vendas v on v.id = l.venda_id
                         where l.venda_id = :'fz_fm' and l.tipo = 'debito'),
  'finalizar: mesa no fiado lança o débito de 71,50 (com a taxa de serviço)');

-- Permissões.
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'fz_fs', '[{"forma":"pix","valor":51}]'))
    = 'Você não tem permissão para isso.',
  'finalizar: clienteA não finaliza venda');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_conferir_finalizacao(%L, %L)', :'fz_fs', '[]'))
    = 'Você não tem permissão para isso.',
  'finalizar: clienteA não confere venda');
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'fz_fs', '[{"forma":"pix","valor":51}]')) is not null,
  'finalizar: caixa2 (L2) não finaliza venda da L1');
select pg_temp.como('postgres');
select pg_temp.esperar((select status from public.vendas where id = :'fz_fs') = 'aberta',
  'finalizar: as tentativas recusadas deixam a venda aberta');

-- Comanda do caixa anterior vai para o caixa atual; sem caixa não finaliza.
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('mesa', pg_temp.itens51()) as fz_cmd \gset
select pg_temp.esperar((select sessao_caixa_id from public.vendas where id = :'fz_cmd') = :'fz_s1'::uuid,
  'finalizar: (fixture) a comanda nasce no caixa S1');
select pg_temp.como('postgres');
update public.caixa_sessoes set status = 'fechada', fechado_em = now() where id = :'fz_s1';
select count(*) as fz_mov_s1 from public.caixa_movimentos where sessao_id = :'fz_s1' \gset
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'fz_cmd', '[{"forma":"pix","valor":51}]'))
    = 'Abra o caixa antes de finalizar a venda.',
  'finalizar: sem caixa aberto a venda não finaliza');
select public.abrir_caixa(100) as fz_s2 \gset
select public.finalizar_venda(:'fz_cmd', '[{"forma":"pix","valor":51}]');
select pg_temp.esperar((select sessao_caixa_id from public.vendas where id = :'fz_cmd') = :'fz_s2'::uuid,
  'finalizar: comanda do caixa anterior vai para o caixa atual');
select pg_temp.esperar((select count(*) from public.caixa_movimentos where sessao_id = :'fz_s1') = :fz_mov_s1
    and (select count(*) from public.caixa_movimentos where venda_id = :'fz_cmd' and sessao_id = :'fz_s2') = 1,
  'finalizar: o caixa anterior não ganha movimento; o atual recebe a venda');

-- Entrega na rua: dinheiro de entrega pendente fica na_rua.
select pg_temp.venda('entrega', pg_temp.itens51()) as fz_rua \gset
insert into public.entregas (venda_id, destinatario, logradouro, status, deposito_id)
  values (:'fz_rua', 'Fulano', 'Rua A', 'pendente', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.como('postgres');
select public.venda_gravar_taxa_calculada(:'fz_rua', 5);
select pg_temp.esperar(public.venda_dinheiro_na_rua(:'fz_rua'), 'finalizar: venda_dinheiro_na_rua com entrega pendente');
select pg_temp.esperar(not public.venda_dinheiro_na_rua(:'fz_b'), 'finalizar: venda_dinheiro_na_rua é falso no balcão');
select pg_temp.como('caixa1', 'L1');
select public.finalizar_venda(:'fz_rua', '[{"forma":"dinheiro","valor":56,"recebido":60}]', 0, 5) as fz_rr \gset
select pg_temp.esperar((:'fz_rr'::jsonb->>'troco')::numeric = 4
    and (select na_rua and forma = 'dinheiro' and valor = 56 from public.caixa_movimentos where venda_id = :'fz_rua' and tipo = 'venda'),
  'finalizar: entrega pendente paga em dinheiro fica na_rua');
select pg_temp.como('postgres');
update public.entregas set status = 'entregue', entregue_em = now() where venda_id = :'fz_rua';
select pg_temp.esperar(not public.venda_dinheiro_na_rua(:'fz_rua'), 'finalizar: entregue não está mais na rua');

-- Dados antigos e o backfill.
select pg_temp.esperar((select count(*) from public.venda_pagamentos
                         where venda_id = '00000000-0000-0000-0000-000000000a11' and forma = 'fiado' and valor = 10) = 1
    and (select count(*) from public.venda_pagamentos where venda_id = '00000000-0000-0000-0000-000000000a11') = 1,
  'finalizar: a venda a11 do seed ganhou 1 venda_pagamentos fiado de 10');
select pg_temp.esperar((public.bloco2_migrar_pagamentos()->>'venda_pagamentos')::int = 0
    and (select count(*) from public.venda_pagamentos where venda_id = '00000000-0000-0000-0000-000000000a11') = 1,
  'finalizar: rodar o backfill de novo não duplica');
select pg_temp.esperar(pg_temp.erro($q$do $d$ begin
    insert into public.vendas (tipo, status, subtotal, total, forma_pagamento, finalizada_em, deposito_id)
      values ('balcao', 'finalizada', 10, 10, 'cheque', now(), '00000000-0000-0000-0000-0000000000a1');
    perform public.bloco2_migrar_pagamentos();
  end $d$$q$) = 'Forma de pagamento desconhecida: cheque',
  'finalizar: backfill para com forma desconhecida');
select pg_temp.esperar(pg_temp.erro($q$do $d$ declare v uuid; s uuid; m uuid; r jsonb; begin
    select id into s from public.caixa_sessoes where deposito_id = '00000000-0000-0000-0000-0000000000a1' and status = 'aberta';
    insert into public.vendas (tipo, status, subtotal, total, taxa_servico, forma_pagamento, valor_recebido, sessao_caixa_id, finalizada_em, deposito_id)
      values ('mesa', 'finalizada', 65, 65, 6.50, 'dinheiro', 80, s, now(), '00000000-0000-0000-0000-0000000000a1') returning id into v;
    insert into public.caixa_movimentos (sessao_id, tipo, valor, venda_id, deposito_id)
      values (s, 'venda', 71.50, v, '00000000-0000-0000-0000-0000000000a1') returning id into m;
    r := public.bloco2_migrar_pagamentos();
    if (select total from public.vendas where id = v) <> 71.50 then raise exception 'total sem a taxa: %', r; end if;
    if (select valor from public._bloco2_antes where tabela = 'vendas' and id = v and coluna = 'total') <> 65 then
      raise exception '_bloco2_antes não guardou 65'; end if;
    if (select count(*) from public.venda_pagamentos where venda_id = v and forma = 'dinheiro' and valor = 71.50 and valor_recebido = 80) <> 1 then
      raise exception 'pagamento antigo errado'; end if;
    if (select forma <> 'dinheiro' or venda_pagamento_id is distinct from (select id from public.venda_pagamentos where venda_id = v)
          from public.caixa_movimentos where id = m) then raise exception 'movimento antigo sem forma ou sem pagamento'; end if;
    perform public.bloco2_migrar_pagamentos();
    if (select total from public.vendas where id = v) <> 71.50 then raise exception 'backfill somou a taxa duas vezes'; end if;
  end $d$$q$) is null,
  'finalizar: backfill soma a taxa de serviço ao total uma vez, guarda o antes e liga o movimento');
select pg_temp.esperar(pg_temp.erro($q$do $d$ declare v uuid; c uuid; begin
    -- Vendas gravadas pelo código novo (com venda_pagamentos) já têm a taxa no total: rodar a
    -- 0059 de novo (D1 do runbook) não soma a taxa outra vez, nem na finalizada nem na cancelada.
    insert into public.vendas (tipo, status, subtotal, total, taxa_servico, forma_pagamento, finalizada_em, deposito_id)
      values ('mesa', 'finalizada', 20, 22, 2, 'pix', now(), '00000000-0000-0000-0000-0000000000a1') returning id into v;
    insert into public.venda_pagamentos (venda_id, deposito_id, forma, valor) values (v, '00000000-0000-0000-0000-0000000000a1', 'pix', 22);
    insert into public.vendas (tipo, status, subtotal, total, taxa_servico, forma_pagamento, finalizada_em, deposito_id)
      values ('mesa', 'cancelada', 30, 33, 3, 'pix', now(), '00000000-0000-0000-0000-0000000000a1') returning id into c;
    insert into public.venda_pagamentos (venda_id, deposito_id, forma, valor, estornado_em) values (c, '00000000-0000-0000-0000-0000000000a1', 'pix', 33, now());
    perform public.bloco2_migrar_pagamentos();
    if (select total from public.vendas where id = v) <> 22 then raise exception 'finalizada nova ganhou a taxa de novo'; end if;
    if (select total from public.vendas where id = c) <> 33 then raise exception 'cancelada nova ganhou a taxa de novo'; end if;
    if exists (select 1 from public._bloco2_antes where id in (v, c)) then raise exception '_bloco2_antes guardou venda nova'; end if;
  end $d$$q$) is null,
  'finalizar: backfill de novo não soma a taxa às vendas que já têm pagamento');
select pg_temp.esperar(pg_temp.erro($q$do $d$ declare v uuid; a uuid; begin
    -- Depois do bloco2-voltar.sql: a venda gravada com o bloco no ar perdeu venda_pagamentos, mas
    -- está em _bloco2_pos_voltar. Aplicar de novo não soma a taxa a ela; a antiga ganha a taxa.
    create table public._bloco2_pos_voltar (venda_id uuid primary key);
    insert into public.vendas (tipo, status, subtotal, total, taxa_servico, forma_pagamento, finalizada_em, deposito_id)
      values ('mesa', 'finalizada', 40, 44, 4, 'pix', now(), '00000000-0000-0000-0000-0000000000a1') returning id into v;
    insert into public._bloco2_pos_voltar values (v);
    insert into public.vendas (tipo, status, subtotal, total, taxa_servico, forma_pagamento, finalizada_em, deposito_id)
      values ('mesa', 'finalizada', 50, 50, 5, 'pix', now(), '00000000-0000-0000-0000-0000000000a1') returning id into a;
    perform public.bloco2_migrar_pagamentos();
    perform public.bloco2_migrar_pagamentos();
    if (select total from public.vendas where id = v) <> 44 then raise exception 'venda de depois da volta ganhou a taxa de novo'; end if;
    if (select total from public.vendas where id = a) <> 55 then raise exception 'venda antiga sem a taxa'; end if;
    if (select valor from public.venda_pagamentos where venda_id = v) <> 44 then raise exception 'pagamento recriado errado'; end if;
    drop table public._bloco2_pos_voltar;
  end $d$$q$) is null,
  'finalizar: depois do script de volta, aplicar de novo não soma a taxa às vendas de _bloco2_pos_voltar');
select pg_temp.esperar(pg_temp.erro($q$do $d$ declare s uuid; e uuid; l uuid; m uuid; begin
    select id into s from public.caixa_sessoes where deposito_id = '00000000-0000-0000-0000-0000000000a1' and status = 'aberta';
    insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, deposito_id)
      values ('00000000-0000-0000-0000-0000000000e1', 'credito', 5, null, '00000000-0000-0000-0000-0000000000a1') returning id into l;
    insert into public.caixa_movimentos (sessao_id, tipo, valor, cliente_lancamento_id, deposito_id)
      values (s, 'entrada', 5, l, '00000000-0000-0000-0000-0000000000a1') returning id into m;
    insert into public.caixa_movimentos (sessao_id, tipo, valor, deposito_id)
      values (s, 'sangria', 5, '00000000-0000-0000-0000-0000000000a1') returning id into e;
    perform public.bloco2_migrar_pagamentos();
    if (select forma from public.caixa_movimentos where id = m) <> 'sem_forma' then raise exception 'fiado antigo sem forma'; end if;
    if (select forma from public.caixa_movimentos where id = e) <> 'dinheiro' then raise exception 'sangria sem dinheiro'; end if;
  end $d$$q$) is null,
  'finalizar: backfill do caixa: fiado antigo sem forma vira sem_forma; sangria vira dinheiro');
select pg_temp.esperar(pg_temp.erro($q$do $d$ declare x uuid; begin
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, descricao, deposito_id)
      values ('00000000-0000-0000-0000-0000000000d3', 'entrada', 1, 'Cancelamento de venda', '00000000-0000-0000-0000-0000000000a1') returning id into x;
    perform public.bloco2_migrar_pagamentos();
    if (select motivo from public.estoque_movimentos where id = x) <> 'cancelamento' then raise exception 'motivo não migrado'; end if;
  end $d$$q$) is null,
  'finalizar: backfill dá motivo ao estoque antigo pela descrição');
select pg_temp.esperar((select relrowsecurity from pg_class where oid = 'public._bloco2_antes'::regclass)
    and not has_table_privilege('authenticated', 'public._bloco2_antes', 'SELECT')
    and not has_table_privilege('anon', 'public._bloco2_antes', 'SELECT'),
  'finalizar: _bloco2_antes tem RLS e nenhum acesso para anon/authenticated');
select pg_temp.esperar(not has_table_privilege('authenticated', 'public.venda_pagamentos', 'INSERT')
    and has_table_privilege('authenticated', 'public.venda_pagamentos', 'SELECT'),
  'finalizar: authenticated só lê venda_pagamentos');

-- Limpeza: o caixa fecha e os clientes voltam ao seed, para as próximas seções.
select pg_temp.como('postgres');
update public.caixa_sessoes set status = 'fechada', fechado_em = now() where id = :'fz_s2';
update public.clientes set limite_fiado = 500, pode_comprar_fiado = true where id in (:'cliA', :'cliB');


-- ===================== CAIXA (Task 6) =====================
-- Um caixa aberto por loja; abrir, sangria/suprimento por função e o que bloqueia o fechamento.
-- As vendas abertas das seções anteriores saem antes, para não virarem comandas abertas aqui.
select pg_temp.como('postgres');
\set L1 '00000000-0000-0000-0000-0000000000a1'
delete from public.vendas where deposito_id = :'L1' and status = 'aberta';
select pg_temp.esperar(not exists (select 1 from public.caixa_sessoes where deposito_id = :'L1' and status = 'aberta'),
  'caixa: (fixture) L1 sem caixa aberto');

select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.erro('select public.abrir_caixa(-1)') = 'Valor de abertura inválido.',
  'caixa: abrir com -1 é recusado');
select pg_temp.esperar(pg_temp.erro('select public.abrir_caixa(null)') = 'Valor de abertura inválido.',
  'caixa: abrir sem valor é recusado');
select public.abrir_caixa(100) as cx_s \gset
select pg_temp.esperar((select status = 'aberta' and valor_abertura = 100 and aberto_por = pg_temp.pessoa('caixa1')
                          from public.caixa_sessoes where id = :'cx_s'),
  'caixa: abrir com 100 cria o caixa aberto');
select pg_temp.esperar(pg_temp.erro('select public.abrir_caixa(100)') = 'Já existe caixa aberto neste estabelecimento.',
  'caixa: abrir de novo é recusado com a mensagem');
select pg_temp.como('postgres');
select pg_temp.esperar(pg_temp.erro($q$insert into public.caixa_sessoes (aberto_por, status, deposito_id)
    values ('00000000-0000-0000-0000-0000000000b3', 'aberta', '00000000-0000-0000-0000-0000000000a1')$q$)
    like '%caixa_sessoes_uma_aberta%',
  'caixa: o banco recusa um segundo caixa aberto na loja (índice único)');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro('select public.abrir_caixa(0)') = 'Você não tem permissão para isso.',
  'caixa: clienteA não abre caixa');

-- Sangria e suprimento.
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.erro($q$select public.caixa_movimentar('sangria', 1000, 'banco')$q$)
    = 'A sangria passa do dinheiro esperado na gaveta (R$ 100,00).',
  'caixa: sangria de 1000 passa do esperado (R$ 100,00)');
select pg_temp.esperar(pg_temp.erro($q$select public.caixa_movimentar('sangria', 50, 'ab')$q$) = 'Informe o motivo.',
  'caixa: sangria com motivo curto é recusada');
select pg_temp.esperar(pg_temp.erro($q$select public.caixa_movimentar('saida', 10, 'troco extra')$q$) = 'Movimento inválido.',
  'caixa: caixa_movimentar só aceita sangria e suprimento');
select pg_temp.esperar(pg_temp.erro($q$select public.caixa_movimentar('suprimento', 0, 'troco extra')$q$) = 'Valor inválido.',
  'caixa: suprimento de 0 é recusado');
select public.caixa_movimentar('suprimento', 10, 'troco extra') as cx_sup \gset
select pg_temp.esperar((select tipo = 'suprimento' and forma = 'dinheiro' and valor = 10 and descricao = 'troco extra'
                               and created_by = pg_temp.pessoa('caixa1') and sessao_id = :'cx_s'::uuid
                          from public.caixa_movimentos where id = :'cx_sup'),
  'caixa: suprimento de 10 gravado em dinheiro, com o motivo e quem fez');
select pg_temp.esperar(public.caixa_resumo(:'cx_s')->>'esperado_gaveta' = '110.00',
  'caixa: o esperado na gaveta passa a 110,00');
select pg_temp.esperar(pg_temp.erro($q$select public.caixa_movimentar('sangria', 110.01, 'banco')$q$)
    = 'A sangria passa do dinheiro esperado na gaveta (R$ 110,00).',
  'caixa: sangria de 110,01 passa do esperado (R$ 110,00)');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro($q$select public.caixa_movimentar('suprimento', 10, 'troco extra')$q$)
    = 'Você não tem permissão para isso.',
  'caixa: clienteA não registra suprimento');
select pg_temp.esperar(pg_temp.erro(format('select public.caixa_resumo(%L)', :'cx_s')) = 'Você não tem permissão para isso.',
  'caixa: clienteA não lê o resumo');
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.erro(format('select public.caixa_resumo(%L)', :'cx_s')) is not null,
  'caixa: caixa2 (L2) não lê o resumo do caixa da L1');
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, 110)', :'cx_s')) is not null,
  'caixa: caixa2 (L2) não fecha o caixa da L1');

-- Comanda aberta bloqueia; rascunho sem item some.
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('mesa', null, 5) as cx_mesa \gset
select public.venda_item_adicionar(:'cx_mesa', :'cerv', 'deposito', 1);
select numero as cx_mesa_n from public.vendas where id = :'cx_mesa' \gset
select public.venda_criar('balcao') as cx_rasc \gset
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, 110)', :'cx_s'))
    = format('Há comandas abertas: #%s (mesa 5). Finalize ou cancele antes de fechar.', :'cx_mesa_n'),
  'caixa: mesa 5 aberta com item bloqueia o fechamento');
select pg_temp.como('postgres');
delete from public.vendas where id = :'cx_mesa';
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, null)', :'cx_s')) = 'Informe o valor contado na gaveta.',
  'caixa: fechar sem o valor contado é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, -1)', :'cx_s')) = 'Informe o valor contado na gaveta.',
  'caixa: fechar com contado negativo é recusado');
select public.fechar_caixa(:'cx_s', 110) as cx_r \gset
select pg_temp.esperar(not exists (select 1 from public.vendas where id = :'cx_rasc'),
  'caixa: o rascunho balcão sem item some ao fechar');
select pg_temp.esperar((select status = 'fechada' and valor_fechamento = 110 and valor_esperado = 110 and fechado_em is not null
                               and fechado_por = pg_temp.pessoa('caixa1') and numero_dia >= 1 and resumo = :'cx_r'::jsonb
                          from public.caixa_sessoes where id = :'cx_s'),
  'caixa: fechar grava status, contado, esperado, número do dia e o resumo devolvido');
select pg_temp.esperar(:'cx_r'::jsonb->>'status' = 'fechada' and :'cx_r'::jsonb->>'contado' = '110.00'
    and :'cx_r'::jsonb->>'diferenca' = '0.00' and :'cx_r'::jsonb->>'fechado_em' is not null,
  'caixa: o resumo congelado traz status fechada, contado e diferença');
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, 110)', :'cx_s')) = 'Este caixa já está fechado.',
  'caixa: fechar duas vezes dá "Este caixa já está fechado."');
select pg_temp.esperar(pg_temp.erro($q$select public.caixa_movimentar('suprimento', 10, 'troco extra')$q$)
    = 'Abra o caixa antes de registrar o movimento.',
  'caixa: sem caixa aberto não há sangria nem suprimento');


-- ===================== RESUMO (Task 6) =====================
-- O dia da Task 12 em SQL. As vendas finalizadas das seções anteriores vão para o mês passado,
-- para o relatório de hoje só ver as desta seção.
select pg_temp.como('postgres');
update public.vendas set finalizada_em = finalizada_em - interval '40 days'
 where deposito_id = :'L1' and status = 'finalizada';
select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(100) as rs_s \gset
-- Balcão: pix 20 + dinheiro 31 (recebido 50).
select pg_temp.venda('balcao', pg_temp.itens51()) as rs_b \gset
select public.finalizar_venda(:'rs_b', '[{"forma":"pix","valor":20},{"forma":"dinheiro","valor":31,"recebido":50}]');
-- Mesa 71,50 dividida: dinheiro 23,83 (recebido 30), pix 23,83 e débito 23,84.
select pg_temp.venda('mesa', pg_temp.itens65()) as rs_m \gset
select public.finalizar_venda(:'rs_m', '[{"forma":"dinheiro","valor":23.83,"recebido":30},{"forma":"pix","valor":23.83},{"forma":"debito","valor":23.84}]',
                              0, 0, true);
-- Entrega: 2 Refri + taxa 5 = 17,00 em dinheiro, depois entregue.
select pg_temp.venda('entrega', format('[["%s", 2]]', :'refr')::jsonb) as rs_e \gset
insert into public.entregas (venda_id, destinatario, logradouro, status, entregador_id, deposito_id)
  values (:'rs_e', 'Fulano', 'Rua A', 'pendente',
          (select id from public.funcionarios where user_id = pg_temp.pessoa('entregador1') and deposito_id = :'L1'), :'L1');
select pg_temp.como('postgres');
select public.venda_gravar_taxa_calculada(:'rs_e', 5);
select pg_temp.como('caixa1', 'L1');
select public.finalizar_venda(:'rs_e', '[{"forma":"dinheiro","valor":17}]', 0, 5);
select pg_temp.esperar(public.caixa_resumo(:'rs_s')->'na_rua'->>'total' = '17.00',
  'resumo: (fixture) a entrega pendente fica na rua');
update public.entregas set status = 'entregue', entregue_em = now() where venda_id = :'rs_e';
select pg_temp.esperar((select count(*) from public.caixa_movimentos
                         where venda_id = :'rs_e' and tipo = 'entrega_recebida' and forma = 'dinheiro'
                           and valor = 17 and sessao_id = :'rs_s'::uuid) = 1,
  'resumo: entregue com caixa aberto grava o entrega_recebida de 17,00 na hora');
-- Fiado 43 de clienteA (acima do limite 50, com código).
select pg_temp.como('postgres');
update public.clientes set limite_fiado = 50 where id = :'cliA';
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('balcao', format('[["%s", 1], ["%s", 1]]', :'porc', :'cerv')::jsonb, :'cliA') as rs_f \gset
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'rs_f', 'finalizar', '{fiado_acima_limite}',
  jsonb_build_object('fiado', (public.venda_conferir_finalizacao(:'rs_f', '[{"forma":"fiado","valor":43}]')->'fiado'->>'depois')::numeric)) as rs_tokf \gset
select public.finalizar_venda(:'rs_f', '[{"forma":"fiado","valor":43}]', 0, 0, false, :'rs_tokf');
-- Pagamento de fiado de 30 em dinheiro (a função é da Task 8).
select pg_temp.como('postgres');
with l as (
  insert into public.cliente_lancamentos (cliente_id, tipo, valor, descricao, forma_pagamento, created_by, deposito_id)
  values (:'cliA', 'credito', 30, 'Pagamento de fiado', 'dinheiro', pg_temp.pessoa('caixa1'), :'L1') returning id)
insert into public.caixa_movimentos (sessao_id, tipo, forma, valor, descricao, cliente_lancamento_id, created_by, deposito_id)
select :'rs_s', 'entrada', 'dinheiro', 30, 'Pagamento de fiado', l.id, pg_temp.pessoa('caixa1'), :'L1' from l;
-- Sangria de 50.
select pg_temp.como('caixa1', 'L1');
select public.caixa_movimentar('sangria', 50, 'banco');
-- Estorno do balcão (a função é da Task 9): pix 20 e dinheiro 31, ligados aos originais.
select pg_temp.como('postgres');
insert into public.caixa_movimentos (sessao_id, tipo, forma, valor, descricao, venda_id, estorno_de, created_by, deposito_id)
select :'rs_s', 'estorno', m.forma, m.valor, 'Cancelamento da venda', m.venda_id, m.id, pg_temp.pessoa('caixa1'), :'L1'
  from public.caixa_movimentos m where m.venda_id = :'rs_b' and m.tipo = 'venda';
update public.venda_pagamentos set estornado_em = now(), estorno_motivo = 'Cancelamento da venda' where venda_id = :'rs_b';
update public.vendas set status = 'cancelada', cancelada_em = now(), cancelada_sessao_id = :'rs_s' where id = :'rs_b';

select pg_temp.como('caixa1', 'L1');
select public.caixa_resumo(:'rs_s') as rs_r \gset
select pg_temp.esperar(:'rs_r'::jsonb->>'esperado_gaveta' = '120.83', 'resumo: esperado na gaveta 120,83');
select pg_temp.esperar(:'rs_r'::jsonb->'dinheiro'->>'vendas' = '71.83', 'resumo: dinheiro de vendas 71,83 (31 + 23,83 + 17)');
select pg_temp.esperar(:'rs_r'::jsonb->'dinheiro'->>'estornos' = '31.00', 'resumo: estornos em dinheiro 31,00');
select pg_temp.esperar(:'rs_r'::jsonb->'dinheiro'->>'fiado_recebido' = '30.00', 'resumo: fiado recebido em dinheiro 30,00');
select pg_temp.esperar(:'rs_r'::jsonb->'dinheiro'->>'sangrias' = '50.00', 'resumo: sangrias 50,00');
select pg_temp.esperar(:'rs_r'::jsonb->'dinheiro'->>'entregas_caixa_anterior' = '0.00'
    and :'rs_r'::jsonb->'dinheiro'->>'suprimentos' = '0.00' and :'rs_r'::jsonb->'dinheiro'->>'saidas' = '0.00'
    and :'rs_r'::jsonb->'dinheiro'->>'entradas_outras' = '0.00',
  'resumo: sem entrega de caixa anterior, suprimento, saída ou outras entradas');
select pg_temp.esperar(:'rs_r'::jsonb->'por_forma'->>'dinheiro' = '40.83', 'resumo: por forma, dinheiro 40,83');
select pg_temp.esperar(:'rs_r'::jsonb->'por_forma'->>'pix' = '23.83', 'resumo: por forma, pix 23,83');
select pg_temp.esperar(:'rs_r'::jsonb->'por_forma'->>'debito' = '23.84', 'resumo: por forma, débito 23,84');
select pg_temp.esperar(:'rs_r'::jsonb->'por_forma'->>'credito' = '0.00', 'resumo: por forma, crédito 0,00');
select pg_temp.esperar(:'rs_r'::jsonb->'por_forma'->>'fiado' = '43.00', 'resumo: por forma, fiado 43,00');
select pg_temp.esperar(:'rs_r'::jsonb->'estornos'->>'dinheiro' = '31.00' and :'rs_r'::jsonb->'estornos'->>'pix' = '20.00'
    and :'rs_r'::jsonb->'estornos'->>'de_outros_caixas' = '0.00',
  'resumo: estornos por forma (dinheiro 31, pix 20) e nenhum de outro caixa');
select pg_temp.esperar(:'rs_r'::jsonb->'fiado_recebido'->>'dinheiro' = '30.00' and :'rs_r'::jsonb->'fiado_recebido'->>'pix' = '0.00',
  'resumo: fiado recebido por forma');
select pg_temp.esperar(:'rs_r'::jsonb->>'taxa_servico' = '6.50', 'resumo: taxa de serviço 6,50');
select pg_temp.esperar(:'rs_r'::jsonb->>'taxa_entrega' = '5.00', 'resumo: taxa de entrega 5,00');
select pg_temp.esperar(:'rs_r'::jsonb->>'qtd_vendas' = '3', 'resumo: 3 vendas');
select pg_temp.esperar(:'rs_r'::jsonb->>'qtd_cancelamentos' = '1', 'resumo: 1 cancelamento');
select pg_temp.esperar(:'rs_r'::jsonb->>'qtd_cortesias' = '0', 'resumo: nenhuma cortesia');
select pg_temp.esperar(:'rs_r'::jsonb->'na_rua'->>'total' = '0.00' and jsonb_array_length(:'rs_r'::jsonb->'na_rua'->'entregas') = 0,
  'resumo: nada na rua depois de entregue');
select pg_temp.esperar(:'rs_r'::jsonb->>'abertura' = '100.00' and :'rs_r'::jsonb->>'status' = 'aberta'
    and :'rs_r'::jsonb->>'sessao_id' = :'rs_s' and :'rs_r'::jsonb->'contado' = 'null'::jsonb
    and jsonb_array_length(:'rs_r'::jsonb->'comandas_abertas') = 0,
  'resumo: abertura 100, aberto, sem contado e sem comandas');

-- Relatório do dia (as mesmas vendas): mesa 71,50 + entrega 17 + fiado 43; o balcão cancelado não entra.
select public.relatorio_vendas_periodo((now() at time zone 'America/Sao_Paulo')::date,
                                       (now() at time zone 'America/Sao_Paulo')::date) as rs_rel \gset
select pg_temp.esperar(:'rs_rel'::jsonb->>'total' = '131.50', 'relatório: total do dia 131,50');
select pg_temp.esperar(:'rs_rel'::jsonb->'por_forma'->>'dinheiro' = '40.83', 'relatório: dinheiro 40,83');
select pg_temp.esperar(:'rs_rel'::jsonb->>'qtd' = '3' and :'rs_rel'::jsonb->'por_forma'->>'fiado' = '43.00'
    and :'rs_rel'::jsonb->'por_forma'->>'pix' = '23.83' and :'rs_rel'::jsonb->'por_forma'->>'debito' = '23.84'
    and :'rs_rel'::jsonb->>'taxa_servico' = '6.50',
  'relatório: 3 vendas, fiado 43, pix 23,83, débito 23,84, taxa 6,50');
select pg_temp.esperar(:'rs_rel'::jsonb->'por_tipo'->>'mesa' = '71.50' and :'rs_rel'::jsonb->'por_tipo'->>'entrega' = '17.00'
    and :'rs_rel'::jsonb->'por_tipo'->>'balcao' = '43.00' and :'rs_rel'::jsonb->>'ticket' = '43.83',
  'relatório: por tipo (balcão 43, mesa 71,50, entrega 17) e ticket 43,83');
select pg_temp.esperar((public.relatorio_vendas_periodo((now() at time zone 'America/Sao_Paulo')::date - 1,
                                                        (now() at time zone 'America/Sao_Paulo')::date - 1)->>'qtd') = '0',
  'relatório: ontem não tem as vendas de hoje');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro('select public.relatorio_vendas_periodo(current_date, current_date)') = 'Você não tem permissão para isso.',
  'relatório: clienteA não lê');
select pg_temp.como('caixa1', 'L1');

-- Fechar: contado 120,00 → diferença -0,83.
select public.fechar_caixa(:'rs_s', 120.00) as rs_fc \gset
select pg_temp.esperar(:'rs_fc'::jsonb->>'diferenca' = '-0.83' and :'rs_fc'::jsonb->>'contado' = '120.00'
    and :'rs_fc'::jsonb->>'esperado_gaveta' = '120.83',
  'resumo: fechar com 120,00 devolve diferença -0,83');
select pg_temp.esperar((select valor_esperado from public.caixa_sessoes where id = :'rs_s') = 120.83,
  'resumo: caixa_sessoes.valor_esperado = 120,83');
select pg_temp.esperar(public.caixa_resumo(:'rs_s') = :'rs_fc'::jsonb,
  'resumo: caixa_resumo depois do fechamento é igual ao retorno do fechar_caixa');
select pg_temp.como('postgres');
update public.clientes set limite_fiado = 500 where id = :'cliA';


-- ===================== ENTREGA (Task 6) =====================
-- Dinheiro de entrega na rua: bloqueia o fechamento, o gerente libera, e o dinheiro entra no
-- próximo caixa aberto quando a entrega é concluída.
-- Cria a venda de entrega de 17,00 (2 Refri + taxa 5), em rota com o entregador1, e finaliza em dinheiro.
create function pg_temp.entrega17() returns uuid language plpgsql as $$
declare v uuid;
begin
  v := pg_temp.venda('entrega', '[["00000000-0000-0000-0000-0000000000d4", 2]]'::jsonb);
  insert into public.entregas (venda_id, destinatario, logradouro, status, entregador_id, deposito_id)
  values (v, 'Fulano', 'Rua A', 'em_rota',
          (select id from public.funcionarios where user_id = pg_temp.pessoa('entregador1')
              and deposito_id = '00000000-0000-0000-0000-0000000000a1'),
          '00000000-0000-0000-0000-0000000000a1');
  perform public.venda_gravar_taxa_calculada(v, 5);
  perform public.finalizar_venda(v, '[{"forma":"dinheiro","valor":17}]', 0, 5);
  return v;
end $$;
-- venda_gravar_taxa_calculada é só do service_role: o helper roda como o dono.
alter function pg_temp.entrega17() security definer;

select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(0) as en_s1 \gset
select pg_temp.entrega17() as en_v \gset
select public.caixa_resumo(:'en_s1') as en_r0 \gset
select pg_temp.esperar(:'en_r0'::jsonb->'na_rua'->>'total' = '17.00', 'entrega: em rota com dinheiro, na_rua.total = 17,00');
select pg_temp.esperar((select x->>'entregador' = 'Entregador Um' and x->>'valor' = '17.00' and x->>'status' = 'em_rota'
                               and x->>'venda_id' = :'en_v' and (x->>'numero')::int = (select numero from public.vendas where id = :'en_v')
                          from jsonb_array_elements(:'en_r0'::jsonb->'na_rua'->'entregas') x),
  'entrega: a lista traz a venda, o número, o entregador1, o valor e o status');
select pg_temp.esperar(:'en_r0'::jsonb->>'esperado_gaveta' = '0.00' and :'en_r0'::jsonb->'dinheiro'->>'vendas' = '0.00',
  'entrega: o esperado na gaveta não conta os 17 na rua');
select pg_temp.esperar(:'en_r0'::jsonb->'por_forma'->>'dinheiro' = '17.00',
  'entrega: a venda conta em dinheiro por forma');
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, 0)', :'en_s1'))
    = 'Esta operação precisa de autorização do gerente: Fechamento com entrega na rua.',
  'entrega: fechar sem código é recusado');
select pg_temp.autorizar('caixa1', 'gerente1', 'sessao', :'en_s1', 'fechar', '{cancelamento}') as en_tok_errado \gset
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, 0, null, %L)', :'en_s1', :'en_tok_errado'))
    = 'Autorização inválida ou expirada. Solicite uma nova autorização.',
  'entrega: código com outro motivo não fecha');
select pg_temp.autorizar('caixa1', 'gerente1', 'sessao', :'en_s1', 'fechar', '{fechamento_entrega_na_rua}') as en_tok \gset
select public.fechar_caixa(:'en_s1', 0, null, :'en_tok') as en_r1 \gset
select pg_temp.esperar(:'en_r1'::jsonb->'na_rua'->>'total' = '17.00' and :'en_r1'::jsonb->>'status' = 'fechada'
    and (select resumo->'na_rua'->>'total' = '17.00' and status = 'fechada' from public.caixa_sessoes where id = :'en_s1'),
  'entrega: com o código do gerente fecha, e o resumo congelado tem na_rua.total = 17,00');
select pg_temp.como('postgres');
select pg_temp.esperar((select usado_em is not null from public.caixa_autorizacoes
                         where token_hash = encode(extensions.digest(:'en_tok', 'sha256'), 'hex')),
  'entrega: o código do gerente foi usado');
select pg_temp.como('caixa1', 'L1');

-- entrega: recebida sem caixa aberto entra na abertura.
select resumo as en_res1 from public.caixa_sessoes where id = :'en_s1' \gset
update public.entregas set status = 'entregue', entregue_em = now() where venda_id = :'en_v';
select pg_temp.esperar((select count(*) from public.caixa_movimentos where venda_id = :'en_v' and tipo = 'entrega_recebida') = 0,
  'entrega: recebida sem caixa aberto não grava entrega_recebida');
select public.abrir_caixa(0) as en_s2 \gset
select pg_temp.esperar((select count(*) from public.caixa_movimentos
                         where venda_id = :'en_v' and tipo = 'entrega_recebida' and forma = 'dinheiro' and valor = 17
                           and sessao_id = :'en_s2'::uuid) = 1,
  'entrega: recebida sem caixa aberto entra na abertura (um entrega_recebida de 17,00)');
select public.caixa_resumo(:'en_s2') as en_r2 \gset
select pg_temp.esperar(:'en_r2'::jsonb->'dinheiro'->>'entregas_caixa_anterior' = '17.00'
    and :'en_r2'::jsonb->'dinheiro'->>'vendas' = '0.00' and :'en_r2'::jsonb->>'esperado_gaveta' = '17.00',
  'entrega: o novo caixa mostra 17,00 de entrega de caixa anterior');
select pg_temp.esperar((select resumo from public.caixa_sessoes where id = :'en_s1') = :'en_res1'::jsonb
    and public.caixa_resumo(:'en_s1') = :'en_res1'::jsonb,
  'entrega: o resumo do caixa fechado não mudou');
select public.fechar_caixa(:'en_s2', 17);
select public.abrir_caixa(0) as en_s3 \gset
select pg_temp.esperar((select count(*) from public.caixa_movimentos where venda_id = :'en_v' and tipo = 'entrega_recebida') = 1,
  'entrega: abrir e fechar de novo não grava um segundo entrega_recebida');

-- Entregue com caixa aberto: entra na hora; depois a entrega não sai de "entregue".
select pg_temp.entrega17() as en_v2 \gset
update public.entregas set status = 'entregue', entregue_em = now() where venda_id = :'en_v2';
select pg_temp.esperar((select count(*) from public.caixa_movimentos
                         where venda_id = :'en_v2' and tipo = 'entrega_recebida' and valor = 17 and sessao_id = :'en_s3'::uuid) = 1,
  'entrega: entregue com caixa aberto grava o entrega_recebida no caixa aberto, na hora');
select pg_temp.esperar(pg_temp.erro(format($q$update public.entregas set status = 'em_rota' where venda_id = %L$q$, :'en_v2'))
    = 'A entrega já foi concluída e o dinheiro já entrou no caixa.',
  'entrega: entregue com dinheiro no caixa não volta para em_rota');
select pg_temp.esperar(pg_temp.erro(format($q$update public.entregas set status = 'cancelada' where venda_id = %L$q$, :'en_v2'))
    = 'A entrega já foi concluída e o dinheiro já entrou no caixa.',
  'entrega: nem vai para cancelada direto, sem o marcador app.venda_desfazendo');
select pg_temp.esperar(pg_temp.erro(format($q$do $d$ begin
    perform set_config('app.venda_desfazendo', '1', true);
    update public.entregas set status = 'cancelada' where venda_id = %L;
    perform set_config('app.venda_desfazendo', '0', true);
  end $d$$q$, :'en_v2')) is null,
  'entrega: com o marcador app.venda_desfazendo, entregue → cancelada passa');
select pg_temp.esperar(pg_temp.erro(format($q$do $d$ begin
    perform set_config('app.venda_desfazendo', '1', true);
    update public.entregas set status = 'em_rota' where venda_id = %L;
  end $d$$q$, :'en_v2')) = 'A entrega já foi concluída e o dinheiro já entrou no caixa.',
  'entrega: o marcador só libera entregue → cancelada');

-- Entrega cancelada não está na rua e não bloqueia o fechamento.
select pg_temp.entrega17() as en_v3 \gset
select pg_temp.esperar(public.caixa_resumo(:'en_s3')->'na_rua'->>'total' = '17.00',
  'entrega: (fixture) a entrega em rota bloqueia');
update public.entregas set status = 'cancelada' where venda_id = :'en_v3';
select pg_temp.como('postgres');
select pg_temp.esperar(not public.venda_dinheiro_na_rua(:'en_v3'), 'entrega: venda_dinheiro_na_rua é falso com a entrega cancelada');
select pg_temp.esperar((select na_rua from public.caixa_movimentos where venda_id = :'en_v3' and tipo = 'venda'),
  'entrega: (fixture) o movimento gravado no finalizar continua com na_rua = true');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(public.caixa_resumo(:'en_s3')->'na_rua'->>'total' = '0.00',
  'entrega: cancelada sai de na_rua');
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, 17)', :'en_s3')) is null,
  'entrega: entrega cancelada não bloqueia o fechamento');
select public.fechar_caixa(:'en_s3', 17) as en_r3 \gset
select pg_temp.esperar(:'en_r3'::jsonb->>'diferenca' = '0.00' and :'en_r3'::jsonb->'na_rua'->>'total' = '0.00',
  'entrega: fechado sem código, com diferença 0');

-- O gerente fecha com dinheiro na rua sem código (ele mesmo autoriza).
select public.abrir_caixa(0) as en_s4 \gset
select pg_temp.entrega17() as en_v4 \gset
select pg_temp.como('gerente1', 'L1');
select public.fechar_caixa(:'en_s4', 0) as en_r4 \gset
select pg_temp.esperar(:'en_r4'::jsonb->'na_rua'->>'total' = '17.00' and :'en_r4'::jsonb->>'status' = 'fechada',
  'entrega: gerente1 fecha com entrega na rua sem código');
select pg_temp.como('postgres');
update public.entregas set status = 'cancelada' where venda_id = :'en_v4';



-- ===================== NA RUA DE CAIXAS ANTERIORES (Task 7) =====================
-- Um caixa fechado em emergência deixa dinheiro de entrega na rua: o caixa aberto depois o
-- mostra como informação (caixa_na_rua_anteriores), sem bloquear o fechamento.
select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(0) as nr_s1 \gset
select pg_temp.entrega17() as nr_v \gset
select pg_temp.como('gerente1', 'L1');
select public.fechar_caixa(:'nr_s1', 0);
select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(0) as nr_s2 \gset
select public.caixa_na_rua_anteriores() as nr_r0 \gset
select pg_temp.esperar(:'nr_r0'::jsonb->>'total' = '17.00' and jsonb_array_length(:'nr_r0'::jsonb->'entregas') = 1,
  'na rua anteriores: o caixa novo vê os 17,00 que ficaram na rua do caixa fechado');
select pg_temp.esperar((select x->>'entregador' = 'Entregador Um' and x->>'valor' = '17.00' and x->>'venda_id' = :'nr_v'
                               and x->>'sessao_id' = :'nr_s1' and x->>'status' = 'em_rota'
                               and (x->>'numero')::int = (select numero from public.vendas where id = :'nr_v')
                          from jsonb_array_elements(:'nr_r0'::jsonb->'entregas') x),
  'na rua anteriores: a lista traz a venda, o número, o entregador, o valor e o caixa de origem');
select pg_temp.esperar(public.caixa_resumo(:'nr_s2')->'na_rua'->>'total' = '0.00',
  'na rua anteriores: não entram no na_rua do caixa aberto');
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, 0)', :'nr_s2')) is null,
  'na rua anteriores: não bloqueiam o fechamento do caixa novo');
-- Outra loja e quem não é da equipe não veem.
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(not exists (select 1 from jsonb_array_elements(public.caixa_na_rua_anteriores()->'entregas') x where x->>'venda_id' = :'nr_v'),
  'na rua anteriores: a outra loja não vê a entrega da L1');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro('select public.caixa_na_rua_anteriores()') = 'Você não tem permissão para isso.',
  'na rua anteriores: cliente não consulta');
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar(pg_temp.erro('select public.caixa_na_rua_anteriores()') = 'Você não tem permissão para isso.',
  'na rua anteriores: entregador não consulta');
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.erro('select public.caixa_na_rua_anteriores()') like 'permission denied%',
  'na rua anteriores: anon não executa');
-- Entregue: o dinheiro entra no caixa aberto e sai da lista.
select pg_temp.como('caixa1', 'L1');
update public.entregas set status = 'entregue', entregue_em = now() where venda_id = :'nr_v';
select pg_temp.esperar((public.caixa_na_rua_anteriores()->>'total') = '0.00'
    and jsonb_array_length(public.caixa_na_rua_anteriores()->'entregas') = 0,
  'na rua anteriores: entregue sai da lista');
select pg_temp.esperar(public.caixa_resumo(:'nr_s2')->'dinheiro'->>'entregas_caixa_anterior' = '17.00',
  'na rua anteriores: entregue entra no caixa aberto como entrega de caixa anterior');
select public.fechar_caixa(:'nr_s2', 17);
select pg_temp.esperar(not has_function_privilege('anon', 'public.caixa_na_rua_anteriores()', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.caixa_na_rua_anteriores()', 'EXECUTE'),
  'na rua anteriores: só authenticated executa');

-- ===================== BACKFILL DO CAIXA (Task 6) =====================
select pg_temp.como('postgres');
\set bf_s '00000000-0000-0000-0000-00000000bf01'
insert into public.caixa_sessoes (id, aberto_por, status, valor_abertura, valor_fechamento, valor_esperado, fechado_em, deposito_id)
  values (:'bf_s', pg_temp.pessoa('admin1'), 'fechada', 50, 60, 999, now(), :'L1');
insert into public.caixa_movimentos (sessao_id, tipo, forma, valor, descricao, deposito_id)
  values (:'bf_s', 'suprimento', 'dinheiro', 5, 'antigo', :'L1');
select public.bloco2_migrar_caixas() as bf_r1 \gset
select pg_temp.esperar((:'bf_r1'::jsonb->>'caixa_sessoes_resumo')::int >= 1, 'backfill: bloco2_migrar_caixas conta as sessões migradas');
select pg_temp.esperar((select valor_esperado = 55 and resumo->>'esperado_gaveta' = '55.00' and resumo->>'contado' = '60.00'
                               and resumo->>'diferenca' = '5.00' and resumo->>'status' = 'fechada'
                          from public.caixa_sessoes where id = :'bf_s'),
  'backfill: sessão fechada sem resumo ganha resumo e valor_esperado 55');
select pg_temp.esperar((select valor from public._bloco2_antes
                         where tabela = 'caixa_sessoes' and id = :'bf_s'::uuid and coluna = 'valor_esperado') = 999,
  'backfill: o valor_esperado antigo (999) fica em _bloco2_antes');
select resumo as bf_res from public.caixa_sessoes where id = :'bf_s' \gset
select public.bloco2_migrar_caixas() as bf_r2 \gset
select pg_temp.esperar((:'bf_r2'::jsonb->>'caixa_sessoes_resumo')::int = 0
    and (select resumo = :'bf_res'::jsonb and valor_esperado = 55 from public.caixa_sessoes where id = :'bf_s'),
  'backfill: rodar de novo não muda nada');
select pg_temp.esperar(not has_function_privilege('authenticated', 'public.bloco2_migrar_caixas()', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.caixa_calcular(uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.caixa_lancar_entregas_recebidas(uuid)', 'EXECUTE'),
  'backfill: bloco2_migrar_caixas, caixa_calcular e caixa_lancar_entregas_recebidas são internas');


-- ===================== FIADO (Task 8) =====================
-- Pagamento de fiado: forma obrigatória, caixa aberto e chave única contra clique duplo.
-- Cliente próprio desta seção (L1), devendo 83.
select pg_temp.como('postgres');
\set fx_cli '00000000-0000-0000-0000-00000000f801'
\set fx_cli2 '00000000-0000-0000-0000-00000000f802'
\set fx_k '00000000-0000-0000-0000-00000000f8a1'
insert into public.clientes (id, nome, deposito_id, pode_comprar_fiado) values
  (:'fx_cli', 'Fiado Oito', :'L1', true),
  (:'fx_cli2', 'Fiado Oito B', :'L1', true);
insert into public.cliente_lancamentos (cliente_id, tipo, valor, descricao, forma_pagamento, deposito_id)
  values (:'fx_cli', 'debito', 83, 'compra antiga', 'fiado', :'L1');
select pg_temp.esperar(not exists (select 1 from public.caixa_sessoes where deposito_id = :'L1' and status = 'aberta'),
  'fiado: (fixture) L1 sem caixa aberto');

select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 30, 'dinheiro', %L)$q$, :'fx_cli', :'fx_k'))
    = 'Abra o caixa antes de receber o fiado.',
  'fiado: sem caixa aberto é recusado');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 30, 'dinheiro', null)$q$, :'fx_cli'))
    = 'Chave do pagamento ausente.',
  'fiado: sem chave é recusado');
select public.abrir_caixa(0) as fx_s \gset

-- Forma e valor.
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 30, null, gen_random_uuid())$q$, :'fx_cli'))
    = 'Informe a forma de pagamento.',
  'fiado: sem forma é recusado');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 30, 'fiado', gen_random_uuid())$q$, :'fx_cli'))
    = 'Informe a forma de pagamento.',
  'fiado: forma fiado é recusada');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 30, 'sem_forma', gen_random_uuid())$q$, :'fx_cli'))
    = 'Informe a forma de pagamento.',
  'fiado: forma sem_forma é recusada');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 0, 'pix', gen_random_uuid())$q$, :'fx_cli'))
    = 'Valor inválido.',
  'fiado: valor 0 é recusado');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, -5, 'pix', gen_random_uuid())$q$, :'fx_cli'))
    = 'Valor inválido.',
  'fiado: valor negativo é recusado');

-- Pagar 30 em dinheiro com a chave K.
select public.registrar_pagamento_fiado(:'fx_cli', 30, 'dinheiro', :'fx_k') as fx_r1 \gset
select pg_temp.esperar((:'fx_r1'::jsonb->>'repetido')::boolean = false and (:'fx_r1'::jsonb->>'saldo_depois')::numeric = 53,
  'fiado: pagar 30 com saldo 83 deixa 53, não repetido');
select pg_temp.esperar((select tipo = 'credito' and valor = 30 and forma_pagamento = 'dinheiro' and chave = :'fx_k'::uuid
                               and created_by = pg_temp.pessoa('caixa1') and venda_id is null and deposito_id = :'L1'::uuid
                          from public.cliente_lancamentos where id = (:'fx_r1'::jsonb->>'lancamento_id')::uuid),
  'fiado: o crédito é gravado com a forma, a chave e quem fez');
select pg_temp.esperar((select count(*) = 1 and bool_and(tipo = 'entrada' and forma = 'dinheiro' and valor = 30 and sessao_id = :'fx_s'::uuid)
                          from public.caixa_movimentos where cliente_lancamento_id = (:'fx_r1'::jsonb->>'lancamento_id')::uuid),
  'fiado: uma entrada em dinheiro no caixa aberto, ligada ao lançamento');

-- De novo com K: devolve o mesmo, sem gravar nada.
select public.registrar_pagamento_fiado(:'fx_cli', 30, 'dinheiro', :'fx_k') as fx_r2 \gset
select pg_temp.esperar((:'fx_r2'::jsonb->>'repetido')::boolean = true
    and :'fx_r2'::jsonb->>'lancamento_id' = :'fx_r1'::jsonb->>'lancamento_id'
    and (:'fx_r2'::jsonb->>'saldo_depois')::numeric = 53,
  'fiado: a mesma chave devolve o mesmo lançamento com repetido = true');
select pg_temp.esperar((select count(*) from public.cliente_lancamentos where cliente_id = :'fx_cli') = 2
    and (select count(*) from public.caixa_movimentos m join public.cliente_lancamentos l on l.id = m.cliente_lancamento_id
          where l.cliente_id = :'fx_cli') = 1,
  'fiado: a chave repetida não grava lançamento nem movimento');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 30, 'dinheiro', %L)$q$, :'fx_cli2', :'fx_k'))
    = 'Chave do pagamento já usada.',
  'fiado: a chave de um pagamento não serve para outro cliente');

-- Pagar mais do que deve: aceito, vira crédito do cliente.
select public.registrar_pagamento_fiado(:'fx_cli', 100, 'dinheiro', gen_random_uuid()) as fx_r3 \gset
select pg_temp.esperar((:'fx_r3'::jsonb->>'saldo_depois')::numeric = -47,
  'fiado: pagar 100 com saldo 53 é aceito e deixa -47 (crédito)');

-- Pix: entra no fiado recebido em pix e não muda o esperado na gaveta.
select pg_temp.esperar(public.caixa_resumo(:'fx_s')->>'esperado_gaveta' = '130.00'
    and public.caixa_resumo(:'fx_s')->'fiado_recebido'->>'dinheiro' = '130.00',
  'fiado: o dinheiro recebido (30 + 100) entra no esperado na gaveta');
select public.registrar_pagamento_fiado(:'fx_cli', 12.5, 'pix', gen_random_uuid(), 'pix do mês') as fx_r4 \gset
select pg_temp.esperar(public.caixa_resumo(:'fx_s')->'fiado_recebido'->>'pix' = '12.50'
    and public.caixa_resumo(:'fx_s')->>'esperado_gaveta' = '130.00',
  'fiado: em pix, caixa_resumo mostra fiado_recebido.pix e não muda o esperado_gaveta');
select pg_temp.esperar((select descricao = 'pix do mês' and forma_pagamento = 'pix'
                          from public.cliente_lancamentos where id = (:'fx_r4'::jsonb->>'lancamento_id')::uuid),
  'fiado: a descrição informada é gravada');

-- Quem pode chamar.
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 5, 'pix', gen_random_uuid())$q$, :'fx_cli'))
    = 'Você não tem permissão para isso.',
  'fiado: cliente não registra pagamento');
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 5, 'pix', gen_random_uuid())$q$, :'fx_cli'))
    = 'Você não tem permissão para isso.',
  'fiado: entregador não registra pagamento');
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 5, 'pix', gen_random_uuid())$q$, :'fx_cli')) is not null,
  'fiado: caixa2 (L2) não registra pagamento para cliente da L1');
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.erro(format($q$select public.registrar_pagamento_fiado(%L, 5, 'pix', gen_random_uuid())$q$, :'fx_cli'))
    like 'permission denied%',
  'fiado: anon não executa');
select pg_temp.como('postgres');
select pg_temp.esperar(has_function_privilege('authenticated', 'public.registrar_pagamento_fiado(uuid, numeric, text, uuid, text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.registrar_pagamento_fiado(uuid, numeric, text, uuid, text)', 'EXECUTE')
    and to_regprocedure('public.registrar_pagamento_fiado(uuid, numeric, text, text)') is null,
  'fiado: só authenticated executa a assinatura nova, e a antiga não existe mais');
select pg_temp.esperar(not has_function_privilege('authenticated', 'public.bloco2_migrar_fiado()', 'EXECUTE')
    and not has_function_privilege('anon', 'public.bloco2_migrar_fiado()', 'EXECUTE'),
  'fiado: bloco2_migrar_fiado é interna');

-- Fiado revogado: o débito que compensa um crédito (estorno_de) passa; a compra nova não.
update public.clientes set pode_comprar_fiado = false where id = :'fx_cli';
select pg_temp.esperar(pg_temp.erro(format($q$insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, estorno_de, deposito_id)
    values (%L, 'debito', 12.5, 'pix', %L, %L)$q$, :'fx_cli', :'fx_r4'::jsonb->>'lancamento_id', :'L1')) is null,
  'fiado: com fiado revogado, o débito com estorno_de passa');
select pg_temp.esperar(pg_temp.erro(format($q$insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, deposito_id)
    values (%L, 'debito', 5, 'fiado', %L)$q$, :'fx_cli', :'L1')) = 'Este cliente não está autorizado a comprar fiado.',
  'fiado: com fiado revogado, o débito sem estorno_de continua recusado');
select pg_temp.esperar(pg_temp.erro(format($q$insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, estorno_de, deposito_id)
    values (%L, 'debito', 5, 'fiado', (select id from public.cliente_lancamentos where cliente_id = %L and tipo = 'debito' limit 1), %L)$q$,
    :'fx_cli', :'fx_cli', :'L1')) = 'Estorno de fiado inválido.',
  'fiado: estorno_de de um débito não libera a compra');
select pg_temp.esperar(pg_temp.erro(format($q$insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, estorno_de, deposito_id)
    values (%L, 'debito', 5, 'pix', %L, %L)$q$, :'fx_cli2', :'fx_r4'::jsonb->>'lancamento_id', :'L1')) = 'Estorno de fiado inválido.',
  'fiado: estorno_de de crédito de outro cliente não libera a compra');
-- O estorno_de tem teto: a soma dos débitos que compensam um crédito não passa do valor dele
-- (crédito fx_r4 = 12,50), no INSERT e no UPDATE.
select pg_temp.esperar(pg_temp.erro(format($q$insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, estorno_de, deposito_id)
    values (%L, 'debito', 12.51, 'pix', %L, %L)$q$, :'fx_cli', :'fx_r4'::jsonb->>'lancamento_id', :'L1'))
    = 'O estorno passa do valor do pagamento (resta R$ 12,50).',
  'fiado: débito com estorno_de maior que o crédito é recusado');
select pg_temp.esperar(pg_temp.erro(format($q$do $d$ begin
    insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, estorno_de, deposito_id)
      values (%1$L, 'debito', 10, 'pix', %2$L, %3$L);
    begin
      insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, estorno_de, deposito_id)
        values (%1$L, 'debito', 2.51, 'pix', %2$L, %3$L);
      raise exception 'segundo estorno acima do resto passou';
    exception when others then
      if sqlerrm <> 'O estorno passa do valor do pagamento (resta R$ 2,50).' then raise; end if;
    end;
    insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, estorno_de, deposito_id)
      values (%1$L, 'debito', 2.50, 'pix', %2$L, %3$L);
  end $d$$q$, :'fx_cli', :'fx_r4'::jsonb->>'lancamento_id', :'L1')) is null,
  'fiado: segundo estorno acima do resto é recusado; o que cabe exato passa');
select pg_temp.esperar(pg_temp.erro(format($q$do $d$ declare d uuid; begin
    insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, estorno_de, deposito_id)
      values (%1$L, 'debito', 5, 'pix', %2$L, %3$L) returning id into d;
    update public.cliente_lancamentos set valor = 12.50 where id = d;
    update public.cliente_lancamentos set valor = 12.51 where id = d;
  end $d$$q$, :'fx_cli', :'fx_r4'::jsonb->>'lancamento_id', :'L1'))
    = 'O estorno passa do valor do pagamento (resta R$ 12,50).',
  'fiado: o UPDATE do débito com estorno_de respeita o teto (sem contar a própria linha)');
select pg_temp.esperar(pg_temp.erro(format($q$update public.cliente_lancamentos set estorno_de = %L
    where cliente_id = %L and tipo = 'debito' and descricao = 'compra antiga'$q$, :'fx_r4'::jsonb->>'lancamento_id', :'fx_cli'))
    = 'O estorno passa do valor do pagamento (resta R$ 12,50).',
  'fiado: o UPDATE que liga o débito de 83 a um crédito de 12,50 também respeita o teto');
update public.clientes set pode_comprar_fiado = true where id = :'fx_cli';

-- Formas aceitas no lançamento e chave única por loja.
select pg_temp.esperar(pg_temp.erro(format($q$insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, deposito_id)
    values (%L, 'credito', 5, 'cartao', %L)$q$, :'fx_cli', :'L1')) like '%cliente_lancamentos_forma_pagamento_check%',
  'fiado: forma desconhecida no lançamento é recusada pelo banco');
select pg_temp.esperar(pg_temp.erro(format($q$insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, chave, deposito_id)
    values (%L, 'credito', 5, 'pix', %L, %L)$q$, :'fx_cli', :'fx_k', :'L1')) like '%cliente_lancamentos_chave_unica%',
  'fiado: a mesma chave não entra duas vezes na loja (índice único)');

-- Backfill: pagamento antigo sem forma vira sem_forma (lançamento e movimento) e fica fora do caixa.
insert into public.cliente_lancamentos (id, cliente_id, tipo, valor, descricao, forma_pagamento, deposito_id) values
  ('00000000-0000-0000-0000-00000000f8b1', :'fx_cli', 'credito', 7, 'Pagamento antigo', null, :'L1'),
  ('00000000-0000-0000-0000-00000000f8b2', :'fx_cli', 'credito', 3, 'Correção antiga', null, :'L1');
update public.cliente_lancamentos set venda_id = (select id from public.vendas where deposito_id = :'L1' limit 1)
 where id = '00000000-0000-0000-0000-00000000f8b2';
insert into public.caixa_movimentos (id, sessao_id, tipo, valor, cliente_lancamento_id, deposito_id)
  values ('00000000-0000-0000-0000-00000000f8c1', :'fx_s', 'entrada', 7, '00000000-0000-0000-0000-00000000f8b1', :'L1');
select public.bloco2_migrar_fiado() as fx_bf1 \gset
select pg_temp.esperar((select forma_pagamento = 'sem_forma' from public.cliente_lancamentos where id = '00000000-0000-0000-0000-00000000f8b1')
    and (select forma = 'sem_forma' from public.caixa_movimentos where id = '00000000-0000-0000-0000-00000000f8c1'),
  'fiado: backfill: o pagamento antigo sem forma ficou sem_forma, e o movimento dele também');
select pg_temp.esperar((select forma_pagamento is null from public.cliente_lancamentos where id = '00000000-0000-0000-0000-00000000f8b2'),
  'fiado: backfill: crédito de venda sem forma não muda');
select pg_temp.esperar((:'fx_bf1'::jsonb->>'cliente_lancamentos')::int >= 1 and (:'fx_bf1'::jsonb->>'caixa_movimentos')::int >= 1,
  'fiado: backfill: devolve as contagens');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(public.caixa_resumo(:'fx_s')->>'esperado_gaveta' = '130.00'
    and public.caixa_resumo(:'fx_s')->'fiado_recebido'->>'dinheiro' = '130.00',
  'fiado: backfill: o pagamento antigo sem forma não entra no caixa');
select pg_temp.como('postgres');
select public.bloco2_migrar_fiado() as fx_bf2 \gset
select pg_temp.esperar((:'fx_bf2'::jsonb->>'cliente_lancamentos')::int = 0 and (:'fx_bf2'::jsonb->>'caixa_movimentos')::int = 0,
  'fiado: backfill: rodar de novo não muda nada');
delete from public.caixa_movimentos where id = '00000000-0000-0000-0000-00000000f8c1';

select pg_temp.como('caixa1', 'L1');
select public.fechar_caixa(:'fx_s', 130);


-- ===================== CANCELAR (Task 9) =====================
-- Cancelar desfaz tudo junto: pagamentos, caixa (estorno), fiado (crédito com estorno_de) e
-- estoque. Nada é apagado. Caixa aberto com 100 na L1.
select pg_temp.como('postgres');
delete from public.vendas where deposito_id = :'L1' and status = 'aberta';
-- Esperado na gaveta do caixa (lido como postgres, sem depender da persona).
create function pg_temp.esperado(s uuid) returns numeric language sql security definer as $$
  select (public.caixa_calcular(s)->>'esperado_gaveta')::numeric
$$;
-- Correção autorizada como o servidor (service_role): caixa1 opera na L1 com o código.
create function pg_temp.corrigir(token text, dados jsonb, motivo text) returns uuid
language sql security definer as $$
  select public.caixa_corrigir_autorizado(encode(extensions.digest(token, 'sha256'), 'hex'),
    '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000a1', dados, motivo)
$$;
select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(100) as cv_s1 \gset

-- Comanda aberta: a equipe cancela sem autorização; não há dinheiro lançado.
select pg_temp.venda('mesa', pg_temp.itens51()) as cv_a \gset
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L)', :'cv_a')) is null,
  'cancelar: caixa1 cancela a comanda aberta sem autorização');
select public.cancelar_venda(:'cv_a');
select pg_temp.esperar((select status = 'cancelada' and cancelada_em is not null from public.vendas where id = :'cv_a')
    and not exists (select 1 from public.caixa_movimentos where venda_id = :'cv_a')
    and not exists (select 1 from public.estoque_movimentos where venda_id = :'cv_a'),
  'cancelar: comanda aberta fica cancelada, sem movimento de caixa nem de estoque');

-- Balcão pix 20 + dinheiro 31.
select pg_temp.venda('balcao', pg_temp.itens51()) as cv_b \gset
select public.finalizar_venda(:'cv_b', '[{"forma":"pix","valor":20},{"forma":"dinheiro","valor":31,"recebido":50}]');
select pg_temp.esperado(:'cv_s1') as cv_esp0 \gset
select estoque_atual as cv_cerv0 from public.produtos where id = :'cerv' \gset
select estoque_atual as cv_porc0 from public.produtos where id = :'porc' \gset
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L, %L)', :'cv_b', 'ab')) = 'Informe o motivo do cancelamento.',
  'cancelar: motivo curto é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L)', :'cv_b')) = 'Informe o motivo do cancelamento.',
  'cancelar: sem motivo é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L, %L)', :'cv_b', 'cliente desistiu'))
    = 'Esta operação precisa de autorização do gerente: Cancelamento de venda finalizada.',
  'cancelar: caixa1 sem código é recusado com o motivo do gerente');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L, %L)', :'cv_b', 'cliente desistiu')) = 'Você não tem permissão para isso.',
  'cancelar: cliente não cancela');
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L, %L)', :'cv_b', 'cliente desistiu')) = 'Você não tem permissão para isso.',
  'cancelar: entregador não cancela');
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L, %L)', :'cv_b', 'cliente desistiu')) is not null,
  'cancelar: caixa2 (L2) não cancela venda da L1');
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'cv_b', 'cliente desistiu') as cv_rb \gset
select pg_temp.esperar(:'cv_rb' = :'cv_b', 'cancelar: devolve o id da venda');
select pg_temp.esperar((select status = 'cancelada' and cancelada_em is not null and cancelada_sessao_id = :'cv_s1'::uuid
                          from public.vendas where id = :'cv_b'),
  'cancelar: venda cancelada, com a data e o caixa do cancelamento');
select pg_temp.esperar((select array_agg(e.forma || ':' || e.valor order by e.forma) from public.caixa_movimentos e
                          join public.caixa_movimentos o on o.id = e.estorno_de and o.tipo = 'venda' and o.venda_id = :'cv_b'::uuid
                         where e.tipo = 'estorno' and e.venda_id = :'cv_b' and e.sessao_id = :'cv_s1'::uuid and not e.na_rua)
    = '{dinheiro:31.00,pix:20.00}',
  'cancelar: 2 estornos (pix 20, dinheiro 31) ligados aos movimentos originais, fora da rua');
select pg_temp.esperar((select count(*) from public.caixa_movimentos where venda_id = :'cv_b' and tipo = 'venda') = 2,
  'cancelar: os movimentos originais continuam no banco');
select pg_temp.esperar((select bool_and(estornado_em is not null and estorno_motivo like 'Cancelamento da venda #% cliente desistiu') and count(*) = 2
                          from public.venda_pagamentos where venda_id = :'cv_b'),
  'cancelar: os 2 venda_pagamentos ficam estornados, com o motivo');
select pg_temp.esperar((select estoque_atual from public.produtos where id = :'cerv') = :'cv_cerv0'::numeric + 2
    and (select estoque_atual from public.produtos where id = :'porc') = :'cv_porc0'::numeric + 1,
  'cancelar: o estoque volta (Cerveja +2, Porção +1)');
select pg_temp.esperar((select count(*) from public.estoque_movimentos
                         where venda_id = :'cv_b' and motivo = 'cancelamento' and tipo = 'entrada') = 2,
  'cancelar: 2 estoque_movimentos de entrada com motivo cancelamento');
select pg_temp.esperar(pg_temp.esperado(:'cv_s1') = :'cv_esp0'::numeric - 31,
  'cancelar: o esperado na gaveta fica 31 menor');
select pg_temp.como('postgres');
select pg_temp.esperar((select count(*) = 1 and bool_and(antes is not null and depois is not null and motivo = 'cliente desistiu'
                                                    and responsavel_id = pg_temp.pessoa('gerente1'))
                          from public.caixa_auditoria where registro_id = :'cv_b' and acao = 'cancelar'),
  'cancelar: caixa_auditoria grava acao cancelar com antes e depois');
select (select count(*) from public.caixa_movimentos where venda_id = :'cv_b') as cv_nm,
       (select count(*) from public.estoque_movimentos where venda_id = :'cv_b') as cv_ne \gset
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(public.cancelar_venda(:'cv_b', 'de novo') = :'cv_b'::uuid
    and (select count(*) from public.caixa_movimentos where venda_id = :'cv_b') = :'cv_nm'::int
    and (select count(*) from public.estoque_movimentos where venda_id = :'cv_b') = :'cv_ne'::int,
  'cancelar: chamar de novo devolve o id sem novos lançamentos');

-- cancelar: dinheiro maior que a gaveta (caixa1 com o código do gerente).
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('balcao', pg_temp.itens51()) as cv_g \gset
select public.finalizar_venda(:'cv_g', '[{"forma":"pix","valor":20},{"forma":"dinheiro","valor":31}]');
select pg_temp.esperado(:'cv_s1') - 10 as cv_sang \gset
select public.caixa_movimentar('sangria', :'cv_sang', 'banco');
select pg_temp.esperar(pg_temp.esperado(:'cv_s1') = 10, 'cancelar: (fixture) a gaveta fica com 10');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'cv_g', 'cancelar', '{cancelamento}') as cv_tokg \gset
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L, %L, %L)', :'cv_g', 'cliente desistiu', :'cv_tokg'))
    = 'O caixa não tem dinheiro suficiente para devolver R$ 31,00.',
  'cancelar: dinheiro maior que a gaveta');
select pg_temp.esperar((select status from public.vendas where id = :'cv_g') = 'finalizada'
    and not exists (select 1 from public.caixa_movimentos where venda_id = :'cv_g' and tipo = 'estorno'),
  'cancelar: a recusa não deixa nada gravado');
select public.caixa_movimentar('suprimento', 100, 'troco');
select public.cancelar_venda(:'cv_g', 'cliente desistiu', :'cv_tokg');
select pg_temp.esperar((select status from public.vendas where id = :'cv_g') = 'cancelada',
  'cancelar: caixa1 com o código do gerente cancela');
select pg_temp.como('postgres');
select pg_temp.esperar((select usado_em is not null from public.caixa_autorizacoes
                         where token_hash = encode(extensions.digest(:'cv_tokg', 'sha256'), 'hex'))
    and (select responsavel_id = pg_temp.pessoa('gerente1') from public.caixa_auditoria where registro_id = :'cv_g' and acao = 'cancelar'),
  'cancelar: o código foi usado e a auditoria tem o gerente como responsável');

-- cancelar: entrega na rua não tira da gaveta.
select pg_temp.como('caixa1', 'L1');
select pg_temp.entrega17() as cv_e1 \gset
select pg_temp.esperado(:'cv_s1') as cv_esp1 \gset
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'cv_e1', 'cliente não estava');
select pg_temp.esperar((select na_rua from public.caixa_movimentos where venda_id = :'cv_e1' and tipo = 'estorno'),
  'cancelar: entrega na rua: o estorno tem na_rua = true');
select pg_temp.esperar(pg_temp.esperado(:'cv_s1') = :'cv_esp1'::numeric,
  'cancelar: entrega na rua não tira da gaveta');
select pg_temp.esperar((select status from public.entregas where venda_id = :'cv_e1') = 'cancelada'
    and (select status from public.vendas where id = :'cv_e1') = 'cancelada',
  'cancelar: a venda e a entrega ficam canceladas');
select pg_temp.esperar(public.caixa_resumo(:'cv_s1')->'na_rua'->>'total' = '0.00',
  'cancelar: a entrega cancelada sai de na_rua');

-- entrega cancelada, depois venda cancelada: esperado não muda (e a gaveta com pouco dinheiro não recusa).
select pg_temp.como('caixa1', 'L1');
select pg_temp.entrega17() as cv_e2 \gset
update public.entregas set status = 'cancelada' where venda_id = :'cv_e2';
select pg_temp.esperado(:'cv_s1') - 5 as cv_sang2 \gset
select public.caixa_movimentar('sangria', :'cv_sang2', 'banco');
select pg_temp.esperar(pg_temp.esperado(:'cv_s1') = 5, 'cancelar: (fixture) a gaveta fica com 5');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L, %L)', :'cv_e2', 'entrega não saiu')) is null,
  'entrega cancelada, depois venda cancelada: sem recusa de dinheiro insuficiente');
select public.cancelar_venda(:'cv_e2', 'entrega não saiu');
select pg_temp.esperar(pg_temp.esperado(:'cv_s1') = 5
    and (select na_rua from public.caixa_movimentos where venda_id = :'cv_e2' and tipo = 'estorno'),
  'entrega cancelada, depois venda cancelada: esperado não muda');
select pg_temp.como('caixa1', 'L1');
select public.caixa_movimentar('suprimento', 100, 'troco');

-- Venda de entrega cuja entrega foi cancelada antes de finalizar: finalizar é recusado (o dinheiro
-- não viria para a gaveta).
select pg_temp.venda('entrega', format('[["%s", 2]]', :'refr')::jsonb) as cv_ec \gset
insert into public.entregas (venda_id, destinatario, logradouro, status, deposito_id)
  values (:'cv_ec', 'Fulano', 'Rua A', 'pendente', :'L1');
select pg_temp.como('postgres');
select public.venda_gravar_taxa_calculada(:'cv_ec', 5);
select pg_temp.como('caixa1', 'L1');
update public.entregas set status = 'cancelada' where venda_id = :'cv_ec';
select pg_temp.esperar(pg_temp.erro(format($q$select public.finalizar_venda(%L, '[{"forma":"dinheiro","valor":17}]', 0, 5)$q$, :'cv_ec'))
    = 'A entrega desta venda foi cancelada. Cancele a venda.',
  'cancelar: finalizar venda de entrega com a entrega cancelada é recusado');
select public.cancelar_venda(:'cv_ec');

-- cancelar: venda de entrega já entregue (dinheiro já no caixa).
select pg_temp.entrega17() as cv_e3 \gset
update public.entregas set status = 'entregue', entregue_em = now() where venda_id = :'cv_e3';
select pg_temp.esperado(:'cv_s1') as cv_esp3 \gset
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'cv_e3', 'produto errado');
select pg_temp.esperar((select status from public.vendas where id = :'cv_e3') = 'cancelada'
    and (select status from public.entregas where venda_id = :'cv_e3') = 'cancelada',
  'cancelar: venda de entrega já entregue: venda e entrega canceladas');
select pg_temp.esperar((select not na_rua from public.caixa_movimentos where venda_id = :'cv_e3' and tipo = 'estorno')
    and pg_temp.esperado(:'cv_s1') = :'cv_esp3'::numeric - 17,
  'cancelar: venda de entrega já entregue: estorno fora da rua e esperado 17 menor');
select pg_temp.como('caixa1', 'L1');
select pg_temp.entrega17() as cv_e4 \gset
update public.entregas set status = 'entregue', entregue_em = now() where venda_id = :'cv_e4';
select pg_temp.esperar(pg_temp.erro(format($q$update public.entregas set status = 'cancelada' where venda_id = %L$q$, :'cv_e4'))
    = 'A entrega já foi concluída e o dinheiro já entrou no caixa.',
  'cancelar: a entrega entregue não é cancelada direto');

-- Venda de caixa já fechado, cancelada com outro caixa aberto.
select pg_temp.venda('balcao', pg_temp.itens51()) as cv_f \gset
select public.finalizar_venda(:'cv_f', '[{"forma":"dinheiro","valor":51}]');
select pg_temp.como('gerente1', 'L1');
select public.fechar_caixa(:'cv_s1', pg_temp.esperado(:'cv_s1'));
select resumo as cv_res1 from public.caixa_sessoes where id = :'cv_s1' \gset
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L, %L)', :'cv_f', 'lançada errada'))
    = 'Abra o caixa para cancelar uma venda finalizada.',
  'cancelar: sem caixa aberto é recusado');
select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(100) as cv_s2 \gset
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'cv_f', 'lançada errada');
select pg_temp.esperar((select sessao_id = :'cv_s2'::uuid from public.caixa_movimentos where venda_id = :'cv_f' and tipo = 'estorno')
    and (select cancelada_sessao_id = :'cv_s2'::uuid from public.vendas where id = :'cv_f'),
  'cancelar: venda de caixa fechado: o estorno vai para o caixa aberto');
select pg_temp.esperar((select resumo = :'cv_res1'::jsonb from public.caixa_sessoes where id = :'cv_s1')
    and public.caixa_resumo(:'cv_s1') = :'cv_res1'::jsonb,
  'cancelar: o resumo do caixa fechado não muda');
select pg_temp.esperar(public.caixa_resumo(:'cv_s2')->'estornos'->>'de_outros_caixas' = '51.00'
    and pg_temp.esperado(:'cv_s2') = 49,
  'cancelar: o caixa aberto mostra 51,00 em estornos de vendas de outros caixas');

-- Fiado com cliente revogado: o crédito que compensa passa e o saldo volta.
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('balcao', format('[["%s", 1], ["%s", 1]]', :'porc', :'cerv')::jsonb, :'cliA') as cv_fi \gset
select public.finalizar_venda(:'cv_fi', '[{"forma":"fiado","valor":43}]');
select pg_temp.como('postgres');
select public.cliente_saldo_fiado(:'cliA') as cv_saldo0 \gset
update public.clientes set pode_comprar_fiado = false where id = :'cliA';
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'cv_fi', 'cliente devolveu');
select pg_temp.como('postgres');
select pg_temp.esperar((select count(*) = 1 and bool_and(c.valor = 43 and c.forma_pagamento = 'fiado' and d.tipo = 'debito'
                                                    and d.venda_id = :'cv_fi'::uuid and d.valor = 43)
                          from public.cliente_lancamentos c join public.cliente_lancamentos d on d.id = c.estorno_de
                         where c.venda_id = :'cv_fi' and c.tipo = 'credito'),
  'cancelar: fiado revogado: um crédito de 43 compensando o débito da venda (estorno_de)');
select pg_temp.esperar(public.cliente_saldo_fiado(:'cliA') = :'cv_saldo0'::numeric - 43
    and (select count(*) from public.cliente_lancamentos where venda_id = :'cv_fi' and tipo = 'debito') = 1,
  'cancelar: fiado revogado: o saldo volta e o débito continua no histórico');
update public.clientes set pode_comprar_fiado = true where id = :'cliA';
select pg_temp.esperar(has_function_privilege('authenticated', 'public.cancelar_venda(uuid, text, text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.cancelar_venda(uuid, text, text)', 'EXECUTE')
    and to_regprocedure('public.cancelar_venda(uuid)') is null
    and not has_function_privilege('authenticated', 'public.venda_estornar(uuid, uuid, uuid, text, text, boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.venda_estorno_na_rua(uuid)', 'EXECUTE'),
  'cancelar: só authenticated executa cancelar_venda nova; venda_estornar e venda_estorno_na_rua são internas');


-- ===================== REABRIR (Task 9) =====================
-- "Voltar" lança estornos em vez de apagar; finalizar de novo vale só a nova forma.
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('balcao', pg_temp.itens51()) as rb_v \gset
select public.finalizar_venda(:'rb_v', '[{"forma":"pix","valor":20},{"forma":"dinheiro","valor":31}]');
select count(*) as rb_n0 from public.caixa_movimentos where venda_id = :'rb_v' \gset
select public.venda_reabrir_direto(:'rb_v');
select pg_temp.esperar((select status from public.vendas where id = :'rb_v') = 'aberta',
  'reabrir: a venda volta para aberta');
select pg_temp.esperar((select count(*) from public.caixa_movimentos where venda_id = :'rb_v' and tipo = 'estorno') = 2
    and (select count(*) from public.caixa_movimentos where venda_id = :'rb_v' and tipo = 'venda') = 2
    and (select count(*) from public.caixa_movimentos where venda_id = :'rb_v') = :'rb_n0'::int + 2,
  'reabrir: 2 estornos e nenhum caixa_movimentos apagado');
select pg_temp.esperar((select bool_and(estornado_em is not null) from public.venda_pagamentos where venda_id = :'rb_v'),
  'reabrir: os pagamentos ficam estornados');
select pg_temp.esperar((select count(*) from public.estoque_movimentos where venda_id = :'rb_v' and motivo = 'reabertura') = 2,
  'reabrir: o estoque volta com motivo reabertura');
select public.finalizar_venda(:'rb_v', '[{"forma":"dinheiro","valor":51}]');
select pg_temp.esperar(public.caixa_resumo(:'cv_s2')->'por_forma'->>'dinheiro' = '51.00'
    and public.caixa_resumo(:'cv_s2')->'por_forma'->>'pix' = '0.00',
  'reabrir: finalizar de novo com dinheiro 51: por forma dinheiro 51 e pix 0');
select pg_temp.esperar((select count(*) from public.venda_pagamentos where venda_id = :'rb_v' and estornado_em is null) = 1,
  'reabrir: só o pagamento novo fica ativo');


-- ===================== CORREÇÃO (Task 9) =====================
-- Correção autorizada só por lançamentos novos: nenhum UPDATE nem DELETE no dinheiro.
select pg_temp.como('caixa1', 'L1');
select public.caixa_movimentar('suprimento', 10, 'troco errado') as co_sup \gset
select pg_temp.esperado(:'cv_s2') as co_esp0 \gset
select pg_temp.autorizar('caixa1', 'gerente1', 'movimento', :'co_sup', 'excluir', '{}') as co_t1 \gset
select pg_temp.corrigir(:'co_t1', null, 'lançado errado');
select pg_temp.esperar((select count(*) from public.caixa_movimentos where estorno_de = :'co_sup' and tipo = 'estorno' and valor = 10) = 1
    and pg_temp.esperado(:'cv_s2') = :'co_esp0'::numeric - 10
    and (select valor = 10 and tipo = 'suprimento' from public.caixa_movimentos where id = :'co_sup'),
  'correção: excluir suprimento de 10 grava um estorno, o esperado fica 10 menor e o suprimento continua');
select pg_temp.autorizar('caixa1', 'gerente1', 'movimento', :'co_sup', 'excluir', '{}') as co_t1b \gset
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, null, %L)', :'co_t1b', 'de novo')) = 'Este movimento já foi estornado.',
  'correção: o mesmo movimento não é estornado duas vezes');

-- Recebimento de fiado de 30 corrigido para 25.
select public.registrar_pagamento_fiado(:'cliA', 30, 'dinheiro', gen_random_uuid()) as co_pf \gset
select id as co_mpf from public.caixa_movimentos where cliente_lancamento_id = (:'co_pf'::jsonb->>'lancamento_id')::uuid \gset
select pg_temp.como('postgres');
select public.cliente_saldo_fiado(:'cliA') as co_saldo0 \gset
select pg_temp.esperado(:'cv_s2') as co_esp1 \gset
select pg_temp.autorizar('caixa1', 'gerente1', 'movimento', :'co_mpf', 'editar', '{}') as co_t2 \gset
select pg_temp.corrigir(:'co_t2', '{"tipo":"entrada","valor":25,"descricao":"Pagamento de fiado"}', 'valor digitado errado');
select pg_temp.esperar(public.cliente_saldo_fiado(:'cliA') = :'co_saldo0'::numeric + 5,
  'correção: editar recebimento de fiado de 30 para 25 deixa o saldo do cliente +5');
select pg_temp.esperar((select valor from public.cliente_lancamentos where id = (:'co_pf'::jsonb->>'lancamento_id')::uuid) = 30
    and (select valor from public.caixa_movimentos where id = :'co_mpf') = 30,
  'correção: nenhum UPDATE: o crédito e o movimento originais continuam com 30');
select pg_temp.esperar((select count(*) from public.cliente_lancamentos
                         where estorno_de = (:'co_pf'::jsonb->>'lancamento_id')::uuid and tipo = 'debito' and valor = 30) = 1
    and (select count(*) from public.caixa_movimentos m join public.cliente_lancamentos l on l.id = m.cliente_lancamento_id
          where m.tipo = 'entrada' and m.valor = 25 and l.tipo = 'credito' and l.valor = 25 and l.cliente_id = :'cliA'::uuid
            and m.sessao_id = :'cv_s2'::uuid) = 1
    and pg_temp.esperado(:'cv_s2') = :'co_esp1'::numeric - 5,
  'correção: débito com estorno_de de 30, crédito e entrada novos de 25, esperado 5 menor');

-- Editar uma venda para dois pagamentos.
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('balcao', pg_temp.itens51()) as co_v \gset
select public.finalizar_venda(:'co_v', '[{"forma":"dinheiro","valor":51}]');
select pg_temp.esperado(:'cv_s2') as co_esp2 \gset
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'co_v', 'editar', '{}') as co_t3 \gset
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'co_t3',
    format('{"itens":[{"produto_id":"%s","quantidade":2,"preco_unitario":8},{"produto_id":"%s","quantidade":1,"preco_unitario":35}],"cliente_id":null,"pagamentos":[{"forma":"pix","valor":21}],"desconto":0,"taxa_entrega":0,"servico":false,"observacoes":""}', :'cerv', :'porc'),
    'forma errada')) = 'A soma dos pagamentos (R$ 21,00) não bate com o total (R$ 51,00).',
  'correção: editar venda com soma diferente do total é recusado');
select pg_temp.corrigir(:'co_t3',
  format('{"itens":[{"produto_id":"%s","quantidade":2,"preco_unitario":8},{"produto_id":"%s","quantidade":1,"preco_unitario":35}],"cliente_id":null,"pagamentos":[{"forma":"pix","valor":21},{"forma":"dinheiro","valor":30}],"desconto":0,"taxa_entrega":0,"servico":false,"observacoes":""}', :'cerv', :'porc')::jsonb,
  'forma errada');
select pg_temp.esperar((select count(*) from public.venda_pagamentos where venda_id = :'co_v' and estornado_em is null) = 2
    and (select count(*) from public.venda_pagamentos where venda_id = :'co_v' and estornado_em is not null) = 1,
  'correção: editar venda para dois pagamentos deixa 2 venda_pagamentos ativos');
select pg_temp.esperar((select status = 'finalizada' and forma_pagamento = 'misto' and total = 51 from public.vendas where id = :'co_v')
    and pg_temp.esperado(:'cv_s2') = :'co_esp2'::numeric - 21,
  'correção: a venda fica misto com total 51 e o esperado perde os 21 que viraram pix');

-- Mesa com serviço: o total gravado inclui a taxa de serviço (como vendas.total).
select pg_temp.venda('mesa', pg_temp.itens65()) as co_m \gset
select public.finalizar_venda(:'co_m', '[{"forma":"pix","valor":71.5}]', 0, 0, true);
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'co_m', 'editar', '{}') as co_t4 \gset
select pg_temp.corrigir(:'co_t4',
  format('{"itens":[{"produto_id":"%s","quantidade":3,"preco_unitario":8},{"produto_id":"%s","quantidade":1,"preco_unitario":35},{"produto_id":"%s","quantidade":1,"preco_unitario":6}],"cliente_id":null,"pagamentos":[{"forma":"debito","valor":71.5}],"desconto":0,"taxa_entrega":0,"servico":true,"observacoes":"mesa"}', :'cerv', :'porc', :'refr')::jsonb,
  'cartão errado');
select pg_temp.esperar((select total = 71.50 and taxa_servico = 6.50 and subtotal = 65 and forma_pagamento = 'debito' and observacoes = 'mesa'
                          from public.vendas where id = :'co_m'),
  'correção: editar mesa com serviço grava o total com a taxa (71,50)');

-- Venda de entrega já entregue (dinheiro já no caixa): editar não conta duas vezes; excluir funciona.
select pg_temp.entrega17() as co_e \gset
update public.entregas set status = 'entregue', entregue_em = now() where venda_id = :'co_e';
select pg_temp.esperado(:'cv_s2') as co_esp3 \gset
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'co_e', 'editar', '{}') as co_t5 \gset
select pg_temp.corrigir(:'co_t5',
  format('{"itens":[{"produto_id":"%s","quantidade":3,"preco_unitario":6}],"cliente_id":null,"pagamentos":[{"forma":"dinheiro","valor":23}],"desconto":0,"taxa_entrega":5,"servico":false,"observacoes":""}', :'refr')::jsonb,
  'faltou um refri');
select pg_temp.esperar(pg_temp.esperado(:'cv_s2') = :'co_esp3'::numeric + 6
    and (select total from public.vendas where id = :'co_e') = 23,
  'correção: editar venda de entrega entregue não conta o dinheiro duas vezes (esperado +6)');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'co_e', 'excluir', '{}') as co_t6 \gset
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, null, %L)', :'co_t6', 'venda duplicada')) is null,
  'correção: excluir venda de entrega entregue com dinheiro no caixa funciona');
select pg_temp.corrigir(:'co_t6', null, 'venda duplicada');
select pg_temp.esperar((select status from public.vendas where id = :'co_e') = 'cancelada'
    and (select status from public.entregas where venda_id = :'co_e') = 'cancelada'
    and (select cancelada_sessao_id from public.vendas where id = :'co_e') = :'cv_s2'::uuid
    and pg_temp.esperado(:'cv_s2') = :'co_esp3'::numeric - 17,
  'correção: excluir venda entregue: venda e entrega canceladas e a gaveta perde o dinheiro dela');

-- Reabrir por correção: estornos, pagamentos estornados e a venda aberta.
select pg_temp.venda('balcao', pg_temp.itens51()) as co_r \gset
select public.finalizar_venda(:'co_r', '[{"forma":"pix","valor":51}]');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'co_r', 'reabrir', '{}') as co_t7 \gset
select pg_temp.corrigir(:'co_t7', null, 'item errado');
select pg_temp.esperar((select status from public.vendas where id = :'co_r') = 'aberta'
    and (select count(*) from public.caixa_movimentos where venda_id = :'co_r' and tipo = 'estorno') = 1
    and not exists (select 1 from public.venda_pagamentos where venda_id = :'co_r' and estornado_em is null),
  'correção: reabrir lança o estorno e estorna os pagamentos');

-- ---- Task 9, rodada de correções ----
select pg_temp.como('caixa1', 'L1');
select public.caixa_movimentar('suprimento', 200, 'troco');
-- Itens de 57: 2 Cerveja + 1 Porção + 1 Refri.
create function pg_temp.itens57_json() returns text language sql as $$
  select '[{"produto_id":"00000000-0000-0000-0000-0000000000d3","quantidade":2,"preco_unitario":8},'
      || '{"produto_id":"00000000-0000-0000-0000-0000000000d5","quantidade":1,"preco_unitario":35},'
      || '{"produto_id":"00000000-0000-0000-0000-0000000000d4","quantidade":1,"preco_unitario":6}]'
$$;
create function pg_temp.itens51_json() returns text language sql as $$
  select '[{"produto_id":"00000000-0000-0000-0000-0000000000d3","quantidade":2,"preco_unitario":8},'
      || '{"produto_id":"00000000-0000-0000-0000-0000000000d5","quantidade":1,"preco_unitario":35}]'
$$;

-- Editar depois de uma sangria: só a diferença (+6) conta, não o valor bruto da venda.
select pg_temp.venda('balcao', pg_temp.itens51()) as r1_v \gset
select public.finalizar_venda(:'r1_v', '[{"forma":"dinheiro","valor":51}]');
select pg_temp.esperado(:'cv_s2') - 10 as r1_sang \gset
select public.caixa_movimentar('sangria', :'r1_sang', 'banco');
select pg_temp.esperar(pg_temp.esperado(:'cv_s2') = 10, 'correção: (fixture) a gaveta fica com 10');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'r1_v', 'editar', '{}') as r1_t \gset
select ('{"itens":' || pg_temp.itens57_json() || ',"cliente_id":null,"pagamentos":[{"forma":"dinheiro","valor":57}],"desconto":0,"taxa_entrega":0,"servico":false,"observacoes":""}') as r1_d \gset
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'r1_t', :'r1_d', 'faltou o refri')) is null,
  'correção: editar depois de uma sangria é aceito (só a diferença sai ou entra)');
select pg_temp.corrigir(:'r1_t', :'r1_d'::jsonb, 'faltou o refri');
select pg_temp.esperar(pg_temp.esperado(:'cv_s2') = 16, 'correção: editar depois da sangria deixa a gaveta com 16 (10 + 6)');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'r1_v', 'editar', '{}') as r1_t2 \gset
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'r1_t2',
    '{"itens":' || pg_temp.itens57_json() || ',"cliente_id":null,"pagamentos":[{"forma":"pix","valor":57}],"desconto":0,"taxa_entrega":0,"servico":false,"observacoes":""}',
    'era pix')) = 'O caixa não tem dinheiro suficiente para esta correção (a gaveta ficaria com R$ -41,00).',
  'correção: editar que deixaria a gaveta negativa é recusado (conferência única no fim)');
select public.caixa_movimentar('suprimento', 200, 'troco');

-- Editar um movimento para uma sangria: o efeito líquido não passa do esperado na gaveta.
select public.caixa_movimentar('sangria', 5, 'troco') as r1_sg \gset
select pg_temp.esperado(:'cv_s2') as r1_esp \gset
select pg_temp.autorizar('caixa1', 'gerente1', 'movimento', :'r1_sg', 'editar', '{}') as r1_t3 \gset
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'r1_t3',
    format('{"tipo":"sangria","valor":%s,"descricao":"banco"}', :'r1_esp'::numeric + 5.01), 'valor errado'))
    = format('A sangria passa do dinheiro esperado na gaveta (R$ %s).', replace(to_char(:'r1_esp'::numeric + 5, 'FM999999999990.00'), '.', ',')),
  'correção: editar movimento para sangria acima do esperado (já com o estorno) é recusado');
select pg_temp.corrigir(:'r1_t3', '{"tipo":"sangria","valor":8,"descricao":"banco"}', 'valor errado');
select pg_temp.esperar(pg_temp.esperado(:'cv_s2') = :'r1_esp'::numeric - 3,
  'correção: sangria de 5 corrigida para 8 tira 3 a mais da gaveta');

-- Excluir um suprimento já gasto (ou baixar o valor dele) não deixa a gaveta negativa.
select public.caixa_movimentar('suprimento', 30, 'troco') as r2_sup \gset
select pg_temp.esperado(:'cv_s2') - 10 as r2_sang \gset
select public.caixa_movimentar('sangria', :'r2_sang', 'banco');
select pg_temp.autorizar('caixa1', 'gerente1', 'movimento', :'r2_sup', 'excluir', '{}') as r2_t1 \gset
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, null, %L)', :'r2_t1', 'lançado errado'))
    = 'O caixa não tem dinheiro suficiente para esta correção (a gaveta ficaria com R$ -20,00).',
  'correção: excluir suprimento em dinheiro que deixaria a gaveta negativa é recusado');
select pg_temp.autorizar('caixa1', 'gerente1', 'movimento', :'r2_sup', 'editar', '{}') as r2_t2 \gset
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'r2_t2',
    '{"tipo":"suprimento","valor":5,"descricao":"troco"}', 'valor errado'))
    = 'O caixa não tem dinheiro suficiente para esta correção (a gaveta ficaria com R$ -15,00).',
  'correção: baixar o suprimento abaixo do que já saiu é recusado');
select pg_temp.corrigir(:'r2_t2', '{"tipo":"suprimento","valor":25,"descricao":"troco"}', 'valor errado');
select pg_temp.esperar(pg_temp.esperado(:'cv_s2') = 5, 'correção: baixar o suprimento para 25 deixa 5 na gaveta');
select public.caixa_movimentar('suprimento', 200, 'troco');

-- Cancelar venda paga em dinheiro + fiado.
select pg_temp.venda('balcao', pg_temp.itens51(), :'cliA') as r1_mf \gset
select public.finalizar_venda(:'r1_mf', '[{"forma":"dinheiro","valor":31},{"forma":"fiado","valor":20}]');
select pg_temp.esperado(:'cv_s2') as r1_esp2 \gset
select pg_temp.como('postgres');
select public.cliente_saldo_fiado(:'cliA') as r1_saldo \gset
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'r1_mf', 'cliente desistiu');
select pg_temp.como('postgres');
select pg_temp.esperar((select count(*) from public.caixa_movimentos where venda_id = :'r1_mf' and tipo = 'estorno' and forma = 'dinheiro' and valor = 31) = 1
    and (select count(*) from public.cliente_lancamentos c join public.cliente_lancamentos d on d.id = c.estorno_de
          where c.venda_id = :'r1_mf' and c.tipo = 'credito' and c.valor = 20 and d.tipo = 'debito' and d.valor = 20) = 1
    and public.cliente_saldo_fiado(:'cliA') = :'r1_saldo'::numeric - 20
    and pg_temp.esperado(:'cv_s2') = :'r1_esp2'::numeric - 31,
  'cancelar: dinheiro + fiado: estorno de 31 na gaveta e crédito de 20 compensando o débito');

-- Editar entrega ainda na rua; o entrega_recebida chega depois com o valor novo.
select pg_temp.como('caixa1', 'L1');
select pg_temp.entrega17() as r1_e \gset
select pg_temp.esperado(:'cv_s2') as r1_esp3 \gset
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'r1_e', 'editar', '{}') as r1_t4 \gset
select pg_temp.corrigir(:'r1_t4',
  format('{"itens":[{"produto_id":"%s","quantidade":3,"preco_unitario":6}],"cliente_id":null,"pagamentos":[{"forma":"dinheiro","valor":23}],"desconto":0,"taxa_entrega":5,"servico":false,"observacoes":""}', :'refr')::jsonb,
  'mais um refri');
select pg_temp.esperar((select na_rua from public.caixa_movimentos where venda_id = :'r1_e' and tipo = 'estorno')
    and (select count(*) = 1 and bool_and(na_rua and valor = 23) from public.caixa_movimentos m
          where m.venda_id = :'r1_e' and m.tipo = 'venda' and not exists (select 1 from public.caixa_movimentos e where e.estorno_de = m.id))
    and pg_temp.esperado(:'cv_s2') = :'r1_esp3'::numeric,
  'correção: editar entrega na rua: estorno e movimento novo na rua, gaveta igual');
select pg_temp.esperar(exists (select 1 from jsonb_array_elements(public.caixa_resumo(:'cv_s2')->'na_rua'->'entregas') x
                                where x->>'venda_id' = :'r1_e' and x->>'valor' = '23.00'),
  'correção: editar entrega na rua: na_rua mostra o valor novo (23)');
update public.entregas set status = 'entregue', entregue_em = now() where venda_id = :'r1_e';
select pg_temp.esperar((select count(*) = 1 and bool_and(valor = 23) from public.caixa_movimentos where venda_id = :'r1_e' and tipo = 'entrega_recebida')
    and pg_temp.esperado(:'cv_s2') = :'r1_esp3'::numeric + 23,
  'correção: a entrega concluída depois grava um entrega_recebida de 23 (o valor novo)');

-- Editar para fiado e voltar do fiado.
select pg_temp.venda('balcao', pg_temp.itens51()) as r1_fz \gset
select public.finalizar_venda(:'r1_fz', '[{"forma":"pix","valor":51}]');
select pg_temp.como('postgres');
select public.cliente_saldo_fiado(:'cliA') as r1_saldo2 \gset
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'r1_fz', 'editar', '{}') as r1_t5 \gset
select pg_temp.corrigir(:'r1_t5', ('{"itens":' || pg_temp.itens51_json() || format(',"cliente_id":"%s","pagamentos":[{"forma":"fiado","valor":51}],"desconto":0,"taxa_entrega":0,"servico":false,"observacoes":""}', :'cliA'))::jsonb, 'era fiado');
select pg_temp.esperar(public.cliente_saldo_fiado(:'cliA') = :'r1_saldo2'::numeric + 51
    and (select forma_pagamento = 'fiado' and cliente_id = :'cliA'::uuid from public.vendas where id = :'r1_fz')
    and (select count(*) = 1 and bool_and(forma = 'fiado') from public.venda_pagamentos where venda_id = :'r1_fz' and estornado_em is null)
    and (select count(*) from public.caixa_movimentos where venda_id = :'r1_fz' and tipo = 'estorno' and forma = 'pix') = 1,
  'correção: editar para fiado: débito de 51, pix estornado');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'r1_fz', 'editar', '{}') as r1_t6 \gset
select pg_temp.corrigir(:'r1_t6', ('{"itens":' || pg_temp.itens51_json() || format(',"cliente_id":"%s","pagamentos":[{"forma":"pix","valor":51}],"desconto":0,"taxa_entrega":0,"servico":false,"observacoes":""}', :'cliA'))::jsonb, 'era pix mesmo');
select pg_temp.esperar(public.cliente_saldo_fiado(:'cliA') = :'r1_saldo2'::numeric
    and (select count(*) from public.cliente_lancamentos c join public.cliente_lancamentos d on d.id = c.estorno_de
          where c.venda_id = :'r1_fz' and c.tipo = 'credito' and c.valor = 51 and d.valor = 51) = 1
    and (select count(*) = 1 and bool_and(forma = 'pix') from public.venda_pagamentos where venda_id = :'r1_fz' and estornado_em is null),
  'correção: voltar do fiado: crédito com estorno_de compensa o débito e o saldo volta');

-- Voltar numa venda de entrega ainda na rua: estorno na rua, gaveta igual.
select pg_temp.como('caixa1', 'L1');
select pg_temp.entrega17() as r1_dv \gset
select pg_temp.esperado(:'cv_s2') as r1_esp4 \gset
select public.venda_reabrir_direto(:'r1_dv');
select pg_temp.esperar((select status from public.vendas where id = :'r1_dv') = 'aberta'
    and (select na_rua from public.caixa_movimentos where venda_id = :'r1_dv' and tipo = 'estorno')
    and pg_temp.esperado(:'cv_s2') = :'r1_esp4'::numeric
    and (select status from public.entregas where venda_id = :'r1_dv') = 'em_rota',
  'reabrir: Voltar em entrega na rua: estorno na rua, gaveta igual, entrega continua');
-- A venda reaberta já teve pagamento: cancelar pede o motivo e o código do gerente.
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'r1_dv', 'cancelar', '{cancelamento}') as r1_tokdv \gset
select public.cancelar_venda(:'r1_dv', 'entrega desfeita', :'r1_tokdv');

-- Voltar sem dinheiro na gaveta: a mensagem aponta a correção autorizada.
select pg_temp.venda('balcao', pg_temp.itens51()) as r1_vb \gset
select public.finalizar_venda(:'r1_vb', '[{"forma":"dinheiro","valor":51}]');
select pg_temp.esperado(:'cv_s2') - 10 as r1_sang2 \gset
select public.caixa_movimentar('sangria', :'r1_sang2', 'banco');
select pg_temp.esperar(pg_temp.erro(format('select public.venda_reabrir_direto(%L)', :'r1_vb'))
    = 'O caixa não tem dinheiro suficiente para devolver R$ 51,00. Para voltar esta venda, o gerente faz a correção autorizada (Editar venda) no login dele: a correção que baixa o total ou passa valor para o fiado só passa com o gerente.',
  'reabrir: Voltar sem dinheiro na gaveta aponta a correção autorizada do gerente');

select pg_temp.como('postgres');
update public.caixa_sessoes set status = 'fechada', fechado_em = now() where id = :'cv_s2';


-- ===================== ESTOQUE (Task 10) =====================
-- estoque_atual só muda por função (estoque_mover), e toda mudança deixa um movimento.
select pg_temp.como('postgres');
-- Cerveja em 45, por função (deixa movimento), para o ajuste de contagem abaixo.
select public.estoque_mover(:'cerv', 45 - (select estoque_atual from public.produtos where id = :'cerv'),
                            'ajuste_contagem', 'preparo do teste', null);
select pg_temp.esperar(pg_temp.erro($q$update public.produtos set estoque_atual = 1 where id = '00000000-0000-0000-0000-0000000000d3'$q$)
    = 'Use Ajustar estoque.',
  'estoque: nem o dono grava estoque_atual direto');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.erro($q$update public.produtos set estoque_atual = 0 where id = '00000000-0000-0000-0000-0000000000d3'$q$)
    = 'Use Ajustar estoque.',
  'estoque: caixa1 não grava estoque_atual direto');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.erro($q$update public.produtos set preco_venda = 9, descricao = 'Cerveja'
                                        where id = '00000000-0000-0000-0000-0000000000d3'$q$) is null,
  'estoque: salvar produto não mexe no estoque (cadastro grava)');
update public.produtos set preco_venda = 9, descricao = 'Cerveja' where id = :'cerv';
select pg_temp.esperar((select estoque_atual = 45 and preco_venda = 9 from public.produtos where id = :'cerv'),
  'estoque: salvar produto não mexe no estoque');
select pg_temp.esperar(pg_temp.erro($q$update public.produtos set estoque_atual = 45, preco_venda = 8
                                        where id = '00000000-0000-0000-0000-0000000000d3'$q$) is null,
  'estoque: mandar o mesmo estoque junto com o cadastro não é recusado');
update public.produtos set preco_venda = 8 where id = :'cerv';

select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(public.estoque_ajustar(:'cerv', 44, 'contagem') = -1,
  'estoque: ajustar 45 -> 44 por contagem devolve -1');
select pg_temp.esperar((select estoque_atual from public.produtos where id = :'cerv') = 44,
  'estoque: ajustar grava o estoque novo');
select pg_temp.esperar(exists (select 1 from public.estoque_movimentos
                                where produto_id = :'cerv' and motivo = 'ajuste_contagem' and tipo = 'saida'
                                  and quantidade = 1 and created_by = pg_temp.pessoa('caixa1')),
  'estoque: ajuste deixa movimento ajuste_contagem de 1 feito por caixa1');
select pg_temp.esperar(pg_temp.erro(format('select public.estoque_ajustar(%L, 40, %L)', :'cerv', 'outro')) = 'Descreva o motivo.',
  'estoque: ajuste "outro" sem observação é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.estoque_ajustar(%L, 40, %L, %L)', :'cerv', 'outro', '  ')) = 'Descreva o motivo.',
  'estoque: ajuste "outro" com observação em branco é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.estoque_ajustar(%L, 40, %L)', :'cerv', 'roubo')) = 'Motivo inválido.',
  'estoque: motivo fora da lista é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.estoque_ajustar(%L, 40, %L, %L)', :'cerv', 'outro', 'doação')) is null,
  'estoque: ajuste "outro" com observação grava');
select pg_temp.como('clienteA');
select pg_temp.esperar(pg_temp.erro(format('select public.estoque_ajustar(%L, 40, %L)', :'cerv', 'contagem')) = 'Você não tem permissão para isso.',
  'estoque: cliente não ajusta estoque');
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.erro(format('select public.estoque_ajustar(%L, 40, %L)', :'cerv', 'contagem'))
    = 'Este registro pertence a outro depósito',
  'estoque: equipe de outra loja não ajusta o produto da L1');

-- Produto novo com estoque: o gatilho grava o estoque inicial.
select pg_temp.como('gerente1', 'L1');
insert into public.produtos (id, codigo, descricao, preco_venda, preco_custo, estoque_atual, deposito_id)
values ('00000000-0000-0000-0000-0000000000d7', 'B2NOVO', 'Produto novo', 5, 2, 12, :'L1');
select pg_temp.esperar((select count(*) = 1 and sum(quantidade) = 12 and bool_and(tipo = 'entrada')
                               and bool_and(created_by = pg_temp.pessoa('gerente1'))
                          from public.estoque_movimentos
                         where produto_id = '00000000-0000-0000-0000-0000000000d7' and motivo = 'estoque_inicial'),
  'estoque: produto novo com 12 ganha 1 movimento estoque_inicial de 12');
insert into public.produtos (id, codigo, descricao, preco_venda, preco_custo, estoque_atual, deposito_id)
values ('00000000-0000-0000-0000-0000000000d8', 'B2ZERO', 'Produto zerado', 5, 2, 0, :'L1');
select pg_temp.esperar(not exists (select 1 from public.estoque_movimentos where produto_id = '00000000-0000-0000-0000-0000000000d8'),
  'estoque: produto novo com estoque 0 não ganha movimento');

-- Toda mudança de estoque dos produtos deste arquivo deixou movimento.
select pg_temp.como('postgres');
create function pg_temp.estoque_bate() returns boolean language sql as $$
  select coalesce(bool_and(p.estoque_atual = coalesce((select sum(case m.tipo when 'entrada' then m.quantidade else -m.quantidade end)
                                                          from public.estoque_movimentos m where m.produto_id = p.id), 0)), false)
    from public.produtos p where p.codigo like 'B2%'
$$;
select pg_temp.esperar(pg_temp.estoque_bate(),
  'estoque: para cada produto do arquivo, a soma assinada dos movimentos bate com estoque_atual');

-- Importação da planilha: a mudança de estoque passa por estoque_mover.
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar((public.produtos_importar(:'L1', jsonb_build_array(
    jsonb_build_object('codigo', 'B2CERV', 'descricao', 'Cerveja', 'custo', 4, 'venda_deposito', 8, 'venda_loja', 0, 'estoque', 40),
    jsonb_build_object('codigo', 'B2NOVO', 'descricao', 'Produto novo', 'custo', 2, 'venda_deposito', 5, 'venda_loja', 0, 'estoque', 12),
    jsonb_build_object('codigo', 'B2IMPO', 'descricao', 'Importado', 'custo', 1, 'venda_deposito', 3, 'venda_loja', 0, 'estoque', 7)
  ))->>'atualizados')::int = 2,
  'estoque: importação devolve o mesmo resumo');
select pg_temp.esperar((select estoque_atual from public.produtos where id = :'cerv') = 40
    and exists (select 1 from public.estoque_movimentos where produto_id = :'cerv' and motivo = 'importacao'
                   and tipo = 'saida' and quantidade = 4 and descricao = 'Importação da planilha'
                   and created_by = pg_temp.pessoa('gerente1')),
  'estoque: importação 44 -> 40 deixa movimento importacao de 4');
select pg_temp.esperar(not exists (select 1 from public.estoque_movimentos
                                    where produto_id = '00000000-0000-0000-0000-0000000000d7' and motivo = 'importacao'),
  'estoque: importação sem mudança de estoque não grava movimento');
select pg_temp.esperar((select count(*) = 1 and sum(m.quantidade) = 7
                          from public.estoque_movimentos m join public.produtos p on p.id = m.produto_id
                         where p.codigo = 'B2IMPO' and p.deposito_id = :'L1' and m.motivo = 'estoque_inicial'),
  'estoque: produto novo da importação ganha o movimento estoque_inicial');
select pg_temp.como('postgres');
select pg_temp.esperar(pg_temp.estoque_bate(),
  'estoque: depois da importação, a soma dos movimentos ainda bate com estoque_atual');
select pg_temp.esperar((select prosecdef from pg_proc where oid = 'public.tg_produtos_estoque_inicial'::regproc)
    and not has_function_privilege('authenticated', 'public.estoque_mover(uuid, numeric, text, text, uuid, uuid, uuid)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.estoque_ajustar(uuid, numeric, text, text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.estoque_ajustar(uuid, numeric, text, text)', 'EXECUTE'),
  'estoque: só estoque_ajustar fica para authenticated; estoque_mover continua interna');


-- ===================== CORTESIA (Task 10) =====================
-- Registrar, editar e apagar cortesia mexem no estoque numa transação só.
select pg_temp.como('postgres');
select estoque_atual as ct_cerv0 from public.produtos where id = :'cerv' \gset
insert into public.caixa_sessoes (id, aberto_por, status, valor_abertura, deposito_id)
values ('00000000-0000-0000-0000-0000000000f7', pg_temp.pessoa('caixa1'), 'aberta', 0, :'L1');
select pg_temp.como('caixa1', 'L1');
select public.cortesia_salvar(null, 'cortesia', :'cliB', 'aniversário',
  format('[{"produto_id":"%s","quantidade":1}]', :'cerv')::jsonb) as ct_c \gset
select pg_temp.esperar((select estoque_atual from public.produtos where id = :'cerv') = :'ct_cerv0'::numeric - 1,
  'cortesia: registrar baixa 1 do estoque');
select pg_temp.esperar((select count(*) from public.estoque_movimentos
                         where cortesia_id = :'ct_c' and motivo = 'cortesia' and tipo = 'saida' and quantidade = 1) = 1,
  'cortesia: 1 movimento cortesia ligado à cortesia');
select pg_temp.esperar((select total_custo = 4 and cliente_id = :'cliB'::uuid and created_by = pg_temp.pessoa('caixa1')
                               and sessao_caixa_id = '00000000-0000-0000-0000-0000000000f7' and deposito_id = :'L1'::uuid
                          from public.cortesias where id = :'ct_c'),
  'cortesia: total_custo pelo custo da Cerveja, no caixa aberto');
select pg_temp.esperar((select count(*) = 1 and sum(quantidade) = 1 and bool_and(preco_custo = 4)
                          from public.cortesia_itens where cortesia_id = :'ct_c'),
  'cortesia: item gravado com o custo do produto');

select public.cortesia_salvar(:'ct_c', 'cortesia', :'cliB', 'aniversário',
  format('[{"produto_id":"%s","quantidade":2}]', :'cerv')::jsonb);
select pg_temp.esperar((select estoque_atual from public.produtos where id = :'cerv') = :'ct_cerv0'::numeric - 2,
  'cortesia: editar para 2 deixa o estoque -2 no total');
select pg_temp.esperar((select count(*) filter (where tipo = 'entrada' and quantidade = 1) = 1
                               and count(*) filter (where tipo = 'saida' and quantidade = 2) = 1
                          from public.estoque_movimentos where cortesia_id = :'ct_c' and motivo = 'cortesia'),
  'cortesia: editar devolve os itens antigos e baixa os novos');
select pg_temp.esperar((select total_custo from public.cortesias where id = :'ct_c') = 8
    and (select sum(quantidade) from public.cortesia_itens where cortesia_id = :'ct_c') = 2,
  'cortesia: editar regrava itens e total_custo');

select pg_temp.esperar(pg_temp.erro(format($f$select public.cortesia_salvar(null, 'cortesia', null, '  ', '[{"produto_id":"%s","quantidade":1}]')$f$, :'cerv'))
    = 'Justificativa é obrigatória.',
  'cortesia: justificativa vazia é recusada');
select pg_temp.esperar(pg_temp.erro($f$select public.cortesia_salvar(null, 'cortesia', null, 'x', '[]')$f$)
    = 'Adicione ao menos um produto.',
  'cortesia: sem itens é recusada');
select pg_temp.esperar(pg_temp.erro(format($f$select public.cortesia_salvar(null, 'brinde', null, 'x', '[{"produto_id":"%s","quantidade":1}]')$f$, :'cerv'))
    = 'Tipo inválido.',
  'cortesia: tipo fora da lista é recusado');
select pg_temp.esperar(pg_temp.erro(format($f$select public.cortesia_salvar(null, 'desperdicio', null, 'x', '[{"produto_id":"%s","quantidade":0}]')$f$, :'cerv'))
    is not null,
  'cortesia: quantidade zero é recusada');

-- Desperdício sem caixa aberto: sessão nula, motivo desperdicio, sem cliente.
select pg_temp.como('postgres');
update public.caixa_sessoes set status = 'fechada', fechado_em = now() where id = '00000000-0000-0000-0000-0000000000f7';
select pg_temp.como('caixa1', 'L1');
select public.cortesia_salvar(null, 'desperdicio', :'cliB', 'caiu no chão',
  format('[{"produto_id":"%s","quantidade":3}]', :'refr')::jsonb) as ct_d \gset
select pg_temp.esperar((select sessao_caixa_id is null and cliente_id is null and total_custo = 9 from public.cortesias where id = :'ct_d')
    and exists (select 1 from public.estoque_movimentos where cortesia_id = :'ct_d' and motivo = 'desperdicio' and quantidade = 3),
  'cortesia: desperdício sem caixa aberto fica sem sessão e sem cliente');

-- Outra loja não mexe na cortesia da L1.
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.erro(format('select public.cortesia_excluir(%L)', :'ct_c')) is not null
    and pg_temp.erro(format($f$select public.cortesia_salvar(%L, 'cortesia', null, 'x', '[{"produto_id":"%s","quantidade":5}]')$f$, :'ct_c', :'cerv')) is not null,
  'cortesia: equipe de outra loja não edita nem exclui');
select pg_temp.como('clienteA');
select pg_temp.esperar(pg_temp.erro(format('select public.cortesia_excluir(%L)', :'ct_c')) = 'Você não tem permissão para isso.',
  'cortesia: cliente não exclui');

select pg_temp.como('caixa1', 'L1');
select public.cortesia_excluir(:'ct_c');
select public.cortesia_excluir(:'ct_d');
select pg_temp.esperar((select estoque_atual from public.produtos where id = :'cerv') = :'ct_cerv0'::numeric,
  'cortesia: excluir devolve o estoque ao inicial');
select pg_temp.como('postgres');
select pg_temp.esperar(not exists (select 1 from public.cortesias where id in (:'ct_c', :'ct_d'))
    and not exists (select 1 from public.cortesia_itens where cortesia_id in (:'ct_c', :'ct_d')),
  'cortesia: excluir apaga a cortesia e os itens');
select pg_temp.esperar((select count(*) from public.estoque_movimentos
                         where produto_id = :'cerv' and motivo = 'cortesia' and cortesia_id is null) = 4
    and exists (select 1 from public.estoque_movimentos where produto_id = :'cerv' and motivo = 'cortesia'
                   and tipo = 'entrada' and quantidade = 2 and descricao = 'Exclusão de cortesia'),
  'cortesia: os movimentos ficam, sem cortesia_id, com a devolução da exclusão');
select pg_temp.esperar(pg_temp.estoque_bate(),
  'cortesia: a soma dos movimentos ainda bate com estoque_atual');
select pg_temp.esperar(has_function_privilege('authenticated', 'public.cortesia_salvar(uuid, text, uuid, text, jsonb)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.cortesia_excluir(uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.cortesia_salvar(uuid, text, uuid, text, jsonb)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.cortesia_excluir(uuid)', 'EXECUTE'),
  'cortesia: funções só para authenticated');


-- ===================== REVISÃO FINAL =====================
-- Venda reaberta pelo "Voltar" (já teve pagamento): cancelar pede motivo e código; descartar e
-- o fechamento não a apagam. Taxa do pedido do app e auditoria da aprovação do próprio gerente.
select pg_temp.como('postgres');
update public.caixa_sessoes set status = 'fechada', fechado_em = now() where deposito_id = :'L1' and status = 'aberta';
delete from public.vendas where deposito_id = :'L1' and status = 'aberta';
update public.produtos set ativo = true where id = :'porc';
select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(100) as rf_s \gset

-- Voltar e cancelar sem código é recusado.
select pg_temp.venda('balcao', pg_temp.itens51()) as rf_v \gset
select public.finalizar_venda(:'rf_v', '[{"forma":"pix","valor":51}]');
select public.venda_reabrir_direto(:'rf_v');
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L)', :'rf_v')) = 'Informe o motivo do cancelamento.',
  'revisão: Voltar e cancelar sem motivo é recusado');
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L, %L)', :'rf_v', 'cliente desistiu'))
    = 'Esta operação precisa de autorização do gerente: Cancelamento de venda finalizada.',
  'revisão: Voltar e cancelar sem código é recusado');
select pg_temp.esperar((select status from public.vendas where id = :'rf_v') = 'aberta',
  'revisão: a venda reaberta continua aberta depois da recusa');

-- Voltar e cancelar com código: cancela, audita e não estorna de novo.
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'rf_v', 'cancelar', '{cancelamento}') as rf_tok \gset
select (select count(*) from public.caixa_movimentos where venda_id = :'rf_v') as rf_nm,
       (select count(*) from public.estoque_movimentos where venda_id = :'rf_v') as rf_ne \gset
select public.cancelar_venda(:'rf_v', 'cliente desistiu', :'rf_tok');
select pg_temp.como('postgres');
select pg_temp.esperar((select status = 'cancelada' and cancelada_em is not null from public.vendas where id = :'rf_v'),
  'revisão: Voltar e cancelar com código cancela a venda');
select pg_temp.esperar((select count(*) = 1 and bool_and(motivo = 'cliente desistiu' and responsavel_id = pg_temp.pessoa('gerente1')
                                                    and operador_id = pg_temp.pessoa('caixa1') and antes is not null and depois is not null)
                          from public.caixa_auditoria where registro_id = :'rf_v' and acao = 'cancelar'),
  'revisão: o cancelamento da venda reaberta grava caixa_auditoria com o gerente');
select pg_temp.esperar((select usado_em is not null from public.caixa_autorizacoes
                         where token_hash = encode(extensions.digest(:'rf_tok', 'sha256'), 'hex')),
  'revisão: o código do cancelamento fica usado');
select pg_temp.esperar((select count(*) from public.caixa_movimentos where venda_id = :'rf_v') = :'rf_nm'::int
    and (select count(*) from public.estoque_movimentos where venda_id = :'rf_v') = :'rf_ne'::int
    and (select count(*) from public.venda_pagamentos where venda_id = :'rf_v') = 1,
  'revisão: cancelar a venda reaberta não estorna de novo e guarda o pagamento');

-- O gerente cancela a venda reaberta sem código, mas com motivo.
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('balcao', pg_temp.itens51()) as rf_g \gset
select public.finalizar_venda(:'rf_g', '[{"forma":"pix","valor":51}]');
select public.venda_reabrir_direto(:'rf_g');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L)', :'rf_g')) = 'Informe o motivo do cancelamento.',
  'revisão: o gerente também informa o motivo para cancelar a venda reaberta');
select public.cancelar_venda(:'rf_g', 'erro de digitação');
select pg_temp.como('postgres');
select pg_temp.esperar((select status from public.vendas where id = :'rf_g') = 'cancelada'
    and (select count(*) from public.caixa_auditoria where registro_id = :'rf_g' and acao = 'cancelar'
            and responsavel_id = pg_temp.pessoa('gerente1')) = 1,
  'revisão: o gerente cancela a venda reaberta sem código, com auditoria');

-- A venda aberta que nunca teve pagamento continua cancelando sem código.
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('mesa', pg_temp.itens51()) as rf_m \gset
select pg_temp.esperar(pg_temp.erro(format('select public.cancelar_venda(%L)', :'rf_m')) is null,
  'revisão: comanda aberta sem pagamento continua cancelando sem código');
select public.cancelar_venda(:'rf_m');

-- Voltar, esvaziar e descartar: a venda e o pagamento ficam.
select pg_temp.venda('balcao', pg_temp.itens51()) as rf_d \gset
select public.finalizar_venda(:'rf_d', '[{"forma":"pix","valor":51}]');
select public.venda_reabrir_direto(:'rf_d');
select count(*) from (select public.venda_item_remover(id) from public.venda_itens where venda_id = :'rf_d') x;
select pg_temp.esperar(not exists (select 1 from public.venda_itens where venda_id = :'rf_d'),
  'revisão: (fixture) a venda reaberta ficou sem itens');
select pg_temp.esperar(not public.venda_descartar_rascunho(:'rf_d'),
  'revisão: descartar a venda reaberta vazia devolve false');
select pg_temp.como('postgres');
select pg_temp.esperar((select status from public.vendas where id = :'rf_d') = 'aberta'
    and (select count(*) from public.venda_pagamentos where venda_id = :'rf_d') = 1
    and (select count(*) from public.caixa_movimentos where venda_id = :'rf_d') = 2,
  'revisão: Voltar, esvaziar e descartar guarda a venda, o pagamento e os movimentos');

-- A venda reaberta vazia impede o fechamento (residual b): a mensagem e o resumo a listam.
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('balcao') as rf_r \gset
select numero as rf_dn from public.vendas where id = :'rf_d' \gset
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, %s)', :'rf_s', pg_temp.esperado(:'rf_s')))
    = format('Venda reaberta #%s: finalize ou cancele (com o gerente) antes de fechar o caixa.', :'rf_dn'),
  'residual: Voltar, esvaziar e fechar o caixa é recusado');
select pg_temp.esperar((select count(*) = 1 from jsonb_array_elements(public.caixa_resumo(:'rf_s')->'vendas_reabertas') x
                         where x->>'venda_id' = :'rf_d' and (x->>'numero')::int = :'rf_dn'::int and x->>'tipo' = 'balcao'),
  'residual: o resumo do caixa lista a venda reaberta vazia');
select pg_temp.esperar(not exists (select 1 from jsonb_array_elements(public.caixa_resumo(:'rf_s')->'comandas_abertas') x
                                    where x->>'venda_id' = :'rf_d'),
  'residual: a venda reaberta não aparece duas vezes (fora das comandas abertas)');
-- Cancelada com o gerente, o caixa fecha: o rascunho vazio some e a venda guarda o pagamento.
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'rf_d', 'venda esvaziada');
select pg_temp.como('caixa1', 'L1');
select public.fechar_caixa(:'rf_s', pg_temp.esperado(:'rf_s'));
select pg_temp.como('postgres');
select pg_temp.esperar(not exists (select 1 from public.vendas where id = :'rf_r'),
  'revisão: o fechamento apaga o rascunho vazio sem pagamento');
select pg_temp.esperar((select status from public.vendas where id = :'rf_d') = 'cancelada'
    and (select count(*) from public.venda_pagamentos where venda_id = :'rf_d') = 1,
  'revisão: o fechamento nunca apagou a venda reaberta vazia nem o pagamento');

-- Fiado: o código fica preso ao saldo devedor que o gerente viu.
insert into public.clientes (id, nome, deposito_id, pode_comprar_fiado, limite_fiado, ativo)
  values ('00000000-0000-0000-0000-00000000fd01', 'Fiado Revisão', :'L1', true, 20, true);
select pg_temp.como('caixa1', 'L1');
select public.abrir_caixa(100) as rf_s2 \gset
select pg_temp.venda('balcao', pg_temp.itens51(), '00000000-0000-0000-0000-00000000fd01') as rf_f \gset
select pg_temp.esperar(pg_temp.motivos(public.venda_conferir_finalizacao(:'rf_f', '[{"forma":"fiado","valor":43},{"forma":"pix","valor":8}]'))
    = '{fiado_acima_limite}',
  'revisão: fiado 43 com limite 20 pede fiado_acima_limite');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'rf_f', 'finalizar', '{fiado_acima_limite}', '{"fiado":43}') as rf_tokf \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, 0, false, %L)', :'rf_f',
                                           '[{"forma":"fiado","valor":51}]', :'rf_tokf'))
    = 'A autorização do gerente não cobre este valor.',
  'revisão: o código do fiado 43 não vale para o fiado 51 (pix passado para o fiado)');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, 0, false, %L)', :'rf_f',
                                           '[{"forma":"fiado","valor":43},{"forma":"pix","valor":8}]', :'rf_tokf')) is null,
  'revisão: o código do fiado 43 vale para o fiado 43');

-- O gerente aprova a própria venda acima do limite: fica na auditoria.
select pg_temp.como('gerente1', 'L1');
select pg_temp.venda('balcao', pg_temp.itens51(), '00000000-0000-0000-0000-00000000fd01') as rf_gf \gset
select public.finalizar_venda(:'rf_gf', '[{"forma":"fiado","valor":51}]');
select pg_temp.como('postgres');
select pg_temp.esperar((select count(*) from public.auditoria
                         where acao = 'autorizacao_gerente' and registro_id = :'rf_gf'::uuid and user_id = pg_temp.pessoa('gerente1')
                           and detalhes->>'responsavel_id' = pg_temp.pessoa('gerente1')::text
                           and detalhes->'motivos' = '["fiado_acima_limite"]'::jsonb) = 1,
  'revisão: a aprovação do próprio gerente (fiado acima do limite) grava a auditoria');
select pg_temp.esperar(not exists (select 1 from public.auditoria where acao = 'autorizacao_gerente' and registro_id = :'rf_v'::uuid
                                      and user_id = pg_temp.pessoa('gerente1')),
  'revisão: (controle) o código usado pelo caixa não vira aprovação do gerente');

-- Pedido do app: a taxa que o cliente viu é a taxa calculada. Manter passa; baixar pede o código.
insert into public.pedidos_app (id, cliente_id, cliente_nome, cliente_telefone, itens, total, taxa_entrega, status, forma_pagamento, deposito_id)
values ('00000000-0000-0000-0000-00000000fd02', :'cliA', 'Cliente A', '11981000001',
        format('[{"produto_id":"%s","quantidade":2,"preco":8}]', :'cerv')::jsonb, 21, 5, 'pendente', 'pix', :'L1');
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('entrega') as rf_ae \gset
select public.vincular_pedido_app('00000000-0000-0000-0000-00000000fd02', :'rf_ae', '{}');
select pg_temp.esperar((select taxa_entrega = 5 and taxa_entrega_calculada = 5 and taxa_calculada_em is not null
                          from public.vendas where id = :'rf_ae'),
  'revisão: pedido do app grava a taxa do pedido (5) como taxa calculada');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, 2)', :'rf_ae', '[{"forma":"pix","valor":18}]'))
    = 'Esta operação precisa de autorização do gerente: Taxa de entrega reduzida.',
  'revisão: baixar a taxa do pedido do app sem código é recusado');
select pg_temp.esperar((public.finalizar_venda(:'rf_ae', '[{"forma":"pix","valor":21}]', 0, 5)->>'total')::numeric = 21,
  'revisão: manter a taxa do pedido do app passa sem código');

-- ===================== RESIDUAIS DO VOLTAR E DA CORREÇÃO =====================
-- (a) Finalizar de novo a venda reaberta com total menor que o da última finalização pede o
-- gerente, preso ao total que ele viu (valores.total_minimo). (b) Venda reaberta impede o
-- fechamento, de qualquer tipo. (c) A correção "editar" não passa motivo novo sem o gerente.
select pg_temp.como('caixa1', 'L1');

-- (a) Voltar, tirar a Porção (51 → 16) e finalizar sem código: recusado.
select pg_temp.venda('balcao', pg_temp.itens51()) as rs_v \gset
select public.finalizar_venda(:'rs_v', '[{"forma":"pix","valor":51}]');
select public.venda_reabrir_direto(:'rs_v');
select count(*) from (select public.venda_item_remover(id) from public.venda_itens
                       where venda_id = :'rs_v' and produto_id = :'porc') x;
select public.venda_conferir_finalizacao(:'rs_v', '[{"forma":"pix","valor":16}]') as rs_c \gset
select pg_temp.esperar(pg_temp.motivos(:'rs_c'::jsonb) = '{total_menor_que_original}'
    and (:'rs_c'::jsonb->>'total_original')::numeric = 51 and (:'rs_c'::jsonb->>'total')::numeric = 16,
  'residual: Voltar e total 16 (era 51) pede total_menor_que_original e devolve o total original');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'rs_v', '[{"forma":"pix","valor":16}]'))
    = 'Esta operação precisa de autorização do gerente: Total menor que o da venda original.',
  'residual: Voltar e finalizar com total menor sem código é recusado');
-- Código preso a um total maior (20): não vale para 16.
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'rs_v', 'finalizar', '{total_menor_que_original}',
                         '{"total_minimo":20}') as rs_t20 \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, 0, false, %L)', :'rs_v',
                                           '[{"forma":"pix","valor":16}]', :'rs_t20'))
    = 'A autorização do gerente não cobre este valor.',
  'residual: código preso ao total 20 não vale para o total 16');
-- Código sem o total: recusado.
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'rs_v', 'finalizar', '{total_menor_que_original}') as rs_t0 \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, 0, false, %L)', :'rs_v',
                                           '[{"forma":"pix","valor":16}]', :'rs_t0'))
    = 'A autorização do gerente não cobre este valor.',
  'residual: código sem total_minimo é recusado');
-- Código preso ao total 16: passa.
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'rs_v', 'finalizar', '{total_menor_que_original}',
                         '{"total_minimo":16}') as rs_t16 \gset
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L, 0, 0, false, %L)', :'rs_v',
                                           '[{"forma":"pix","valor":16}]', :'rs_t16')) is null,
  'residual: código preso ao total 16 passa');
select public.finalizar_venda(:'rs_v', '[{"forma":"pix","valor":16}]', 0, 0, false, :'rs_t16');
select pg_temp.esperar((select status = 'finalizada' and total = 16 from public.vendas where id = :'rs_v'),
  'residual: a venda fica finalizada com 16');
-- Outro ciclo: o total de referência é o da última finalização (16), não o primeiro (51).
select public.venda_reabrir_direto(:'rs_v');
select pg_temp.esperar(pg_temp.motivos(public.venda_conferir_finalizacao(:'rs_v', '[{"forma":"pix","valor":16}]')) = '{}',
  'residual: segundo Voltar, mesmo total 16: sem motivo');
select public.finalizar_venda(:'rs_v', '[{"forma":"pix","valor":16}]');
select public.venda_reabrir_direto(:'rs_v');
select public.venda_item_quantidade(id, 1) from public.venda_itens where venda_id = :'rs_v';
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'rs_v', '[{"forma":"pix","valor":8}]'))
    = 'Esta operação precisa de autorização do gerente: Total menor que o da venda original.',
  'residual: terceiro Voltar, total 8 (era 16): pede o gerente de novo');
select public.venda_item_quantidade(id, 3) from public.venda_itens where venda_id = :'rs_v';
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'rs_v', '[{"forma":"pix","valor":24}]')) is null,
  'residual: total maior que o original passa sem código');
select public.finalizar_venda(:'rs_v', '[{"forma":"pix","valor":24}]');

-- Gerente: Voltar e finalizar com total menor sem código (aprovação própria na auditoria).
select pg_temp.venda('balcao', pg_temp.itens51()) as rs_g \gset
select public.finalizar_venda(:'rs_g', '[{"forma":"pix","valor":51}]');
select public.venda_reabrir_direto(:'rs_g');
select count(*) from (select public.venda_item_remover(id) from public.venda_itens
                       where venda_id = :'rs_g' and produto_id = :'porc') x;
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.erro(format('select public.finalizar_venda(%L, %L)', :'rs_g', '[{"forma":"pix","valor":16}]')) is null,
  'residual: o gerente finaliza com total menor sem código');
select public.finalizar_venda(:'rs_g', '[{"forma":"pix","valor":16}]');
select pg_temp.como('postgres');
select pg_temp.esperar((select count(*) from public.auditoria
                         where acao = 'autorizacao_gerente' and registro_id = :'rs_g'::uuid and user_id = pg_temp.pessoa('gerente1')
                           and detalhes->'motivos' = '["total_menor_que_original"]'::jsonb) = 1,
  'residual: a aprovação do próprio gerente (total menor) grava a auditoria');

-- (b) Entrega reaberta e vazia também impede o fechamento, e aparece no resumo. (O Refri saiu
-- na importação da planilha: volta a ficar ativo para a entrega de 17.)
update public.produtos set ativo = true where id = :'refr';
-- Comandas abertas das seções anteriores saem, para só as reabertas barrarem o fechamento.
delete from public.vendas where deposito_id = :'L1' and status = 'aberta' and not public.venda_tem_lancamentos(id);
select pg_temp.como('caixa1', 'L1');
select pg_temp.entrega17() as rs_e \gset
select public.venda_reabrir_direto(:'rs_e');
select count(*) from (select public.venda_item_remover(id) from public.venda_itens where venda_id = :'rs_e') x;
select numero as rs_en from public.vendas where id = :'rs_e' \gset
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, %s)', :'rf_s2', pg_temp.esperado(:'rf_s2')))
    = format('Venda reaberta #%s: finalize ou cancele (com o gerente) antes de fechar o caixa.', :'rs_en'),
  'residual: entrega reaberta e vazia impede o fechamento');
select pg_temp.esperar((select count(*) = 1 from jsonb_array_elements(public.caixa_resumo(:'rf_s2')->'vendas_reabertas') x
                         where x->>'venda_id' = :'rs_e' and x->>'tipo' = 'entrega'),
  'residual: o resumo lista a entrega reaberta');
-- Duas reabertas: a mensagem traz as duas.
select pg_temp.venda('mesa', pg_temp.itens51()) as rs_m \gset
select public.finalizar_venda(:'rs_m', '[{"forma":"pix","valor":51}]');
select public.venda_reabrir_direto(:'rs_m');
select numero as rs_mn from public.vendas where id = :'rs_m' \gset
select pg_temp.esperar(pg_temp.erro(format('select public.fechar_caixa(%L, %s)', :'rf_s2', pg_temp.esperado(:'rf_s2')))
    = format('Vendas reabertas #%s, #%s: finalize ou cancele (com o gerente) antes de fechar o caixa.',
             least(:'rs_en'::int, :'rs_mn'::int), greatest(:'rs_en'::int, :'rs_mn'::int)),
  'residual: duas vendas reabertas aparecem na mesma mensagem');
select pg_temp.como('gerente1', 'L1');
select public.cancelar_venda(:'rs_e', 'entrega desfeita');
select public.cancelar_venda(:'rs_m', 'mesa desfeita');

-- (c) Correção "editar": passar a venda para o fiado acima do limite.
select pg_temp.como('postgres');
insert into public.clientes (id, nome, deposito_id, pode_comprar_fiado, limite_fiado, ativo)
  values ('00000000-0000-0000-0000-00000000fd03', 'Fiado Correção', :'L1', true, 20, true);
select pg_temp.como('caixa1', 'L1');
select pg_temp.venda('balcao', pg_temp.itens51(), '00000000-0000-0000-0000-00000000fd03') as rs_c1 \gset
select public.finalizar_venda(:'rs_c1', '[{"forma":"pix","valor":51}]');
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'rs_c1', 'editar', '{}') as rs_tc1 \gset
create function pg_temp.dados51(pagamentos text, desconto numeric default 0) returns jsonb language sql as $$
  select format('{"itens":[{"produto_id":"00000000-0000-0000-0000-0000000000d3","quantidade":2,"preco_unitario":8},'
             || '{"produto_id":"00000000-0000-0000-0000-0000000000d5","quantidade":1,"preco_unitario":35}],'
             || '"cliente_id":"00000000-0000-0000-0000-00000000fd03","pagamentos":%s,"desconto":%s,'
             || '"taxa_entrega":0,"servico":false,"observacoes":""}', pagamentos, desconto)::jsonb
$$;
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'rs_tc1',
                                           pg_temp.dados51('[{"forma":"fiado","valor":51}]'), 'passou para o fiado'))
    = 'Esta correção precisa do gerente para o valor (Fiado acima do limite). Use "Voltar" no cupom e finalize de novo com a autorização do gerente, ou peça ao gerente para fazer a correção.',
  'residual: correção do caixa1 para o fiado acima do limite é recusada');
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'rs_tc1',
                                           pg_temp.dados51('[{"forma":"pix","valor":41}]', 10), 'desconto'))
    = 'Esta correção precisa do gerente para o valor (Desconto acima do limite, Total menor que o da venda original). Use "Voltar" no cupom e finalize de novo com a autorização do gerente, ou peça ao gerente para fazer a correção.',
  'residual: correção do caixa1 com desconto acima do limite é recusada');
select pg_temp.como('postgres');
select pg_temp.esperar((select usado_em is null from public.caixa_autorizacoes
                         where token_hash = encode(extensions.digest(:'rs_tc1', 'sha256'), 'hex')),
  'residual: o código da correção recusada continua sem uso');
-- O gerente faz a mesma correção: passa (a loja ativa dele é a L1, como o servidor confere).
select pg_temp.como('gerente1', 'L1');
select pg_temp.como('postgres');
select pg_temp.autorizar('gerente1', 'gerente1', 'venda', :'rs_c1', 'editar', '{}') as rs_tc2 \gset
select pg_temp.esperar(pg_temp.erro(format('select public.caixa_corrigir_autorizado(%L, %L, %L, %L, %L)',
                                           encode(extensions.digest(:'rs_tc2', 'sha256'), 'hex'), pg_temp.pessoa('gerente1'), :'L1',
                                           pg_temp.dados51('[{"forma":"fiado","valor":51}]'), 'passou para o fiado')) is null,
  'residual: a mesma correção feita pelo gerente passa');
select public.caixa_corrigir_autorizado(encode(extensions.digest(:'rs_tc2', 'sha256'), 'hex'), pg_temp.pessoa('gerente1'), :'L1',
                                        pg_temp.dados51('[{"forma":"fiado","valor":51}]'), 'passou para o fiado');
select pg_temp.esperar(public.cliente_saldo_fiado('00000000-0000-0000-0000-00000000fd03') = 51,
  'residual: a correção do gerente lança o fiado de 51');
-- Exceção: o mesmo motivo já estava na venda, com valor não pior (fiado 51 → 41 + pix 10): o caixa1 passa.
select pg_temp.autorizar('caixa1', 'gerente1', 'venda', :'rs_c1', 'editar', '{}') as rs_tc3 \gset
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'rs_tc3',
                                           pg_temp.dados51('[{"forma":"fiado","valor":41},{"forma":"pix","valor":10}]'), 'parte no pix')) is null,
  'residual: correção do caixa1 que diminui o fiado já acima do limite passa');
-- O mesmo fiado (51 → 51) também não é pior: passa.
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'rs_tc3',
                                           pg_temp.dados51('[{"forma":"fiado","valor":51}]'), 'só a observação')) is null,
  'residual: correção do caixa1 que mantém o mesmo fiado passa');
-- Total menor que o da venda, pela correção do caixa1: recusado.
select pg_temp.esperar(pg_temp.erro(format('select pg_temp.corrigir(%L, %L, %L)', :'rs_tc3',
    format('{"itens":[{"produto_id":"%s","quantidade":2,"preco_unitario":8}],"cliente_id":null,"pagamentos":[{"forma":"pix","valor":16}],"desconto":0,"taxa_entrega":0,"servico":false,"observacoes":""}', :'cerv'),
    'tirou a porção'))
    = 'Esta correção precisa do gerente para o valor (Total menor que o da venda original). Use "Voltar" no cupom e finalize de novo com a autorização do gerente, ou peça ao gerente para fazer a correção.',
  'residual: correção do caixa1 com total menor é recusada');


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
