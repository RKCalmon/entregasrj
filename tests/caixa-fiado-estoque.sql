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
select pg_temp.esperar((select taxa_calculada_em is not null and taxa_entrega_calculada is null from public.vendas where id = :'va_ent'),
  'venda aberta: pedido do app fica com taxa_calculada_em e sem taxa calculada (não conta como desconto)');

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
