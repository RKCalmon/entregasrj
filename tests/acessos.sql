-- Matriz de acesso por nível (banco local). Rodar com:
--   bash scripts/db-local/test.sh tests/acessos.sql
-- O test.sh envolve este arquivo em BEGIN ... ROLLBACK.
--
-- Como acrescentar uma seção (tasks seguintes: "níveis", "perfil", "tabelas",
-- "funções", "limite"):
--   1. Escreva o bloco novo ANTES do bloco "FIM" (o último do arquivo), com um
--      cabeçalho `-- ===== SEÇÃO: nome =====`.
--   2. Use os helpers abaixo: pg_temp.como(persona[, loja]) para assumir a
--      pessoa; pg_temp.esperar(condição, rótulo) para afirmar. Uma asserção
--      que falha NÃO interrompe o arquivo: o rótulo é registrado em _falhas.
--   3. Comandos que devem dar erro (insert proibido etc.) entram em
--      pg_temp.afeta('...') = -1 (o erro é capturado dentro de um savepoint);
--      leituras negadas, em pg_temp.conta(...) <= 0.
--   4. Termine a seção com `select pg_temp.como('postgres');`.
--   O bloco FIM lança UMA exceção listando todas as asserções falhas, então o
--   arquivo sai com código != 0 se qualquer uma falhou. Erros de SQL de verdade
--   (fora de afeta/conta) continuam parando o psql na hora (ON_ERROR_STOP).

-- ===================== PRIVILÉGIOS PADRÃO (I5, 0056) =====================
-- Antes de tudo: uma função criada agora, com os privilégios padrão que as migrações deixaram,
-- nasce fechada? O resultado fica em _funcao_nova e é afirmado na seção "revisão final (I5)".
-- Depois, SÓ nesta transação de teste (o test.sh a desfaz no fim), PUBLIC volta a executar as
-- funções novas do postgres: os helpers pg_temp.* abaixo são chamados com a persona ativa.
create function public._teste_funcao_nova() returns int language sql as $$ select 1 $$;
create temp table _funcao_nova as
  select current_user::text as criador,
         has_function_privilege('anon', 'public._teste_funcao_nova()', 'EXECUTE') as anon,
         has_function_privilege('authenticated', 'public._teste_funcao_nova()', 'EXECUTE') as authenticated,
         exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                  where p.oid = 'public._teste_funcao_nova()'::regprocedure and a.grantee = 0) as publico,
         has_function_privilege('service_role', 'public._teste_funcao_nova()', 'EXECUTE') as servidor;
drop function public._teste_funcao_nova();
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

-- ===================== SEÇÃO: matriz =====================
-- Contagens esperadas no seed (loja ativa L1 salvo indicação): vendas 2, itens 2,
-- fiado 2, pedidos_app 1, entregas 1, clientes 5, produtos 1, funcionários 5,
-- cargos 6, pagamentos 1, empresa_config 1. Na L2: vendas 2, clientes 2,
-- funcionários 3, produtos 1.

-- ---- cliente A (cliente da L1, com login) ----
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.conta('vendas') = 1,               'clienteA vê só a própria venda');
select pg_temp.esperar(pg_temp.conta('venda_itens') = 1,          'clienteA vê só os itens da própria venda');
select pg_temp.esperar(pg_temp.conta('cliente_lancamentos') = 1,  'clienteA vê só o próprio fiado');
select pg_temp.esperar(pg_temp.conta('pedidos_app') = 1,          'clienteA vê só o próprio pedido do app');
select pg_temp.esperar(pg_temp.conta('entregas') = 1,             'clienteA vê só a entrega da própria compra');
select pg_temp.esperar(pg_temp.conta('clientes') = 1,             'clienteA vê só o próprio cadastro');
select pg_temp.esperar(pg_temp.conta('funcionarios') <= 0,        'clienteA não vê funcionários');
select pg_temp.esperar(pg_temp.conta('cargos') <= 0,              'clienteA não vê cargos');
select pg_temp.esperar(pg_temp.conta('pagamentos') <= 0,          'clienteA não vê contas a pagar');
select pg_temp.esperar(pg_temp.conta('auditoria') <= 0,           'clienteA não vê auditoria');
select pg_temp.esperar(pg_temp.conta('empresa_config') <= 0,      'clienteA não lê empresa_config direto');
select pg_temp.esperar(pg_temp.conta('produtos') <= 0,            'clienteA não lê produtos direto');
select pg_temp.esperar(pg_temp.afeta('update public.produtos set preco_venda = 0') <= 0,
                       'clienteA não altera produtos');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.caixa_movimentos (sessao_id, tipo, valor, deposito_id)
  values ('00000000-0000-0000-0000-0000000000f1', 'entrada', 1, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'clienteA não insere em caixa_movimentos');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pedidos_app (cliente_id, cliente_nome, itens, total, deposito_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Cliente A', '[]'::jsonb, 1, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'clienteA não insere pedidos_app direto');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.notificacoes (tipo, titulo, mensagem, deposito_id)
  values ('teste', 't', 'm', '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'clienteA não insere notificacoes direto');

-- ---- cliente B ----
select pg_temp.como('clienteB', 'L1');
select pg_temp.esperar(pg_temp.conta('vendas') = 1,               'clienteB vê só a própria venda');
select pg_temp.esperar(pg_temp.conta('cliente_lancamentos') = 1,  'clienteB vê só o próprio fiado');
select pg_temp.esperar(pg_temp.conta('entregas') = 0,             'clienteB não vê entregas dos outros');
select pg_temp.esperar(pg_temp.conta('clientes') = 1,             'clienteB vê só o próprio cadastro');

-- ---- cliente nas duas lojas: o que vale é a loja ativa ----
select pg_temp.como('clienteAmbas', 'L1');
select pg_temp.esperar(pg_temp.conta('vendas') = 0,               'clienteAmbas na L1 não tem compras');
select pg_temp.esperar(pg_temp.conta('clientes') = 1,             'clienteAmbas na L1 vê o próprio cadastro');
select pg_temp.como('clienteAmbas', 'L2');
select pg_temp.esperar(pg_temp.conta('vendas') = 1,               'clienteAmbas na L2 vê a própria compra');
select pg_temp.esperar(pg_temp.conta('clientes') = 1,             'clienteAmbas na L2 vê o próprio cadastro');
select pg_temp.esperar(pg_temp.conta('vendas', $$deposito_id = '00000000-0000-0000-0000-0000000000a1'$$) = 0,
                       'clienteAmbas na L2 não vê vendas da L1');

-- ---- ex-funcionário (inativo) com cadastro de cliente: vira cliente ----
select pg_temp.como('exfunc', 'L1');
select pg_temp.esperar(pg_temp.conta('vendas') = 0,               'exfunc não vê vendas da loja');
select pg_temp.esperar(pg_temp.conta('clientes') = 1,             'exfunc vê só o próprio cadastro de cliente');
select pg_temp.esperar(pg_temp.conta('funcionarios') <= 0,        'exfunc não vê funcionários');
select pg_temp.esperar(pg_temp.conta('pagamentos') <= 0,          'exfunc não vê contas a pagar');

-- ---- pessoa cliente na L1 e equipe na L2 (misto) ----
select pg_temp.como('misto', 'L1');
select pg_temp.esperar(pg_temp.conta('vendas') = 0,               'misto na L1 (cliente) não vê vendas');
select pg_temp.esperar(pg_temp.conta('clientes') = 1,             'misto na L1 vê só o próprio cadastro');
select pg_temp.como('misto', 'L2');
select pg_temp.esperar(pg_temp.conta('vendas') = 2,               'misto na L2 (equipe) vê as vendas');
select pg_temp.esperar(pg_temp.conta('clientes') = 2,             'misto na L2 (equipe) vê os clientes');
select pg_temp.esperar(pg_temp.conta('pagamentos') <= 0,          'misto na L2 (equipe) não vê contas a pagar');

-- ---- caixa (equipe) da L1 ----
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.conta('vendas') = 2,               'caixa1 vê as vendas da loja');
select pg_temp.esperar(pg_temp.conta('clientes') = 5,             'caixa1 vê os clientes da loja');
-- (Os produtos de teste do Bloco 3, ids …b3…, entram pelo seed-bloco3.sql e ficam fora desta conta.)
select pg_temp.esperar(pg_temp.conta('produtos', $$id::text not like '00000000-0000-0000-0000-b3%'$$) = 1,
                       'caixa1 vê os produtos da loja');
select pg_temp.esperar(pg_temp.conta('pagamentos') = 0,           'caixa1 não vê contas a pagar');
select pg_temp.esperar(pg_temp.conta('funcionarios') <= 0,        'caixa1 não lê a tabela de funcionários');
select pg_temp.esperar(pg_temp.conta('cargos') = 6,               'caixa1 lê os cargos');
select pg_temp.esperar(pg_temp.conta('empresa_config') = 1,       'caixa1 lê empresa_config');
select pg_temp.esperar(pg_temp.afeta('update public.cargos set nome = nome || ''x''') <= 0,
                       'caixa1 não altera cargos');
select pg_temp.esperar(pg_temp.afeta('update public.empresa_config set entregas_habilitadas = false') <= 0,
                       'caixa1 não altera empresa_config');
select pg_temp.esperar(pg_temp.afeta($q$update public.produtos set preco_venda = 11 where id::text not like '00000000-0000-0000-0000-b3%'$q$) = 1,
                       'caixa1 altera produtos');

-- ---- gerente e admin da L1 ----
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.conta('pagamentos') = 1,           'gerente1 lê contas a pagar');
select pg_temp.esperar(pg_temp.conta('funcionarios') = 5,         'gerente1 lê funcionários');
select pg_temp.esperar(pg_temp.conta('vendas') = 2,               'gerente1 vê as vendas');
select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(pg_temp.conta('pagamentos') = 1,           'admin1 lê contas a pagar');
select pg_temp.esperar(pg_temp.conta('funcionarios') = 5,         'admin1 lê funcionários');
select pg_temp.esperar(pg_temp.afeta('update public.cargos set nome = nome') = 6,
                       'admin1 altera cargos da loja');

-- ---- master: opera a loja ativa sem cadastro de funcionário ----
select pg_temp.como('master', 'L1');
select pg_temp.esperar(pg_temp.conta('vendas') = 2,               'master vê as vendas da L1');
select pg_temp.esperar(pg_temp.conta('pagamentos') = 1,           'master lê contas a pagar da L1');
select pg_temp.como('master', 'L2');
select pg_temp.esperar(pg_temp.conta('vendas') = 2,               'master vê as vendas da L2');
select pg_temp.esperar(pg_temp.conta('vendas', $$deposito_id = '00000000-0000-0000-0000-0000000000a1'$$) = 0,
                       'master na L2 só vê a loja ativa');

-- ---- entregador: nenhuma tabela direta, nas duas lojas ----
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar(pg_temp.conta('vendas') <= 0,              'entregador1 não lê vendas direto');
select pg_temp.esperar(pg_temp.conta('entregas') <= 0,            'entregador1 não lê entregas direto');
select pg_temp.esperar(pg_temp.conta('produtos') <= 0,            'entregador1 não lê produtos direto');
select pg_temp.esperar(pg_temp.conta('clientes') <= 0,            'entregador1 não lê clientes direto');
select pg_temp.esperar(pg_temp.conta('pagamentos') <= 0,          'entregador1 não lê contas a pagar');
select pg_temp.como('entregador1', 'L2');
select pg_temp.esperar(pg_temp.conta('vendas') <= 0,              'entregador1 na L2 não lê vendas direto');

-- ---- caixa da L2: nada da L1 ----
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.conta('vendas') = 2,               'caixa2 vê as vendas da L2');
select pg_temp.esperar(pg_temp.conta('vendas', $$deposito_id = '00000000-0000-0000-0000-0000000000a1'$$) = 0,
                       'caixa2 não vê vendas da L1');
select pg_temp.esperar(pg_temp.conta('clientes', $$deposito_id = '00000000-0000-0000-0000-0000000000a1'$$) = 0,
                       'caixa2 não vê clientes da L1');
select pg_temp.esperar(pg_temp.conta('produtos', $$deposito_id = '00000000-0000-0000-0000-0000000000a1'$$) = 0,
                       'caixa2 não vê produtos da L1');
select pg_temp.esperar(pg_temp.conta('pagamentos') = 0,           'caixa2 não vê contas a pagar');

-- ---- sem login ----
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.conta('clientes') <= 0,            'anon não vê clientes');
select pg_temp.esperar(pg_temp.conta('empresa_config') <= 0,      'anon não lê empresa_config');
select pg_temp.esperar(pg_temp.conta('vendas') <= 0,              'anon não vê vendas');
select pg_temp.esperar(pg_temp.conta('funcionarios') <= 0,        'anon não vê funcionários');
select pg_temp.esperar(pg_temp.conta('pagamentos') <= 0,          'anon não vê contas a pagar');


-- ===================== SEÇÃO: escrita, controles positivos e demais tabelas =====================
-- Controles positivos: a mesma lista de colunas que o cliente não pode inserir
-- TEM que funcionar para a equipe (prova que o -1 acima é negação, não erro).
-- Toda sonda de afeta() é desfeita, então nada vaza entre as seções.

-- Uma linha de auditoria da L1 para provar quem lê e quem não lê.
select pg_temp.como('postgres');
insert into public.auditoria (deposito_id, acao, entidade, descricao)
values ('00000000-0000-0000-0000-0000000000a1', 'teste', 'teste', 'linha do teste');

-- ---- equipe (caixa1): controles positivos de insert e delete ----
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.caixa_movimentos (sessao_id, tipo, valor, deposito_id)
  values ('00000000-0000-0000-0000-0000000000f1', 'entrada', 1, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'caixa1 não insere em caixa_movimentos direto (Task 11: só pelas funções)');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pedidos_app (cliente_id, cliente_nome, itens, total, deposito_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Cliente A', '[]'::jsonb, 1, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'caixa1 não insere pedidos_app direto (Task 8: só o servidor grava o pedido)');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.notificacoes (tipo, titulo, mensagem, deposito_id)
  values ('teste', 't', 'm', '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'caixa1 não insere notificacoes direto (Task 8: só o servidor e as funções gravam avisos)');
select pg_temp.esperar(pg_temp.conta('auditoria') <= 0,           'caixa1 não lê auditoria');
select pg_temp.esperar(pg_temp.conta('depositos') = 1,            'caixa1 lê só a própria loja');
select pg_temp.esperar(pg_temp.afeta('update public.depositos set nome = nome') <= 0,
                       'caixa1 não altera depositos');
select pg_temp.esperar(pg_temp.afeta('delete from public.depositos') <= 0,
                       'caixa1 não apaga depositos');
select pg_temp.esperar(pg_temp.afeta('delete from public.cliente_lancamentos') = -1,
                       'caixa1 não apaga fiado da loja (Task 11: só pelas funções)');

-- ---- Task 11 (0064): a equipe só LÊ dinheiro e estoque; grava só pelas funções ----
-- O comando não toca linha nenhuma (where false): sem o privilégio dá 42501 (-1); com o
-- privilégio daria 0, e a asserção falharia sem parar o arquivo.
do $$
declare t text;
begin
  foreach t in array array['vendas','venda_itens','venda_pagamentos','caixa_sessoes','caixa_movimentos',
                           'cliente_lancamentos','estoque_movimentos','cortesias','cortesia_itens'] loop
    perform pg_temp.como('caixa1', 'L1');
    perform pg_temp.esperar(pg_temp.afeta(format('insert into public.%I (deposito_id) select deposito_id from public.%I where false', t, t)) = -1,
                            format('somente leitura: caixa1 não insere em %s', t));
    perform pg_temp.esperar(pg_temp.afeta(format('update public.%I set deposito_id = deposito_id where false', t)) = -1,
                            format('somente leitura: caixa1 não altera %s', t));
    perform pg_temp.esperar(pg_temp.afeta(format('delete from public.%I where false', t)) = -1,
                            format('somente leitura: caixa1 não apaga %s', t));
  end loop;
  perform pg_temp.como('postgres');
end $$;
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.conta('vendas') > 0,                 'somente leitura: caixa1 continua lendo vendas');
-- O backfill do seed (bloco2_migrar_pagamentos) grava um pagamento em cada venda do seed: a11 e a12 na L1.
select pg_temp.esperar(pg_temp.conta('venda_pagamentos') = 2,       'somente leitura: caixa1 lê os pagamentos da L1 (a11 e a12)');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.conta('vendas') = 1,                 'somente leitura: clienteA continua vendo a própria venda');
select pg_temp.esperar(pg_temp.conta('cliente_lancamentos') = 1,    'somente leitura: clienteA continua vendo o próprio fiado');
select pg_temp.esperar(pg_temp.conta('venda_pagamentos') = 0,       'somente leitura: clienteA não lê venda_pagamentos');
select pg_temp.como('anon');
-- anon não tem nem SELECT em venda_pagamentos: conta() devolve -1 (negado).
select pg_temp.esperar(pg_temp.conta('venda_pagamentos') = -1,      'somente leitura: anon não lê venda_pagamentos');
select pg_temp.como('postgres');
select pg_temp.esperar((select count(*) from pg_policies where schemaname = 'public'
    and tablename in ('vendas','venda_itens','venda_pagamentos','caixa_sessoes','caixa_movimentos',
                      'cliente_lancamentos','estoque_movimentos','cortesias','cortesia_itens')
    and cmd <> 'SELECT') = 0,
  'somente leitura: toda política das nove tabelas é SELECT');
select pg_temp.esperar((select count(*) from (values ('vendas'),('venda_itens'),('venda_pagamentos'),('caixa_sessoes'),
      ('caixa_movimentos'),('cliente_lancamentos'),('estoque_movimentos'),('cortesias'),('cortesia_itens')) v(t)
    where (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = v.t
             and p.policyname = 'Equipe lê a loja ativa') <> 1) = 0,
  'somente leitura: cada tabela tem exatamente uma política "Equipe lê a loja ativa"');
select pg_temp.esperar(not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'Equipe opera a loja ativa'
    and tablename in ('vendas','venda_itens','venda_pagamentos','caixa_sessoes','caixa_movimentos',
                      'cliente_lancamentos','estoque_movimentos','cortesias','cortesia_itens')),
  'somente leitura: nenhuma "Equipe opera a loja ativa" sobra nas nove tabelas');
select pg_temp.como('caixa1', 'L1');

-- ---- contas a pagar: gerente/admin gravam, caixa não ----
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pagamentos (descricao, valor, vencimento, deposito_id)
  values ('Nova conta', 5, current_date, '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'gerente1 insere pagamentos');
select pg_temp.esperar(pg_temp.afeta('update public.pagamentos set valor = valor + 1') = 1,
                       'gerente1 altera pagamentos');
select pg_temp.esperar(pg_temp.afeta('delete from public.pagamentos') = 1,
                       'gerente1 apaga pagamentos');
select pg_temp.esperar(pg_temp.conta('auditoria') >= 1,           'gerente1 lê auditoria');
select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pagamentos (descricao, valor, vencimento, deposito_id)
  values ('Nova conta', 5, current_date, '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'admin1 insere pagamentos');
select pg_temp.esperar(pg_temp.afeta('update public.pagamentos set valor = valor + 1') = 1,
                       'admin1 altera pagamentos');
select pg_temp.esperar(pg_temp.afeta('delete from public.pagamentos') = 1,
                       'admin1 apaga pagamentos');
select pg_temp.esperar(pg_temp.conta('auditoria') >= 1,           'admin1 lê auditoria');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pagamentos (descricao, valor, vencimento, deposito_id)
  values ('Nova conta', 5, current_date, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'caixa1 não insere pagamentos');
select pg_temp.esperar(pg_temp.afeta('update public.pagamentos set valor = valor + 1') <= 0,
                       'caixa1 não altera pagamentos');
select pg_temp.esperar(pg_temp.afeta('delete from public.pagamentos') <= 0,
                       'caixa1 não apaga pagamentos');

-- ---- cliente: escrita negada em tudo que é só leitura ----
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.afeta('delete from public.vendas') <= 0,              'clienteA não apaga vendas');
select pg_temp.esperar(pg_temp.afeta('delete from public.cliente_lancamentos') <= 0, 'clienteA não apaga fiado');
select pg_temp.esperar(pg_temp.afeta('delete from public.pedidos_app') <= 0,         'clienteA não apaga pedidos_app');
select pg_temp.esperar(pg_temp.afeta('delete from public.clientes') <= 0,            'clienteA não apaga o cadastro direto');
select pg_temp.esperar(pg_temp.afeta('update public.clientes set limite_fiado = 9999') <= 0,
                       'clienteA não altera o cadastro direto');
select pg_temp.esperar(pg_temp.afeta('update public.vendas set total = 1') <= 0,     'clienteA não altera vendas');
select pg_temp.esperar(pg_temp.conta('depositos') = 1,                               'clienteA lê só a própria loja');
select pg_temp.esperar(pg_temp.afeta('update public.depositos set nome = nome') <= 0,'clienteA não altera depositos');
select pg_temp.esperar(pg_temp.afeta('delete from public.depositos') <= 0,           'clienteA não apaga depositos');
select pg_temp.esperar(pg_temp.conta('auditoria') <= 0,                              'clienteA não lê auditoria (com linha existente)');

-- ---- cliente_enderecos: cliente grava os próprios, equipe grava todos ----
select pg_temp.esperar(pg_temp.conta('cliente_enderecos') = 1,    'clienteA vê só o próprio endereço');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.cliente_enderecos (cliente_id, logradouro, numero, bairro, cidade, uf, deposito_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Rua Nova', '9', 'Centro', 'Cidade', 'SP', '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'clienteA insere endereço próprio');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.cliente_enderecos (cliente_id, logradouro, numero, bairro, cidade, uf, deposito_id)
  values ('00000000-0000-0000-0000-0000000000e2', 'Rua Nova', '9', 'Centro', 'Cidade', 'SP', '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'clienteA não insere endereço de outro cliente');
select pg_temp.esperar(pg_temp.afeta($q$update public.cliente_enderecos set numero = '10'$q$) = 1,
                       'clienteA altera só o próprio endereço');
select pg_temp.esperar(pg_temp.afeta('delete from public.cliente_enderecos') = 1,
                       'clienteA apaga só o próprio endereço');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.conta('cliente_enderecos') = 2,    'caixa1 vê os endereços da loja');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.cliente_enderecos (cliente_id, logradouro, numero, bairro, cidade, uf, deposito_id)
  values ('00000000-0000-0000-0000-0000000000e2', 'Rua Nova', '9', 'Centro', 'Cidade', 'SP', '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'caixa1 insere endereço de cliente');
select pg_temp.esperar(pg_temp.afeta($q$update public.cliente_enderecos set numero = '10'$q$) = 2,
                       'caixa1 altera endereços da loja');
select pg_temp.esperar(pg_temp.afeta('delete from public.cliente_enderecos') = 2,
                       'caixa1 apaga endereços da loja');
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.conta('cliente_enderecos') = 0,    'caixa2 não vê endereços da L1');

-- ---- push_subscriptions: cada um só as próprias ----
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.conta('push_subscriptions') = 1,   'clienteA vê só a própria inscrição de aviso');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ('00000000-0000-0000-0000-0000000000c1', 'https://push.teste/novo', 'p', 'a')$q$) = 1,
                       'clienteA insere a própria inscrição');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ('00000000-0000-0000-0000-0000000000b3', 'https://push.teste/outro', 'p', 'a')$q$) = -1,
                       'clienteA não insere inscrição de outra pessoa');
select pg_temp.esperar(pg_temp.afeta('delete from public.push_subscriptions') = 1,
                       'clienteA apaga só a própria inscrição');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.conta('push_subscriptions') = 1,   'caixa1 vê só a própria inscrição de aviso');
select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(pg_temp.conta('push_subscriptions') = 0,   'admin1 não vê inscrições dos outros');
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.conta('push_subscriptions') <= 0,  'anon não vê inscrições de aviso');

-- ---- depositos: quem lê quais lojas ----
select pg_temp.como('master', 'L1');
select pg_temp.esperar(pg_temp.conta('depositos') = 2,            'master lê todas as lojas');
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar(pg_temp.conta('depositos') = 2,            'entregador1 lê as suas lojas');
select pg_temp.como('clienteAmbas', 'L1');
select pg_temp.esperar(pg_temp.conta('depositos') = 2,            'clienteAmbas lê as suas lojas');
select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(pg_temp.conta('depositos') = 1,            'admin1 lê só a própria loja');
-- (o que o anon vê de depositos é decidido com o cardápio público; fica para a seção "funções")

select pg_temp.como('postgres');

-- ===================== SEÇÃO: níveis =====================
select pg_temp.como('postgres');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1') = 'admin',
                       'nível: admin1 na L1 é admin');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('gerente1'), '00000000-0000-0000-0000-0000000000a1') = 'gerente',
                       'nível: gerente1 na L1 é gerente');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1') = 'equipe',
                       'nível: caixa1 na L1 é equipe');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('entregador1'), '00000000-0000-0000-0000-0000000000a2') = 'entregador',
                       'nível: entregador1 na L2 é entregador');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('misto'), '00000000-0000-0000-0000-0000000000a1') = 'cliente',
                       'nível: misto na L1 é cliente');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('misto'), '00000000-0000-0000-0000-0000000000a2') = 'equipe',
                       'nível: misto na L2 é equipe');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('exfunc'), '00000000-0000-0000-0000-0000000000a1') = 'cliente',
                       'nível: funcionário desativado (exfunc) na L1 vira cliente');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('clienteB'), '00000000-0000-0000-0000-0000000000a2') is null,
                       'nível: clienteB na L2 não tem nível');

-- Nível acompanha a loja ativa (cliente numa, equipe na outra).
select pg_temp.como('misto', 'L1');
select pg_temp.esperar(public.meu_nivel() = 'cliente' and not public.sou_equipe(), 'misto na L1: meu_nivel cliente, não é equipe');
select pg_temp.como('misto', 'L2');
select pg_temp.esperar(public.meu_nivel() = 'equipe' and public.sou_equipe() and not public.sou_gerente(),
                       'misto na L2: meu_nivel equipe, sou_equipe sim, sou_gerente não');
select pg_temp.como('exfunc', 'L1');
select pg_temp.esperar(public.meu_nivel() = 'cliente' and not public.sou_equipe(), 'exfunc na L1 perde a equipe');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(public.sou_gerente() and public.is_admin_or_manager(pg_temp.pessoa('gerente1'))
                       and public.has_role(pg_temp.pessoa('gerente1'), 'manager')
                       and not public.has_role(pg_temp.pessoa('gerente1'), 'admin'),
                       'gerente1: sou_gerente, is_admin_or_manager e has_role manager');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(public.has_role(pg_temp.pessoa('caixa1'), 'staff') and public.is_caixa(pg_temp.pessoa('caixa1'))
                       and not public.is_admin_or_manager(pg_temp.pessoa('caixa1')),
                       'caixa1: staff e caixa, sem admin/gerente');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(public.has_role(pg_temp.pessoa('clienteA'), 'cliente') and not public.sou_equipe(),
                       'clienteA: has_role cliente, não é equipe');

-- Master opera qualquer loja como admin, mesmo sem cadastro de funcionário.
select pg_temp.como('master', 'L2');
select pg_temp.esperar(public.meu_nivel() = 'admin' and public.sou_master() and public.sou_gerente(),
                       'master na L2 (sem cadastro de funcionário): meu_nivel admin');
select pg_temp.esperar(public.is_admin_or_manager(pg_temp.pessoa('master')), 'master é is_admin_or_manager');

-- Mudar o CPF de outro perfil para o do Master não dá Master (o CPF é único, então
-- o do Master é liberado antes; ele continua Master pela tabela).
select pg_temp.como('postgres');
update public.profiles set cpf = null where id = pg_temp.pessoa('master');
update public.profiles set cpf = '12553244738' where id = pg_temp.pessoa('clienteA');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(not public.sou_master() and not public.is_super_admin(pg_temp.pessoa('clienteA')),
                       'clienteA com CPF do Master continua sem ser Master');
select pg_temp.como('postgres');

-- super_admins fechada para o app; view de pendências só para service_role.
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.conta('super_admins') = -1, 'caixa1 não lê super_admins');
select pg_temp.esperar(pg_temp.afeta('insert into public.super_admins (user_id) values (''00000000-0000-0000-0000-0000000000b3'')') = -1,
                       'caixa1 não se torna Master');
select pg_temp.esperar(pg_temp.conta('acessos_pendentes') = -1, 'caixa1 não lê acessos_pendentes');
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.conta('acessos_pendentes') = -1, 'anon não lê acessos_pendentes');
select pg_temp.como('postgres');

-- Cargos padrão de loja nova (mesmo caminho do app: insert direto em depositos).
insert into public.depositos (id, nome, slug, ativo)
  values ('00000000-0000-0000-0000-0000000000a9', 'Loja Nova', 'loja-nova', true);
select pg_temp.esperar((select count(*) from public.cargos where deposito_id = '00000000-0000-0000-0000-0000000000a9') = 6,
                       'loja nova ganha seis cargos');
select pg_temp.esperar((select string_agg(nome || '=' || nivel::text, ',' order by nome)
                          from public.cargos where deposito_id = '00000000-0000-0000-0000-0000000000a9')
  = 'Atendente=equipe,Auxiliar de Serviços Gerais=equipe,Caixa=equipe,Diretor=admin,Entregador=entregador,Gerente=gerente',
                       'cargos da loja nova com o nível do mapeamento');

-- R3: vínculo em usuario_depositos sem cadastro de cliente com portal_usuario_id
-- (nível NULL) conta como cliente e não passa nos bloqueios de equipe.
insert into public.usuario_depositos (user_id, deposito_id)
  values (pg_temp.pessoa('clienteB'), '00000000-0000-0000-0000-0000000000a2');
select pg_temp.como('clienteB', 'L2');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('clienteB'), '00000000-0000-0000-0000-0000000000a2') is null
                       and public.has_role(pg_temp.pessoa('clienteB'), 'cliente'),
                       'vínculo sem cadastro de cliente (nível NULL): has_role cliente é true');
select pg_temp.esperar(not public.has_role(pg_temp.pessoa('clienteB'), 'staff')
                       and not public.is_admin_or_manager(pg_temp.pessoa('clienteB')),
                       'vínculo sem cadastro de cliente: não é staff nem admin/gerente');
select pg_temp.esperar(pg_temp.afeta('update public.clientes set nome = nome') = 0,
                       'vínculo sem cadastro de cliente não altera clientes pela política da equipe');
select pg_temp.como('master', 'L1');
select pg_temp.esperar(not public.has_role(pg_temp.pessoa('master'), 'cliente')
                       and public.has_role(pg_temp.pessoa('master'), 'admin'),
                       'master: has_role admin sim, cliente não');
select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(not public.has_role(pg_temp.pessoa('admin1'), 'cliente')
                       and not public.has_role(pg_temp.pessoa('caixa1'), 'cliente'),
                       'admin e equipe não são cliente');
select pg_temp.como('postgres');

-- Backfill do Master (mesmo INSERT da migração, repetido literalmente).
delete from public.super_admins;
select pg_temp.esperar(not exists (select 1 from public.super_admins), 'super_admins esvaziada para o teste do backfill');
update public.profiles set cpf = '66666666666' where id = pg_temp.pessoa('clienteA');
update public.profiles set cpf = '12553244738' where id = pg_temp.pessoa('master');
INSERT INTO public.super_admins (user_id)
SELECT p.id FROM public.profiles p
WHERE regexp_replace(COALESCE(p.cpf, ''), '\D', '', 'g') = '12553244738'
  AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id)
ON CONFLICT DO NOTHING;
select pg_temp.esperar(exists (select 1 from public.super_admins where user_id = pg_temp.pessoa('master'))
                       and (select count(*) from public.super_admins) = 1,
                       'backfill acha o master pelo CPF');

-- Restaura o estado compartilhado mexido nesta seção.
delete from public.usuario_depositos
  where user_id = pg_temp.pessoa('clienteB') and deposito_id = '00000000-0000-0000-0000-0000000000a2';
-- Gatilhos (auditoria) e FKs desligados só neste apagamento; limpa o que o gatilho criou.
set local session_replication_role = replica;
do $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c
           join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name
          where c.table_schema = 'public' and c.column_name = 'deposito_id' and x.table_type = 'BASE TABLE' loop
    execute format('delete from public.%I where deposito_id = %L', t, '00000000-0000-0000-0000-0000000000a9');
  end loop;
end $$;
delete from public.depositos where id = '00000000-0000-0000-0000-0000000000a9';
set local session_replication_role = origin;
select pg_temp.esperar(not exists (select 1 from public.depositos where id = '00000000-0000-0000-0000-0000000000a9')
  and (select cpf from public.profiles where id = pg_temp.pessoa('master')) = '12553244738'
  and (select cpf from public.profiles where id = pg_temp.pessoa('clienteA')) = '66666666666'
  and not exists (select 1 from public.usuario_depositos where user_id = pg_temp.pessoa('clienteB') and deposito_id = '00000000-0000-0000-0000-0000000000a2'),
  'estado compartilhado restaurado ao fim da seção níveis');
select pg_temp.como('postgres');

-- ===================== SEÇÃO: perfil =====================
-- Só leitura/rollback: todas as sondas usam afeta() (efeito sempre desfeito).
select pg_temp.como('clienteA');
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set cpf = '12553244738' where id = auth.uid()$q$) = -1,
  'perfil: clienteA não troca o próprio CPF');
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set email = 'x@x.com' where id = auth.uid()$q$) = -1,
  'perfil: clienteA não troca o próprio e-mail');
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set must_change_password = true where id = auth.uid()$q$) = -1,
  'perfil: clienteA não mexe em must_change_password');
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set deposito_ativo_id = '00000000-0000-0000-0000-0000000000a1' where id = auth.uid()$q$) = 1,
  'perfil: clienteA troca a própria loja ativa');
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set nome = 'x' where id = auth.uid()$q$) = 1,
  'perfil: clienteA troca o próprio nome');
select pg_temp.esperar(pg_temp.afeta(format($q$update public.profiles set nome = 'x' where id = %L$q$, pg_temp.pessoa('clienteB'))) = 0,
  'perfil: clienteA não altera o perfil de clienteB (0 linhas)');
select pg_temp.como('gerente1');
select pg_temp.esperar(pg_temp.afeta(format($q$update public.profiles set nome = 'x' where id = %L$q$, pg_temp.pessoa('caixa1'))) = 0,
  'perfil: gerente1 não altera o perfil de caixa1 (0 linhas)');
-- Gatilho isolado (defesa em profundidade): como dono (sem RLS nem grants) mas com
-- claim de usuário logado, a troca de CPF/e-mail/flag ainda é negada.
select pg_temp.como('postgres');
select set_config('request.jwt.claims',
  json_build_object('sub', pg_temp.pessoa('clienteA'), 'role', 'authenticated')::text, true);
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set cpf = '12553244738' where id = auth.uid()$q$) = -1,
  'perfil: gatilho nega troca de CPF para authenticated mesmo sem grants');
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set email = 'x@x.com' where id = auth.uid()$q$) = -1,
  'perfil: gatilho nega troca de e-mail para authenticated');
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set must_change_password = true where id = auth.uid()$q$) = -1,
  'perfil: gatilho nega must_change_password para authenticated');
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set nome = 'x' where id = auth.uid()$q$) = 1,
  'perfil: gatilho deixa trocar nome');
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set cpf = '12553244738' where id = '00000000-0000-0000-0000-0000000000c1'$q$) = -1,
  'perfil: gatilho nega troca de CPF para anon');
-- service_role e ausência de claim (migrações, seed, superusuário) passam.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set cpf = cpf, must_change_password = not must_change_password where id = '00000000-0000-0000-0000-0000000000c1'$q$) = 1,
  'perfil: service_role altera campos protegidos');
select set_config('request.jwt.claims', '', true);
select pg_temp.esperar(pg_temp.afeta($q$update public.profiles set email = email || '' where id = '00000000-0000-0000-0000-0000000000c1'$q$) = 1,
  'perfil: sem claim (migração/seed) altera campos protegidos');
-- Só a política própria de UPDATE sobrevive.
select pg_temp.esperar((select count(*) from pg_policies where schemaname='public' and tablename='profiles' and cmd in ('UPDATE','ALL')) = 1,
  'perfil: uma única política de UPDATE em profiles');
select pg_temp.como('postgres');

-- ===================== SEÇÃO: tabelas =====================
-- Seção 4 do spec: cada grupo de tabelas × cada pessoa × select/insert/update/delete.
-- As linhas extras abaixo ficam até o ROLLBACK do arquivo (esta é a última seção
-- antes do FIM), para nenhuma tabela da operação ficar vazia na L1 e as negações
-- não passarem por "0 = 0".
select pg_temp.como('postgres');
insert into public.categorias (id, nome, prefixo, deposito_id)
  values ('00000000-0000-0000-0000-00000000ca71', 'Categoria L1', 71, '00000000-0000-0000-0000-0000000000a1');
insert into public.subcategorias (categoria_id, nome, deposito_id)
  values ('00000000-0000-0000-0000-00000000ca71', 'Sub L1', '00000000-0000-0000-0000-0000000000a1');
insert into public.fornecedores (razao_social, deposito_id) values ('Fornecedor L1', '00000000-0000-0000-0000-0000000000a1');
insert into public.estoque_movimentos (produto_id, tipo, quantidade, deposito_id)
  values ('00000000-0000-0000-0000-0000000000d1', 'ajuste', 1, '00000000-0000-0000-0000-0000000000a1');
insert into public.cortesias (id, tipo, justificativa, deposito_id)
  values ('00000000-0000-0000-0000-00000000c071', 'cortesia', 'teste', '00000000-0000-0000-0000-0000000000a1');
insert into public.cortesia_itens (cortesia_id, produto_id, quantidade, deposito_id)
  values ('00000000-0000-0000-0000-00000000c071', '00000000-0000-0000-0000-0000000000d1', 1, '00000000-0000-0000-0000-0000000000a1');
insert into public.produto_tags (produto_id, tag_id, deposito_id)
  select '00000000-0000-0000-0000-0000000000d1', t.id, t.deposito_id from public.tags t
   where t.deposito_id = '00000000-0000-0000-0000-0000000000a1' order by t.nome limit 1;
insert into public.nfce_notas (venda_id, ref, deposito_id)
  values ('00000000-0000-0000-0000-000000000a11', 'ref-teste', '00000000-0000-0000-0000-0000000000a1');
insert into public.notificacoes (tipo, titulo, mensagem, deposito_id)
  values ('teste', 't', 'm', '00000000-0000-0000-0000-0000000000a1');
insert into public.caixa_movimentos (sessao_id, tipo, valor, deposito_id)
  values ('00000000-0000-0000-0000-0000000000f1', 'entrada', 1, '00000000-0000-0000-0000-0000000000a1');
insert into public.pagamentos_recorrentes (nome, deposito_id) values ('Aluguel L1', '00000000-0000-0000-0000-0000000000a1');
insert into public.caixa_auditoria (deposito_id, operador_id, responsavel_id, registro_id, tipo, acao, motivo, antes)
  values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1',
          '00000000-0000-0000-0000-000000000a11', 'venda', 'teste', 'teste', '{}'::jsonb);
insert into public.auditoria (deposito_id, acao, entidade, descricao)
  values ('00000000-0000-0000-0000-0000000000a1', 'teste', 'teste', 'linha do teste (tabelas)');

-- Delete que deve ser negado: true se nada foi apagado (0 linhas ou 42501). Se o
-- delete chegou a uma linha e só parou numa FK (23503), a política deixou passar: false.
create function pg_temp.nao_apaga(comando text) returns boolean
language plpgsql as $$
begin
  return pg_temp.afeta(comando) <= 0;
exception when foreign_key_violation then
  return false;
end $$;

-- ---- Operação: equipe lê e grava na loja ativa; entregador, cliente (fora das
--      próprias linhas) e anon nada ----
do $$
declare
  t text; n1 int; n2 int; quem text;
  l1 constant text := '00000000-0000-0000-0000-0000000000a1';
  l2 constant text := '00000000-0000-0000-0000-0000000000a2';
  -- Linhas próprias que cada cliente vê (tabela -> quantidade) na loja indicada.
  proprio_a jsonb := '{"vendas":1,"venda_itens":1,"cliente_lancamentos":1,"pedidos_app":1,"entregas":1,"clientes":1,"cliente_enderecos":1}';
  proprio_ex jsonb := '{"vendas":0,"venda_itens":0,"cliente_lancamentos":0,"pedidos_app":0,"entregas":0,"clientes":1,"cliente_enderecos":0}';
  proprio_ambas_l2 jsonb := '{"vendas":1,"venda_itens":1,"cliente_lancamentos":1,"pedidos_app":1,"entregas":1,"clientes":1,"cliente_enderecos":0}';
  proprio_misto_l1 jsonb := '{"vendas":0,"venda_itens":0,"cliente_lancamentos":0,"pedidos_app":0,"entregas":0,"clientes":1,"cliente_enderecos":0}';
  pessoa_cliente record;
begin
  foreach t in array array['vendas','venda_itens','caixa_sessoes','caixa_movimentos','estoque_movimentos',
                           'cortesias','cortesia_itens','produtos','categorias','subcategorias','tags',
                           'produto_tags','fornecedores','clientes','cliente_enderecos','cliente_lancamentos',
                           'entregas','pedidos_app','nfce_notas','notificacoes'] loop
    perform pg_temp.como('postgres');
    execute format('select count(*) filter (where deposito_id = %L), count(*) filter (where deposito_id = %L) from public.%I',
                   l1, l2, t) into n1, n2;
    perform pg_temp.esperar(n1 > 0, format('tabelas: fixture tem linha de %s na L1', t));

    -- equipe, gerente, admin e Master: tudo da loja ativa, nada da outra.
    foreach quem in array array['caixa1','gerente1','admin1','master'] loop
      perform pg_temp.como(quem, 'L1');
      perform pg_temp.esperar(pg_temp.conta(t) = n1, format('tabelas: %s lê %s da L1 (%s)', quem, t, n1));
      perform pg_temp.esperar(pg_temp.conta(t, format('deposito_id = %L', l2)) = 0, format('tabelas: %s não lê %s da L2', quem, t));
      -- Task 11: dinheiro e estoque só pelas funções (42501); as demais, a loja ativa inteira.
      perform pg_temp.esperar(pg_temp.afeta(format('update public.%I set deposito_id = deposito_id', t))
                                = case when t in ('vendas','venda_itens','caixa_sessoes','caixa_movimentos','estoque_movimentos',
                                                  'cortesias','cortesia_itens','cliente_lancamentos') then -1 else n1 end,
                              format('tabelas: %s altera %s da L1 (dinheiro e estoque: só pelas funções)', quem, t));
    end loop;
    perform pg_temp.como('caixa2', 'L2');
    perform pg_temp.esperar(pg_temp.conta(t) = n2, format('tabelas: caixa2 lê %s da L2 (%s)', t, n2));
    perform pg_temp.esperar(pg_temp.conta(t, format('deposito_id = %L', l1)) = 0, format('tabelas: caixa2 não lê %s da L1', t));
    perform pg_temp.esperar(pg_temp.afeta(format('update public.%I set deposito_id = deposito_id where deposito_id = %L', t, l1)) <= 0,
                            format('tabelas: caixa2 não altera %s da L1', t));
    perform pg_temp.esperar(pg_temp.nao_apaga(format('delete from public.%I where deposito_id = %L', t, l1)),
                            format('tabelas: caixa2 não apaga %s da L1', t));
    -- Review Focus 1: misto é equipe na L2.
    perform pg_temp.como('misto', 'L2');
    perform pg_temp.esperar(pg_temp.conta(t) = n2, format('tabelas: misto na L2 (equipe) lê %s da L2 (%s)', t, n2));

    -- entregador: nenhuma tabela direta, nas duas lojas.
    foreach quem in array array['L1','L2'] loop
      perform pg_temp.como('entregador1', quem);
      perform pg_temp.esperar(pg_temp.conta(t) <= 0, format('tabelas: entregador1 na %s não lê %s', quem, t));
      perform pg_temp.esperar(pg_temp.afeta(format('update public.%I set deposito_id = deposito_id', t)) <= 0,
                              format('tabelas: entregador1 na %s não altera %s', quem, t));
      perform pg_temp.esperar(pg_temp.nao_apaga(format('delete from public.%I', t)),
                              format('tabelas: entregador1 na %s não apaga %s', quem, t));
    end loop;

    -- clientes: só as próprias linhas (leitura); escrita só nos próprios endereços.
    for pessoa_cliente in
      select * from (values ('clienteA','L1', proprio_a), ('exfunc','L1', proprio_ex),
                            ('clienteAmbas','L2', proprio_ambas_l2), ('misto','L1', proprio_misto_l1)) v(p, loja, proprio)
    loop
      perform pg_temp.como(pessoa_cliente.p, pessoa_cliente.loja);
      if pessoa_cliente.proprio ? t then
        perform pg_temp.esperar(pg_temp.conta(t) = (pessoa_cliente.proprio->>t)::int,
          format('tabelas: %s na %s vê só as próprias linhas de %s (%s)', pessoa_cliente.p, pessoa_cliente.loja, t, pessoa_cliente.proprio->>t));
      else
        perform pg_temp.esperar(pg_temp.conta(t) <= 0,
          format('tabelas: %s na %s não lê %s', pessoa_cliente.p, pessoa_cliente.loja, t));
      end if;
      if t <> 'cliente_enderecos' then
        perform pg_temp.esperar(pg_temp.afeta(format('update public.%I set deposito_id = deposito_id', t)) <= 0,
          format('tabelas: %s na %s não altera %s', pessoa_cliente.p, pessoa_cliente.loja, t));
        perform pg_temp.esperar(pg_temp.nao_apaga(format('delete from public.%I', t)),
          format('tabelas: %s na %s não apaga %s', pessoa_cliente.p, pessoa_cliente.loja, t));
      end if;
    end loop;

    -- R3: vínculo sem cadastro (clienteB ligado à L2 sem cliente lá) não vê nada da L2.
    perform pg_temp.como('postgres');
    insert into public.usuario_depositos (user_id, deposito_id) values (pg_temp.pessoa('clienteB'), l2::uuid)
      on conflict do nothing;
    perform pg_temp.como('clienteB', 'L2');
    perform pg_temp.esperar(pg_temp.conta(t) <= 0, format('tabelas: vínculo sem cadastro (clienteB na L2) não lê %s', t));
    perform pg_temp.como('postgres');
    delete from public.usuario_depositos where user_id = pg_temp.pessoa('clienteB') and deposito_id = l2::uuid;

    -- sem login: nada.
    perform pg_temp.como('anon');
    perform pg_temp.esperar(pg_temp.conta(t) <= 0, format('tabelas: anon não lê %s', t));
    perform pg_temp.esperar(pg_temp.afeta(format('update public.%I set deposito_id = deposito_id', t)) <= 0,
                            format('tabelas: anon não altera %s', t));
    perform pg_temp.esperar(pg_temp.nao_apaga(format('delete from public.%I', t)),
                            format('tabelas: anon não apaga %s', t));
  end loop;
  perform pg_temp.como('postgres');
end $$;

-- Inserts da operação (tabela simples: categorias).
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.categorias (nome, prefixo, deposito_id) values ('Nova', 72, '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'tabelas: caixa1 insere categoria na L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.categorias (nome, prefixo, deposito_id) values ('Nova', 72, '00000000-0000-0000-0000-0000000000a2')$q$) = -1,
                       'tabelas: caixa1 não insere categoria na L2');
select pg_temp.esperar(pg_temp.afeta('delete from public.subcategorias') = 1, 'tabelas: caixa1 apaga subcategoria da L1');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.categorias (nome, prefixo, deposito_id) values ('Nova', 72, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'tabelas: clienteA não insere categoria');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.vendas (tipo, cliente_id, deposito_id) values ('balcao', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'tabelas: clienteA não insere venda');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.cliente_lancamentos (cliente_id, tipo, valor, deposito_id) values ('00000000-0000-0000-0000-0000000000e1', 'credito', 999, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'tabelas: clienteA não insere lançamento de fiado');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.clientes (nome, cpf, telefone, deposito_id, portal_usuario_id) values ('X', '13131313131', '11981000099', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1')$q$) = -1,
                       'tabelas: clienteA não insere cadastro de cliente');
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.categorias (nome, prefixo, deposito_id) values ('Nova', 72, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'tabelas: entregador1 não insere categoria');
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.categorias (nome, prefixo, deposito_id) values ('Nova', 72, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'tabelas: anon não insere categoria');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.cliente_enderecos (cliente_id, logradouro, numero, bairro, cidade, uf, deposito_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Rua Nova', '9', 'Centro', 'Cidade', 'SP', '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'tabelas: anon não insere endereço');

-- ---- Gestão: funcionários (só gerente), cargos e empresa_config (equipe lê, gerente grava) ----
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.conta('funcionarios') = 5 and pg_temp.conta('cargos') = 6 and pg_temp.conta('empresa_config') = 1,
                       'tabelas: gerente1 lê funcionários, cargos e empresa_config da L1');
select pg_temp.esperar(pg_temp.afeta('update public.funcionarios set nome = nome') = 5, 'tabelas: gerente1 altera funcionários');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.funcionarios (nome, cpf, deposito_id) values ('Novo', '14141414141', '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'tabelas: gerente1 insere funcionário');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.cargos (nome, deposito_id) values ('Novo cargo', '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'tabelas: gerente1 insere cargo');
select pg_temp.esperar(pg_temp.afeta($q$delete from public.cargos where nome = 'Auxiliar de Serviços Gerais'$q$) = 1,
                       'tabelas: gerente1 apaga cargo sem funcionário');
select pg_temp.esperar(pg_temp.afeta('update public.empresa_config set entregas_habilitadas = entregas_habilitadas') = 1,
                       'tabelas: gerente1 altera empresa_config');
select pg_temp.esperar(pg_temp.afeta($q$update public.funcionarios set nome = nome where deposito_id = '00000000-0000-0000-0000-0000000000a2'$q$) <= 0,
                       'tabelas: gerente1 não altera funcionários da L2');
select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(pg_temp.afeta('update public.empresa_config set entregas_habilitadas = entregas_habilitadas') = 1,
                       'tabelas: admin1 altera empresa_config');
select pg_temp.esperar(pg_temp.afeta('update public.funcionarios set nome = nome') = 5, 'tabelas: admin1 altera funcionários');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.conta('funcionarios') <= 0,   'tabelas: caixa1 não lê funcionários');
select pg_temp.esperar(pg_temp.conta('cargos') = 6,          'tabelas: caixa1 lê cargos');
select pg_temp.esperar(pg_temp.conta('empresa_config') = 1,  'tabelas: caixa1 lê empresa_config só da loja ativa');
select pg_temp.esperar(pg_temp.afeta('update public.funcionarios set nome = nome') <= 0, 'tabelas: caixa1 não altera funcionários');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.funcionarios (nome, cpf, deposito_id) values ('Novo', '14141414141', '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'tabelas: caixa1 não insere funcionário');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.cargos (nome, deposito_id) values ('Novo cargo', '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'tabelas: caixa1 não insere cargo');
select pg_temp.esperar(pg_temp.nao_apaga('delete from public.cargos'), 'tabelas: caixa1 não apaga cargos');
select pg_temp.esperar(pg_temp.nao_apaga('delete from public.empresa_config'), 'tabelas: caixa1 não apaga empresa_config');
select pg_temp.como('misto', 'L2');
select pg_temp.esperar(pg_temp.conta('cargos') = 6 and pg_temp.conta('funcionarios') <= 0,
                       'tabelas: misto na L2 (equipe) lê cargos e não lê funcionários');
do $$
declare quem text; loja text; t text;
begin
  for quem, loja in select * from (values ('entregador1','L1'), ('clienteA','L1'), ('exfunc','L1'), ('misto','L1'), ('anon', null)) v(p, l) loop
    foreach t in array array['funcionarios','cargos','empresa_config'] loop
      perform pg_temp.como(quem, loja);
      perform pg_temp.esperar(pg_temp.conta(t) <= 0, format('tabelas: %s não lê %s', quem, t));
      perform pg_temp.esperar(pg_temp.afeta(format('update public.%I set deposito_id = deposito_id', t)) <= 0,
                              format('tabelas: %s não altera %s', quem, t));
      perform pg_temp.esperar(pg_temp.nao_apaga(format('delete from public.%I', t)),
                              format('tabelas: %s não apaga %s', quem, t));
    end loop;
  end loop;
  perform pg_temp.como('postgres');
end $$;

-- ---- Contas a pagar e auditoria: só gerente/admin; ninguém insere auditoria direto ----
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.conta('pagamentos_recorrentes') = 1, 'tabelas: gerente1 lê pagamentos recorrentes');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pagamentos_recorrentes (nome, deposito_id) values ('Luz', '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'tabelas: gerente1 insere pagamento recorrente');
select pg_temp.esperar(pg_temp.conta('caixa_auditoria') = 1, 'tabelas: gerente1 lê caixa_auditoria');
select pg_temp.esperar(pg_temp.conta('pagamentos', $$deposito_id = '00000000-0000-0000-0000-0000000000a2'$$) = 0,
                       'tabelas: gerente1 não lê contas a pagar da L2');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.auditoria (deposito_id, acao, entidade) values ('00000000-0000-0000-0000-0000000000a1', 'forjada', 'x')$q$) = -1,
                       'tabelas: gerente1 não insere auditoria direto');
select pg_temp.esperar(pg_temp.nao_apaga('delete from public.auditoria'), 'tabelas: gerente1 não apaga auditoria');
select pg_temp.esperar(pg_temp.afeta($q$update public.auditoria set descricao = 'x'$q$) <= 0, 'tabelas: gerente1 não altera auditoria');
select pg_temp.como('master', 'L1');
select pg_temp.esperar(pg_temp.conta('auditoria') >= 1 and pg_temp.conta('pagamentos') = 1, 'tabelas: master lê auditoria e contas da L1');
do $$
declare quem text; loja text; t text;
begin
  for quem, loja in select * from (values ('caixa1','L1'), ('misto','L2'), ('entregador1','L1'), ('clienteA','L1'), ('exfunc','L1'), ('anon', null)) v(p, l) loop
    foreach t in array array['pagamentos','pagamentos_recorrentes','auditoria','caixa_auditoria'] loop
      perform pg_temp.como(quem, loja);
      perform pg_temp.esperar(pg_temp.conta(t) <= 0, format('tabelas: %s não lê %s', quem, t));
      perform pg_temp.esperar(pg_temp.afeta(format('update public.%I set deposito_id = deposito_id', t)) <= 0,
                              format('tabelas: %s não altera %s', quem, t));
      perform pg_temp.esperar(pg_temp.nao_apaga(format('delete from public.%I', t)),
                              format('tabelas: %s não apaga %s', quem, t));
    end loop;
    perform pg_temp.esperar(pg_temp.afeta($q$insert into public.pagamentos_recorrentes (nome, deposito_id) values ('Luz', '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                            format('tabelas: %s não insere pagamento recorrente', quem));
    perform pg_temp.esperar(pg_temp.afeta($q$insert into public.auditoria (deposito_id, acao, entidade) values ('00000000-0000-0000-0000-0000000000a1', 'forjada', 'x')$q$) = -1,
                            format('tabelas: %s não insere auditoria direto', quem));
  end loop;
  perform pg_temp.como('postgres');
end $$;

-- ---- Anexos de contas a pagar (bucket pagamentos): só gerente, pasta da loja ativa ----
select pg_temp.como('postgres');
insert into storage.buckets (id, name, public) values ('pagamentos', 'pagamentos', false) on conflict (id) do nothing;
insert into storage.objects (bucket_id, name) values ('pagamentos', '00000000-0000-0000-0000-0000000000a1/boleto.pdf');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$select 1 from storage.objects where bucket_id = 'pagamentos'$q$) = 1,
                       'tabelas: gerente1 lê anexo de contas a pagar da L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into storage.objects (bucket_id, name) values ('pagamentos', '00000000-0000-0000-0000-0000000000a1/novo.pdf')$q$) = 1,
                       'tabelas: gerente1 envia anexo na pasta da L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into storage.objects (bucket_id, name) values ('pagamentos', '00000000-0000-0000-0000-0000000000a2/novo.pdf')$q$) = -1,
                       'tabelas: gerente1 não envia anexo na pasta da L2');
do $$
declare quem text; loja text;
begin
  for quem, loja in select * from (values ('caixa1','L1'), ('entregador1','L1'), ('clienteA','L1'), ('anon', null)) v(p, l) loop
    perform pg_temp.como(quem, loja);
    perform pg_temp.esperar(coalesce(pg_temp.afeta($q$select 1 from storage.objects where bucket_id = 'pagamentos'$q$), 0) <= 0,
                            format('tabelas: %s não lê anexos de contas a pagar', quem));
    perform pg_temp.esperar(pg_temp.afeta($q$insert into storage.objects (bucket_id, name) values ('pagamentos', '00000000-0000-0000-0000-0000000000a1/x.pdf')$q$) = -1,
                            format('tabelas: %s não envia anexo de contas a pagar', quem));
  end loop;
  perform pg_temp.como('postgres');
end $$;

-- ---- usuario_depositos: só as próprias linhas, ninguém se liga a outra loja ----
select pg_temp.como('clienteAmbas', 'L1');
select pg_temp.esperar(pg_temp.conta('usuario_depositos') = 2, 'tabelas: clienteAmbas vê os próprios 2 vínculos');
select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(pg_temp.conta('usuario_depositos') = 1, 'tabelas: admin1 vê só o próprio vínculo');
select pg_temp.como('master', 'L1');
select pg_temp.esperar(pg_temp.conta('usuario_depositos') = 2, 'tabelas: master vê só os próprios vínculos');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.usuario_depositos (user_id, deposito_id) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2')$q$) = -1,
                       'tabelas: clienteA não se liga a outra loja');
select pg_temp.esperar(pg_temp.nao_apaga('delete from public.usuario_depositos'), 'tabelas: clienteA não apaga vínculos');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.usuario_depositos (user_id, deposito_id) values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a2')$q$) = -1,
                       'tabelas: gerente1 não cria vínculo pelo navegador');
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.conta('usuario_depositos') <= 0, 'tabelas: anon não lê vínculos');

-- ---- depositos: só Master grava ----
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.depositos (nome, slug) values ('X', 'x-teste')$q$) = -1,
                       'tabelas: caixa1 não cria loja');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.afeta('update public.depositos set nome = nome') <= 0, 'tabelas: gerente1 não altera loja');
select pg_temp.como('master', 'L1');
select pg_temp.esperar(pg_temp.afeta('update public.depositos set nome = nome') = 2, 'tabelas: master altera lojas');

-- ---- Carry da Task 3: loja ativa apontada para loja sem vínculo não dá acesso ----
select pg_temp.como('clienteA', 'L2');
select pg_temp.esperar(public.deposito_ativo(pg_temp.pessoa('clienteA')) = '00000000-0000-0000-0000-0000000000a1',
                       'tabelas: clienteA com loja ativa L2 (sem vínculo) cai na L1');
select pg_temp.esperar(pg_temp.conta('vendas') = 1 and pg_temp.conta('clientes') = 1, 'tabelas: clienteA com loja ativa L2 vê só o próprio da L1');
select pg_temp.esperar(pg_temp.conta('vendas', $$deposito_id = '00000000-0000-0000-0000-0000000000a2'$$) = 0
                       and pg_temp.conta('clientes', $$deposito_id = '00000000-0000-0000-0000-0000000000a2'$$) = 0,
                       'tabelas: clienteA com loja ativa L2 não vê nada da L2');
select pg_temp.como('caixa1', 'L2');
select pg_temp.esperar(pg_temp.conta('vendas', $$deposito_id = '00000000-0000-0000-0000-0000000000a2'$$) = 0
                       and pg_temp.conta('vendas') = 2,
                       'tabelas: caixa1 com loja ativa L2 (sem vínculo) continua só na L1');
select pg_temp.esperar(pg_temp.afeta($q$update public.produtos set preco_venda = 0 where deposito_id = '00000000-0000-0000-0000-0000000000a2'$q$) = 0,
                       'tabelas: caixa1 com loja ativa L2 não altera produtos da L2');
select pg_temp.como('postgres');
update public.profiles set deposito_ativo_id = '00000000-0000-0000-0000-0000000000a1'
 where id in (pg_temp.pessoa('clienteA'), pg_temp.pessoa('caixa1'));

-- ---- equipe_resumo(): funcionários da loja ativa só para a equipe ----
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar((select count(*) from public.equipe_resumo()) = 5, 'tabelas: equipe_resumo como caixa1 devolve os 5 da L1');
select pg_temp.esperar((select count(*) from public.equipe_resumo() where nivel = 'entregador' and nome = 'Entregador Um') = 1,
                       'tabelas: equipe_resumo traz o entregador com nível');
select pg_temp.como('misto', 'L2');
select pg_temp.esperar((select count(*) from public.equipe_resumo()) = 3, 'tabelas: equipe_resumo como misto na L2 devolve os 3 da L2');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar((select count(*) from public.equipe_resumo()) = 0, 'tabelas: equipe_resumo como clienteA devolve 0');
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar((select count(*) from public.equipe_resumo()) = 0, 'tabelas: equipe_resumo como entregador1 devolve 0');

-- ---- empresa_config_publica(): só campos públicos, para anon e logado ----
select pg_temp.como('anon');
select pg_temp.esperar((public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1')->>'nome') = 'Loja Um',
                       'tabelas: empresa_config_publica(L1) como anon devolve o nome');
select pg_temp.esperar(not (public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1') ?| array['cnpj','inscricao_estadual','email','razao_social','nfce_habilitado','nfce_ambiente']),
                       'tabelas: empresa_config_publica não tem cnpj, IE, e-mail nem NF-e');
select pg_temp.esperar(public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1') ?& array['logo_url','bloqueado','mensagem_bloqueio','entregas_habilitadas','faixa_1_km','taxa_entrega_padrao','logradouro'],
                       'tabelas: empresa_config_publica tem logo, bloqueio, entregas, faixas e endereço');
select pg_temp.como('postgres');
update public.empresa_config set data_limite_acesso = current_date - 2 where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar((public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1')->>'bloqueado')::boolean
                       and public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1')->>'mensagem_bloqueio' is not null,
                       'tabelas: empresa_config_publica mostra o bloqueio vencido ao cliente');
-- Minor da revisão final: cliente e visitante recebem só "bloqueado", nunca a data limite.
select pg_temp.esperar(not (public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1') ? 'data_limite_acesso'),
                       'tabelas: empresa_config_publica não devolve data_limite_acesso ao cliente');
select pg_temp.como('anon');
select pg_temp.esperar(not (public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1') ? 'data_limite_acesso')
                       and (public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1')->>'bloqueado')::boolean,
                       'tabelas: empresa_config_publica dá ao anon o bloqueio sem a data limite');
select pg_temp.como('postgres');
update public.empresa_config set data_limite_acesso = null where deposito_id = '00000000-0000-0000-0000-0000000000a1';

-- ---- cliente_historico(): compras do cliente logado na loja ativa ----
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(jsonb_array_length(public.cliente_historico()) = 1, 'tabelas: cliente_historico como clienteA devolve 1 compra');
select pg_temp.esperar(public.cliente_historico()->0->'itens'->0->>'descricao' = 'Produto L1',
                       'tabelas: cliente_historico traz a descrição do produto');
select pg_temp.esperar(public.cliente_historico()->0->'entrega'->>'entregador_primeiro_nome' = 'Entregador',
                       'tabelas: cliente_historico traz só o primeiro nome do entregador');
select pg_temp.esperar(public.cliente_historico()->0 ?& array['numero','status','total','taxa_entrega','taxa_servico','desconto','forma_pagamento','finalizada_em','created_at'],
                       'tabelas: cliente_historico traz os campos da compra');
select pg_temp.como('clienteAmbas', 'L2');
select pg_temp.esperar(jsonb_array_length(public.cliente_historico()) = 1, 'tabelas: cliente_historico como clienteAmbas na L2 devolve 1');
select pg_temp.como('clienteAmbas', 'L1');
select pg_temp.esperar(jsonb_array_length(public.cliente_historico()) = 0, 'tabelas: cliente_historico como clienteAmbas na L1 devolve 0');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(jsonb_array_length(public.cliente_historico()) = 0, 'tabelas: cliente_historico como caixa1 (sem cadastro) devolve 0');

-- ---- Aviso de catálogo em tempo real (canal público, sem dados) ----
select pg_temp.como('postgres');
select pg_temp.esperar((select count(distinct c.relname) from pg_trigger g join pg_class c on c.oid = g.tgrelid
                         where g.tgname = 'tg_catalogo_aviso' and c.relnamespace = 'public'::regnamespace
                           and c.relname in ('produtos','produto_tags','tags','categorias','subcategorias','empresa_config','caixa_sessoes')) = 7,
                       'tabelas: gatilho tg_catalogo_aviso nas 7 tabelas do catálogo');
-- (O gatilho manda um aviso por loja por transação; este arquivo é uma transação só e o
-- realtime.messages guarda avisos antigos: confere só os desta transação. O realtime.send
-- acrescenta só um "id" ao payload.)
select pg_temp.como('caixa1', 'L1');
-- Mudança real de preço (desde 0052 uma alteração só de estoque/updated_at não avisa) e volta.
update public.produtos set preco_venda = preco_venda + 1 where id = '00000000-0000-0000-0000-0000000000d1';
update public.produtos set preco_venda = preco_venda - 1 where id = '00000000-0000-0000-0000-0000000000d1';
select pg_temp.como('postgres');
select pg_temp.esperar(exists (select 1 from realtime.messages where inserted_at >= timezone('utc', now()) and topic = 'catalogo:00000000-0000-0000-0000-0000000000a1'
                                  and event = 'mudou' and not private and (payload - 'id') = '{}'::jsonb),
                       'tabelas: alteração do catálogo avisa o canal público catalogo:<loja>, sem dados');
-- DELETE usa OLD: a L2 ainda não teve mudança de catálogo nesta transação.
select pg_temp.esperar(not exists (select 1 from realtime.messages where inserted_at >= timezone('utc', now()) and topic = 'catalogo:00000000-0000-0000-0000-0000000000a2'),
                       'tabelas: nenhum aviso da L2 antes de mexer nela');
delete from public.tags where id = (select id from public.tags where deposito_id = '00000000-0000-0000-0000-0000000000a2' order by nome limit 1);
select pg_temp.esperar(exists (select 1 from realtime.messages where inserted_at >= timezone('utc', now()) and topic = 'catalogo:00000000-0000-0000-0000-0000000000a2' and event = 'mudou'),
                       'tabelas: apagar uma tag avisa o canal da loja (DELETE via OLD)');

-- ---- Bloqueio do sistema (data_limite_acesso): só Master ou servidor alteram ----
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.afeta('update public.empresa_config set data_limite_acesso = current_date + 30') = -1,
                       'tabelas: gerente1 não altera data_limite_acesso');
select pg_temp.esperar(pg_temp.afeta('update public.empresa_config set entregas_habilitadas = not entregas_habilitadas') = 1,
                       'tabelas: gerente1 altera um campo comum de empresa_config');
select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(pg_temp.afeta('update public.empresa_config set data_limite_acesso = current_date + 30') = -1,
                       'tabelas: admin1 não altera data_limite_acesso');
select pg_temp.como('master', 'L1');
select pg_temp.esperar(pg_temp.afeta('update public.empresa_config set data_limite_acesso = current_date + 30') = 1,
                       'tabelas: master altera data_limite_acesso');
select pg_temp.como('postgres');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select pg_temp.esperar(pg_temp.afeta($q$update public.empresa_config set data_limite_acesso = current_date + 30 where deposito_id = '00000000-0000-0000-0000-0000000000a1'$q$) = 1,
                       'tabelas: service_role altera data_limite_acesso');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.pessoa('gerente1'), 'role', 'authenticated')::text, true);
select pg_temp.esperar(pg_temp.afeta($q$insert into public.empresa_config (deposito_id, data_limite_acesso) values ('00000000-0000-0000-0000-0000000000a2', current_date + 30) on conflict (deposito_id) do nothing$q$) = -1,
                       'tabelas: gatilho nega insert com data_limite_acesso para quem não é Master');
select pg_temp.como('postgres');

-- ---- Nenhuma política velha sobra nas tabelas da seção 4 ----
select pg_temp.esperar(not exists (
  select 1 from pg_policies where schemaname = 'public'
     and (policyname = 'Dep tenant all'
          or coalesce(qual, '') || coalesce(with_check, '') ~ '(pertence_deposito|deposito_atual_usuario|has_role|is_admin_or_manager)\(')
     and tablename in ('vendas','venda_itens','caixa_sessoes','caixa_movimentos','estoque_movimentos','cortesias','cortesia_itens',
                       'produtos','categorias','subcategorias','tags','produto_tags','fornecedores','clientes','cliente_enderecos',
                       'cliente_lancamentos','entregas','pedidos_app','nfce_notas','notificacoes','funcionarios','cargos',
                       'empresa_config','pagamentos','pagamentos_recorrentes','auditoria','caixa_auditoria','usuario_depositos',
                       'push_subscriptions','depositos')),
  'tabelas: nenhuma política antiga (Dep tenant all, pertence_deposito, has_role...) sobra');
select pg_temp.esperar(not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'empresa_config' and 'anon' = any(roles)),
                       'tabelas: empresa_config sem política anon');
select pg_temp.como('postgres');

-- ===================== SEÇÃO: funções =====================
-- Task 5 (0052): quem executa cada função, conferências de nível dentro delas,
-- handle_new_user sem metadados de acesso e aviso de catálogo sem mudança só de estoque.

-- SQLSTATE de um comando: '00000' se rodou, senão o código do erro (qualquer erro).
-- Como em afeta(), o efeito NUNCA persiste (bloco desfeito pela exceção sentinela T0001).
create function pg_temp.tenta(comando text) returns text
language plpgsql as $$
declare st text;
begin
  begin
    execute comando;
    raise exception using errcode = 'T0001', message = 'ok';
  exception
    when sqlstate 'T0001' then return '00000';
    when others then
      get stacked diagnostics st = returned_sqlstate;
      return st;
  end;
end $$;

-- Ids gerados pelo seed (entregas e pedido do app) em variáveis do psql.
select (select id from public.entregas where venda_id = '00000000-0000-0000-0000-000000000a11') as ent_l1,
       (select id from public.entregas where venda_id = '00000000-0000-0000-0000-000000000a21') as ent_l2,
       (select id from public.pedidos_app where deposito_id = '00000000-0000-0000-0000-0000000000a1' limit 1) as ped_l1
\gset

-- ---- Quem executa o quê ----
-- Funções do app em public (fora as de extensões).
create temp view _funcs as
  select p.oid, p.proname::text as nome, p.oid::regprocedure::text as assinatura, p.proacl
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
     and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e');
create temp table _anon_ok (nome text);
insert into _anon_ok values ('cardapio_publico'), ('rastreio_publico'), ('rastreio_previa'), ('entregas_disponiveis'),
  ('empresa_config_publica'), ('rastreio_topico_ativo');
create temp table _auth_ok (nome text);
insert into _auth_ok values
  -- nível e helpers das políticas / defaults
  ('nivel_usuario'), ('nivel_na_loja_ativa'), ('meu_nivel'), ('sou_master'), ('sou_equipe'), ('sou_gerente'),
  ('sou_entregador'),  -- R33: app do entregador em qualquer loja (0054)
  ('has_role'), ('is_admin_or_manager'), ('is_super_admin'), ('is_caixa'), ('deposito_ativo'),
  ('deposito_atual_usuario'), ('entregador_da_entrega'), ('rastreio_topico_ativo'), ('exigir_deposito_ativo'),
  ('ligado_a_minha_loja'),
  -- chamadas do navegador (.rpc com o cliente do usuário)
  ('abrir_caixa'), ('atualizar_meu_cadastro'), ('caixa_responsaveis'), ('cancelar_venda'),
  ('cliente_telefone_cadastrado'), ('definir_entregas_habilitadas'), ('empresa_config_email'),
  ('entregador_alterar_status'), ('entregador_atualizar_gps'), ('entregador_minhas_entregas'),
  ('entregador_responder_entrega'), ('fechar_caixa'), ('finalizar_venda'), ('gerar_codigo_produto'),
  ('produtos_importar'), ('registrar_pagamento_fiado'), ('traccar_configurar'), ('venda_reabrir_direto'),
  ('vincular_pedido_app'), ('cliente_historico'), ('cardapio_salvar'), ('equipe_resumo'),
  -- Bloco 2: venda aberta (0058)
  ('venda_criar'), ('venda_item_adicionar'), ('venda_item_quantidade'), ('venda_item_remover'),
  ('venda_atualizar'), ('venda_descartar_rascunho'),
  -- Bloco 2: pagamento dividido (0059; finalizar_venda já está acima)
  ('venda_conferir_finalizacao'),
  -- Bloco 2: caixa (0060; abrir_caixa e fechar_caixa já estão acima)
  ('caixa_resumo'), ('caixa_movimentar'), ('relatorio_vendas_periodo'),
  -- Bloco 2: caixa na tela (0061)
  ('caixa_na_rua_anteriores'),
  -- Bloco 2: estoque e cortesias (0063)
  ('estoque_ajustar'), ('cortesia_salvar'), ('cortesia_excluir'),
  -- Bloco 3: observação do item da venda (0068; venda_item_adicionar já está acima)
  ('venda_item_observacao'),
  -- Bloco 3: comanda da cozinha (0071)
  ('venda_itens_cozinha_marcar'),
  -- Ordem das categorias (0073)
  ('categoria_mover'),
  -- públicas
  ('cardapio_publico'), ('rastreio_publico'), ('rastreio_previa'), ('entregas_disponiveis'), ('empresa_config_publica');

select pg_temp.esperar(x is null, 'funções: anon só executa as públicas (sobram: ' || coalesce(x, '') || ')')
  from (select string_agg(assinatura, ', ' order by assinatura) x from _funcs
         where has_function_privilege('anon', oid, 'EXECUTE') and nome not in (select nome from _anon_ok)) s;
select pg_temp.esperar(x is null, 'funções: anon executa todas as públicas (faltam: ' || coalesce(x, '') || ')')
  from (select string_agg(assinatura, ', ' order by assinatura) x from _funcs
         where not has_function_privilege('anon', oid, 'EXECUTE') and nome in (select nome from _anon_ok)) s;
select pg_temp.esperar(x is null, 'funções: PUBLIC não executa nenhuma função (sobram: ' || coalesce(x, '') || ')')
  from (select string_agg(assinatura, ', ' order by assinatura) x from _funcs
         where proacl is null or exists (select 1 from aclexplode(proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')) s;
select pg_temp.esperar(x is null, 'funções: authenticated só executa a lista (sobram: ' || coalesce(x, '') || ')')
  from (select string_agg(assinatura, ', ' order by assinatura) x from _funcs
         where has_function_privilege('authenticated', oid, 'EXECUTE') and nome not in (select nome from _auth_ok)) s;
select pg_temp.esperar(x is null, 'funções: authenticated executa toda a lista (faltam: ' || coalesce(x, '') || ')')
  from (select string_agg(assinatura, ', ' order by assinatura) x from _funcs
         where not has_function_privilege('authenticated', oid, 'EXECUTE') and nome in (select nome from _auth_ok)) s;
select pg_temp.esperar(x is null, 'funções: service_role executa todas (faltam: ' || coalesce(x, '') || ')')
  from (select string_agg(assinatura, ', ' order by assinatura) x from _funcs
         where not has_function_privilege('service_role', oid, 'EXECUTE')) s;
select pg_temp.esperar(not has_function_privilege('authenticated', 'public.' || f, 'EXECUTE'),
                       'funções: ' || f || ' fica só com service_role')
  from unnest(array['caixa_corrigir_autorizado(text,uuid,uuid,jsonb,text)', 'caixa_registro_versao(text,uuid,uuid)',
                    'traccar_receber(text,double precision,double precision,double precision,timestamp with time zone,text)',
                    'entrega_aviso_consumir(uuid,uuid,text)', 'entrega_avisos_tick()',
                    'registrar_auditoria(uuid,uuid,text,text,text,uuid,numeric,jsonb)',
                    -- Bloco 2: autorização do gerente (internas, 0057)
                    'sou_responsavel(uuid,uuid)', 'autorizacao_consumir(text,uuid,uuid,text,uuid,text,text[])',
                    -- Bloco 2: venda aberta (internas, 0058)
                    'venda_aberta_travar(uuid)', 'venda_gravar_taxa_calculada(uuid,numeric,boolean)',
                    'tg_entrega_endereco_mudou()']) f;

-- Toda função usada numa política (qualquer schema, inclusive storage e realtime) continua
-- executável pelos papéis da política; idem as usadas em defaults de coluna.
select pg_temp.esperar(x is null, 'funções: políticas só usam funções que os seus papéis executam (quebradas: ' || coalesce(x, '') || ')')
  from (select string_agg(distinct u.schemaname || '.' || u.tablename || ' -> ' || f.nome, ', ') x
          from (select pol.schemaname, pol.tablename, pol.roles, m[1] as nome
                  from pg_policies pol,
                       regexp_matches(coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, ''), '([a-z_]+)\(', 'g') m) u
          join _funcs f on f.nome = u.nome
         where ((u.roles && array['authenticated', 'public']::name[]) and not has_function_privilege('authenticated', f.oid, 'EXECUTE'))
            or ((u.roles && array['anon', 'public']::name[]) and not has_function_privilege('anon', f.oid, 'EXECUTE'))) s;
select pg_temp.esperar((select count(distinct f.nome) from pg_policies pol,
                          regexp_matches(coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, ''), '([a-z_]+)\(', 'g') m
                          join _funcs f on f.nome = m[1]) >= 8,
                       'funções: a conferência das políticas enxerga as funções de public (sanidade)');
select pg_temp.esperar(x is null, 'funções: defaults de coluna só usam funções que authenticated executa (quebradas: ' || coalesce(x, '') || ')')
  from (select string_agg(distinct c.relname || '.' || a.attname, ', ') x
          from pg_attrdef d join pg_class c on c.oid = d.adrelid
          join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum,
               regexp_matches(pg_get_expr(d.adbin, d.adrelid), '([a-z_]+)\(', 'g') m
          join _funcs f on f.nome = m[1]
         where c.relnamespace = 'public'::regnamespace
           and not has_function_privilege('authenticated', f.oid, 'EXECUTE')) s;

-- ---- Sem login: nada sensível, cardápio e rastreio sim ----
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.tenta($q$select public.finalizar_venda('00000000-0000-0000-0000-000000000a11', '[]')$q$) = '42501',
                       'funções: anon não chama finalizar_venda (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.registrar_pagamento_fiado('00000000-0000-0000-0000-0000000000e1', 5, 'dinheiro', gen_random_uuid())$q$) = '42501',
                       'funções: anon não chama registrar_pagamento_fiado (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.registrar_auditoria('00000000-0000-0000-0000-0000000000a1', null, 'x', 'x', 'x')$q$) = '42501',
                       'funções: anon não chama registrar_auditoria (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.nivel_usuario('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1')$q$) = '42501',
                       'funções: anon não consulta o nível de outra pessoa (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.cardapio_publico('loja-um')$q$) = '00000', 'funções: anon chama cardapio_publico');
select pg_temp.esperar(public.cardapio_publico('loja-um') is not null, 'funções: cardapio_publico da loja-um devolve o cardápio para anon');
select pg_temp.esperar(public.entregas_disponiveis('00000000-0000-0000-0000-0000000000a1') is not null, 'funções: anon chama entregas_disponiveis');
select pg_temp.esperar(public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1') is not null, 'funções: anon chama empresa_config_publica');
select pg_temp.esperar(pg_temp.tenta($q$select public.rastreio_publico('x')$q$) = '00000', 'funções: anon chama rastreio_publico');
select pg_temp.como('postgres');

-- exigir_deposito_ativo sem usuário logado recusa (antes passava em silêncio).
select set_config('request.jwt.claims', '', true);
select pg_temp.esperar(pg_temp.tenta($q$select public.exigir_deposito_ativo('00000000-0000-0000-0000-0000000000a1')$q$) = '42501',
                       'funções: exigir_deposito_ativo sem login recusa (42501)');

-- ---- Cliente não chama as funções da equipe ----
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.tenta($q$select public.registrar_pagamento_fiado('00000000-0000-0000-0000-0000000000e1', 5, 'dinheiro', gen_random_uuid())$q$) = '42501',
                       'funções: clienteA não registra pagamento de fiado (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.finalizar_venda('00000000-0000-0000-0000-000000000a11', '[]')$q$) = '42501',
                       'funções: clienteA não finaliza venda (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.fechar_caixa('00000000-0000-0000-0000-0000000000f1', 0)$q$) = '42501',
                       'funções: clienteA não fecha caixa (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.abrir_caixa(0)$q$) = '42501',
                       'funções: clienteA não abre caixa (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.cancelar_venda('00000000-0000-0000-0000-000000000a11')$q$) = '42501',
                       'funções: clienteA não cancela venda (42501)');
select pg_temp.esperar(pg_temp.tenta(format('select public.vincular_pedido_app(%L, %L, %L)', :'ped_l1', '00000000-0000-0000-0000-000000000a11', '{}')) = '42501',
                       'funções: clienteA não atende pedido do app (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.venda_reabrir_direto('00000000-0000-0000-0000-000000000a11')$q$) = '42501',
                       'funções: clienteA não reabre a própria venda (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.definir_entregas_habilitadas('00000000-0000-0000-0000-0000000000a1', false)$q$) = '42501',
                       'funções: clienteA não liga/desliga entregas (42501)');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.auditoria (deposito_id, user_id, acao, entidade, descricao)
  values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2', 'x', 'x', 'forjado')$q$) = -1,
                       'funções: clienteA não insere em auditoria');
select pg_temp.esperar(pg_temp.tenta($q$select public.registrar_auditoria('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2', 'x', 'x', 'forjado')$q$) = '42501',
                       'funções: clienteA não chama registrar_auditoria direto (só o servidor)');
select pg_temp.esperar(pg_temp.tenta($q$insert into public.profiles (id, nome, email) values ('00000000-0000-0000-0000-0000000000c1', 'x', 'x@x')$q$) = '42501',
                       'funções: clienteA não insere perfil (42501)');
select pg_temp.esperar(pg_temp.tenta($q$select public.atualizar_meu_cadastro('{"nome":"Cliente A","telefone":"11981000001"}'::jsonb)$q$) = '00000',
                       'funções: clienteA (cliente) usa atualizar_meu_cadastro');
select pg_temp.como('postgres');
select pg_temp.esperar(not has_table_privilege('authenticated', 'public.auditoria', 'INSERT'), 'funções: authenticated sem INSERT em auditoria');
select pg_temp.esperar(not has_table_privilege('authenticated', 'public.profiles', 'INSERT'), 'funções: authenticated sem INSERT em profiles');
select pg_temp.esperar(not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and cmd in ('INSERT', 'ALL')),
                       'funções: profiles sem política de INSERT');

-- registrar_auditoria: chamada com sessão de usuário (ex.: de dentro de outra função) usa
-- sempre o próprio usuário; o servidor (service_role) mantém o autor informado.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.pessoa('clienteA'), 'role', 'authenticated')::text, true);
select public.registrar_auditoria('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2',
                                  'teste', 'task5', 'forjado por cliente') as aud_cli \gset
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.registrar_auditoria('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2',
                                  'teste', 'task5', 'pelo servidor') as aud_srv \gset
select set_config('request.jwt.claims', '', true);
select pg_temp.esperar((select user_id from public.auditoria where id = :'aud_cli') = pg_temp.pessoa('clienteA'),
                       'funções: registrar_auditoria com sessão de clienteA grava user_id = clienteA (ignora o informado)');
select pg_temp.esperar((select user_id from public.auditoria where id = :'aud_srv') = pg_temp.pessoa('gerente1'),
                       'funções: registrar_auditoria pelo servidor mantém o user_id informado');
delete from public.auditoria where entidade = 'task5';

-- atualizar_meu_cadastro exige nível cliente: vínculo sem cadastro (nível nulo) não passa.
-- Loja L3 de teste: caixa1 só vinculado; entregador1 é só cliente nela.
insert into public.depositos (id, nome, slug, ativo) values ('00000000-0000-0000-0000-0000000000a3', 'Loja Tres', 'loja-tres', true);
insert into public.usuario_depositos (user_id, deposito_id) values
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000a3'),
  ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000a3');
insert into public.clientes (id, nome, cpf, telefone, deposito_id, portal_usuario_id) values
  ('00000000-0000-0000-0000-0000000000e8', 'Entregador Um', '44444444444', '11981000008',
   '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b4');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a3') is null,
                       'funções: (fixture) caixa1 sem nível na L3');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('entregador1'), '00000000-0000-0000-0000-0000000000a3') = 'cliente',
                       'funções: (fixture) entregador1 é só cliente na L3');
select pg_temp.como('caixa1', 'L3');
select pg_temp.esperar(pg_temp.tenta($q$select public.atualizar_meu_cadastro('{"nome":"Caixa Um","telefone":"11900000000"}'::jsonb)$q$) = '42501',
                       'funções: atualizar_meu_cadastro recusa quem não tem nível cliente (42501)');
select pg_temp.como('postgres');

-- ---- Equipe usa as funções do caixa (controle positivo) ----
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.tenta($q$select public.registrar_pagamento_fiado('00000000-0000-0000-0000-0000000000e1', 5, 'dinheiro', gen_random_uuid())$q$) = '00000',
                       'funções: caixa1 registra pagamento de fiado');
select pg_temp.esperar(pg_temp.tenta($q$select public.fechar_caixa('00000000-0000-0000-0000-0000000000f1', 0)$q$) = '00000',
                       'funções: caixa1 fecha o caixa');
select pg_temp.esperar(pg_temp.tenta($q$do $d$ begin
    perform public.fechar_caixa('00000000-0000-0000-0000-0000000000f1', 0);
    perform public.abrir_caixa(0);
  end $d$$q$) = '00000', 'funções: caixa1 abre o caixa');
select pg_temp.esperar(pg_temp.tenta($q$do $d$ declare v uuid; begin
    v := public.venda_criar('balcao');
    perform public.venda_item_adicionar(v, '00000000-0000-0000-0000-0000000000d1');
    perform public.finalizar_venda(v, '[{"forma":"dinheiro","valor":10}]');
  end $d$$q$) = '00000', 'funções: caixa1 finaliza venda');
select pg_temp.esperar(pg_temp.tenta(format($q$do $d$ declare v uuid; begin
    update public.pedidos_app set itens = '[{"produto_id":"00000000-0000-0000-0000-0000000000d1","quantidade":1,"preco":10}]' where id = %L;
    v := public.venda_criar('entrega');
    perform public.vincular_pedido_app(%L, v, '{}'::jsonb);
  end $d$$q$, :'ped_l1', :'ped_l1')) = '00000', 'funções: caixa1 atende pedido do app (SECURITY DEFINER)');
select pg_temp.esperar(pg_temp.tenta($q$select public.definir_entregas_habilitadas('00000000-0000-0000-0000-0000000000a1', false)$q$) = '00000',
                       'funções: caixa1 liga/desliga entregas');
select pg_temp.esperar(pg_temp.tenta($q$select public.venda_reabrir_direto('00000000-0000-0000-0000-000000000a12')$q$) = '00000',
                       'funções: caixa1 reabre venda pelo Voltar');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.tenta($q$select public.cancelar_venda('00000000-0000-0000-0000-000000000a12', 'teste de acesso')$q$) = '00000',
                       'funções: gerente1 cancela venda');
select pg_temp.como('postgres');

-- ---- Entregador: entregas em todas as lojas dele, mesmo com a loja ativa onde é cliente ----
select pg_temp.como('entregador1', 'L2');
select pg_temp.esperar(exists (select 1 from jsonb_array_elements(public.entregador_minhas_entregas(false)) x where x->>'id' = :'ent_l1'),
                       'funções: entregador1 (ativa L2) lista a entrega da L1');
select pg_temp.esperar(pg_temp.tenta(format('select public.entregador_responder_entrega(%L, true)', :'ent_l1')) = '00000',
                       'funções: entregador1 (ativa L2) responde a entrega da L1');
select pg_temp.como('entregador1', 'L3');
select pg_temp.esperar((select count(*) from jsonb_array_elements(public.entregador_minhas_entregas(false)) x
                         where x->>'id' in (:'ent_l1', :'ent_l2')) = 2,
                       'funções: entregador1 (ativa L3, onde é cliente) lista as entregas da L1 e da L2');
select pg_temp.esperar(pg_temp.tenta(format('select public.entregador_responder_entrega(%L, true)', :'ent_l1')) = '00000',
                       'funções: entregador1 (ativa L3) responde a entrega da L1');
select pg_temp.esperar(pg_temp.tenta(format('select public.entregador_responder_entrega(%L, true)', :'ent_l2')) = '00000',
                       'funções: entregador1 (ativa L3) responde a entrega da L2');
select pg_temp.esperar(public.entregador_da_entrega(:'ent_l1'), 'funções: entregador_da_entrega vale com a loja ativa onde é cliente');
select pg_temp.esperar(pg_temp.tenta(format($q$do $d$ begin
    perform public.entregador_alterar_status(%L, 'em_rota');
    perform public.entregador_atualizar_gps(%L, -22.9, -43.2, 10);
    perform public.entregador_alterar_status(%L, 'entregue');
  end $d$$q$, :'ent_l1', :'ent_l1', :'ent_l1')) = '00000',
                       'funções: entregador1 (ativa L3) inicia, manda GPS e conclui a entrega da L1');
select pg_temp.esperar(pg_temp.tenta($q$select public.traccar_configurar('guia')$q$) = '00000',
                       'funções: entregador1 (ativa L3) configura o rastreador');
-- traccar_receber (só servidor) aceita o aparelho do entregador mesmo com a loja ativa onde é cliente.
create function pg_temp.segredo_traccar() returns text language plpgsql as $$
begin
  return public.traccar_configurar('gerar')->>'identificador';
exception when others then
  return null;
end $$;
select coalesce(pg_temp.segredo_traccar(), '') as trc_segredo \gset
select pg_temp.como('postgres');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select pg_temp.esperar(coalesce(public.traccar_receber(encode(extensions.digest(:'trc_segredo', 'sha256'), 'hex'),
                                                       _notification => repeat('x', 20)), false),
                       'funções: traccar_receber aceita o entregador com a loja ativa onde é cliente');
select set_config('request.jwt.claims', '', true);
delete from public.entregador_traccar where user_id = pg_temp.pessoa('entregador1');
delete from public.auditoria where entidade = 'entregador_traccar';
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.tenta(format('select public.entregador_responder_entrega(%L, true)', :'ent_l1')) = '42501',
                       'funções: caixa1 não responde entrega como entregador (42501)');
select pg_temp.esperar(pg_temp.tenta(format('select public.entregador_alterar_status(%L, %L)', :'ent_l1', 'em_rota')) = '42501',
                       'funções: caixa1 não altera status como entregador (42501)');
select pg_temp.como('clienteAmbas', 'L1');
select pg_temp.esperar(pg_temp.tenta($q$select public.traccar_configurar('guia')$q$) = '42501',
                       'funções: cliente não configura rastreador (42501)');
-- Restaura: desfaz os vínculos e o cadastro da L3 e volta as lojas ativas.
select pg_temp.como('postgres');
delete from public.clientes where id = '00000000-0000-0000-0000-0000000000e8';
delete from public.usuario_depositos where deposito_id = '00000000-0000-0000-0000-0000000000a3';
update public.profiles set deposito_ativo_id = '00000000-0000-0000-0000-0000000000a1'
 where id in (pg_temp.pessoa('caixa1'), pg_temp.pessoa('entregador1'), pg_temp.pessoa('clienteAmbas'));

-- ---- handle_new_user ignora role e deposito_id dos metadados ----
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, reauthentication_token, phone_change, phone_change_token)
values ('00000000-0000-0000-0000-0000000000d9', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'novo@teste.local', crypt('teste123', gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        '{"nome":"Novo","role":"admin","deposito_id":"00000000-0000-0000-0000-0000000000a1"}'::jsonb,
        now(), now(), '', '', '', '', '', '', '', '');
select pg_temp.esperar(exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000d9' and nome = 'Novo'),
                       'funções: handle_new_user ainda cria o perfil');
select pg_temp.esperar(public.nivel_usuario('00000000-0000-0000-0000-0000000000d9', '00000000-0000-0000-0000-0000000000a1') is null,
                       'funções: metadados role/deposito_id não dão nível na L1');
select pg_temp.esperar(not exists (select 1 from public.user_roles where user_id = '00000000-0000-0000-0000-0000000000d9'),
                       'funções: handle_new_user não grava user_roles');
select pg_temp.esperar(not exists (select 1 from public.usuario_depositos where user_id = '00000000-0000-0000-0000-0000000000d9'),
                       'funções: handle_new_user não grava usuario_depositos');
select pg_temp.esperar(public.deposito_ativo('00000000-0000-0000-0000-0000000000d9') is null,
                       'funções: usuário novo não tem loja ativa só pelos metadados');
delete from auth.users where id = '00000000-0000-0000-0000-0000000000d9';

-- ---- Aviso de catálogo: mudança só de estoque não avisa, salvo quando cruza o zero ----
-- (Zera a marca "já avisei nesta transação" da L1 antes de cada sonda.) Desde a 0063 o estoque só
-- muda por função: o dono usa estoque_mover e caixa1 usa estoque_ajustar.
select public.estoque_mover('00000000-0000-0000-0000-0000000000d1',
  10 - (select estoque_atual from public.produtos where id = '00000000-0000-0000-0000-0000000000d1'), 'ajuste_outro', 'teste', null);
select set_config('catalogo_aviso.d' || replace('00000000-0000-0000-0000-0000000000a1', '-', ''), '', true);
select count(*) as cat_n0 from realtime.messages
 where inserted_at >= timezone('utc', now()) and topic = 'catalogo:00000000-0000-0000-0000-0000000000a1' \gset
select pg_temp.como('caixa1', 'L1');
select public.estoque_ajustar('00000000-0000-0000-0000-0000000000d1', 9, 'contagem');
select pg_temp.como('postgres');
select pg_temp.esperar((select count(*) from realtime.messages where inserted_at >= timezone('utc', now())
                          and topic = 'catalogo:00000000-0000-0000-0000-0000000000a1') = :cat_n0,
                       'funções: estoque 10 -> 9 não avisa o catálogo');
select public.estoque_mover('00000000-0000-0000-0000-0000000000d1', -8, 'ajuste_outro', 'teste', null);
select set_config('catalogo_aviso.d' || replace('00000000-0000-0000-0000-0000000000a1', '-', ''), '', true);
select count(*) as cat_n1 from realtime.messages
 where inserted_at >= timezone('utc', now()) and topic = 'catalogo:00000000-0000-0000-0000-0000000000a1' \gset
select pg_temp.como('caixa1', 'L1');
select public.estoque_ajustar('00000000-0000-0000-0000-0000000000d1', 0, 'contagem');
select pg_temp.como('postgres');
select pg_temp.esperar((select count(*) from realtime.messages where inserted_at >= timezone('utc', now())
                          and topic = 'catalogo:00000000-0000-0000-0000-0000000000a1') = :cat_n1 + 1,
                       'funções: estoque 1 -> 0 avisa o catálogo uma vez');
select set_config('catalogo_aviso.d' || replace('00000000-0000-0000-0000-0000000000a1', '-', ''), '', true);
update public.produtos set preco_venda = preco_venda + 1 where id = '00000000-0000-0000-0000-0000000000d1';
select pg_temp.esperar((select count(*) from realtime.messages where inserted_at >= timezone('utc', now())
                          and topic = 'catalogo:00000000-0000-0000-0000-0000000000a1') = :cat_n1 + 2,
                       'funções: mudança de preço continua avisando');
update public.produtos set preco_venda = preco_venda - 1 where id = '00000000-0000-0000-0000-0000000000d1';
select public.estoque_mover('00000000-0000-0000-0000-0000000000d1', 100, 'ajuste_outro', 'teste', null);

-- ---- pg_cron: o job dos avisos roda como o dono (postgres), que segue executando a função ----
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values (pg_temp.pessoa('entregador1'), 'https://push.teste/entregador1', 'p', 'a');
select pg_temp.como('caixa1', 'L1');
update public.entregas set entregador_id = entregador_id where venda_id = '00000000-0000-0000-0000-000000000a11';
select pg_temp.como('postgres');
select pg_temp.esperar(exists (select 1 from cron.job where jobname = 'entrega-avisos-aceite' and username = 'postgres'
                                  and command like '%entrega_avisos_tick()%'),
                       'funções: (fixture) gravar entrega pendente agenda o job dos avisos como postgres');
select pg_temp.esperar(coalesce((select bool_and(has_function_privilege(j.username, 'public.entrega_avisos_tick()', 'EXECUTE'))
                                   from cron.job j where j.command like '%entrega_avisos_tick%'), false),
                       'funções: o dono do job dos avisos executa entrega_avisos_tick');
select cron.unschedule(jobid) from cron.job where jobname = 'entrega-avisos-aceite';
delete from public.entrega_avisos_pendentes;
delete from public.push_subscriptions where user_id = pg_temp.pessoa('entregador1');
select pg_temp.como('postgres');

-- ===================== SEÇÃO: servidor =====================
-- Task 6: o servidor grava o CPF do perfil explicitamente; handle_new_user ignora o cpf dos
-- metadados. Master sem cadastro de funcionário opera o caixa de qualquer loja (Review Focus 3).

-- ---- handle_new_user ignora o cpf dos metadados ----
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, reauthentication_token, phone_change, phone_change_token)
values ('00000000-0000-0000-0000-0000000000d8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'comcpf@teste.local', crypt('teste123', gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        '{"nome":"Com CPF","cpf":"13131313131","role":"cliente"}'::jsonb,
        now(), now(), '', '', '', '', '', '', '', '');
select pg_temp.esperar(exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000d8' and nome = 'Com CPF'),
                       'servidor: handle_new_user cria o perfil de quem veio com cpf nos metadados');
select pg_temp.esperar((select cpf from public.profiles where id = '00000000-0000-0000-0000-0000000000d8') is null,
                       'servidor: handle_new_user ignora o cpf dos metadados (profiles.cpf nulo)');
delete from auth.users where id = '00000000-0000-0000-0000-0000000000d8';

-- ---- Master sem funcionário na L2 abre caixa e finaliza venda ----
select pg_temp.esperar(not exists (select 1 from public.funcionarios where user_id = pg_temp.pessoa('master')),
                       'servidor: (fixture) Master não tem cadastro de funcionário');
select pg_temp.esperar(exists (select 1 from public.caixa_sessoes where id = '00000000-0000-0000-0000-0000000000f2' and status = 'aberta'),
                       'servidor: (fixture) L2 já tem o caixa f2 aberto');
select pg_temp.como('master', 'L2');
select pg_temp.esperar(public.meu_nivel() = 'admin', 'servidor: Master é admin na L2');
-- O caixa da L2 já está aberto no seed: fecha e reabre no mesmo bloco (desfeito pela sentinela).
select pg_temp.esperar(pg_temp.tenta($q$do $d$ begin
    perform public.fechar_caixa('00000000-0000-0000-0000-0000000000f2', 0);
    perform public.abrir_caixa(0);
  end $d$$q$) = '00000', 'servidor: Master (sem funcionário) abre o caixa da L2');
select pg_temp.esperar(pg_temp.tenta($q$do $d$ declare v uuid; begin
    v := public.venda_criar('balcao');
    perform public.venda_item_adicionar(v, '00000000-0000-0000-0000-0000000000d2');
    perform public.finalizar_venda(v, '[{"forma":"dinheiro","valor":10}]');
  end $d$$q$) = '00000', 'servidor: Master (sem funcionário) finaliza venda na L2');
select pg_temp.como('postgres');

-- ---- R12/R17: perfis — cada um lê o próprio; gerente os com identidade na loja ativa
--      (funcionário ativo ou cadastro de cliente; usuario_depositos sozinho não conta); Master todos ----
select count(*) as perfis_l1 from (
  select user_id from public.funcionarios where deposito_id = '00000000-0000-0000-0000-0000000000a1' and ativo and user_id is not null
  union
  select portal_usuario_id from public.clientes where deposito_id = '00000000-0000-0000-0000-0000000000a1' and portal_usuario_id is not null
) x \gset
select count(*) as perfis_total from public.profiles \gset
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.conta('profiles') = 1 and pg_temp.conta('profiles', format('id = %L', pg_temp.pessoa('clienteA'))) = 1,
                       'servidor: clienteA lê só o próprio perfil');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.conta('profiles') = 1 and pg_temp.conta('profiles', format('id = %L', pg_temp.pessoa('caixa1'))) = 1,
                       'servidor: caixa1 lê só o próprio perfil');
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar(pg_temp.conta('profiles') = 1, 'servidor: entregador1 lê só o próprio perfil');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.conta('profiles') = :perfis_l1 and :perfis_l1 > 1,
                       'servidor: gerente1 lê os perfis ligados à L1');
select pg_temp.esperar(pg_temp.conta('profiles', format('id = %L', pg_temp.pessoa('caixa2'))) = 0,
                       'servidor: gerente1 não lê perfil só da L2');
select pg_temp.esperar(pg_temp.conta('profiles', format('id = %L', pg_temp.pessoa('master'))) = 0,
                       'servidor: gerente1 não lê o Master, que só tem a L1 na lista de lojas (R17)');
select pg_temp.como('postgres');
-- caixa2 (só da L2) ganha a L1 na lista de lojas: continua invisível para o gerente1.
insert into public.usuario_depositos (user_id, deposito_id)
values (pg_temp.pessoa('caixa2'), '00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.conta('profiles', format('id = %L', pg_temp.pessoa('caixa2'))) = 0,
                       'servidor: gerente1 não lê perfil com a L1 só na lista de lojas (R17)');
select pg_temp.como('postgres');
-- Com cadastro de cliente na L1 (identidade), passa a ser da loja.
insert into public.clientes (id, nome, cpf, telefone, deposito_id, portal_usuario_id)
values ('00000000-0000-0000-0000-0000000000e9', 'Caixa Dois Cliente', '13131313131', '11981000009',
        '00000000-0000-0000-0000-0000000000a1', pg_temp.pessoa('caixa2'));
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.conta('profiles', format('id = %L', pg_temp.pessoa('caixa2'))) = 1,
                       'servidor: gerente1 lê perfil com cadastro de cliente na L1 (R17)');
select pg_temp.como('postgres');
delete from public.clientes where id = '00000000-0000-0000-0000-0000000000e9';
delete from public.usuario_depositos
 where user_id = pg_temp.pessoa('caixa2') and deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.conta('profiles', format('id = %L', pg_temp.pessoa('exfunc'))) = 1,
                       'servidor: gerente1 lê ex-funcionário que segue cliente da L1');
select pg_temp.como('master', 'L1');
select pg_temp.esperar(pg_temp.conta('profiles') = :perfis_total, 'servidor: Master lê todos os perfis');
select pg_temp.como('postgres');

-- ---- R13: nível admin só por admin ou Master ----
select (select id from public.cargos where deposito_id = '00000000-0000-0000-0000-0000000000a1' and nome = 'Diretor') as cargo_dir_l1,
       (select id from public.cargos where deposito_id = '00000000-0000-0000-0000-0000000000a1' and nome = 'Caixa') as cargo_caixa_l1
\gset
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$update public.cargos set nivel = 'admin' where deposito_id = '00000000-0000-0000-0000-0000000000a1' and nome = 'Gerente'$q$) = -1,
                       'servidor: gerente1 não põe nível admin num cargo (42501)');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.cargos (nome, nivel, deposito_id) values ('Sócio', 'admin', '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'servidor: gerente1 não cria cargo de nível admin (42501)');
select pg_temp.esperar(pg_temp.afeta($q$update public.cargos set nivel = 'gerente' where deposito_id = '00000000-0000-0000-0000-0000000000a1' and nome = 'Diretor'$q$) = -1,
                       'servidor: gerente1 não rebaixa o cargo Diretor (42501)');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set cargo_id = %L where user_id = %L and deposito_id = %L',
                         :'cargo_dir_l1', pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = -1,
                       'servidor: gerente1 não dá o cargo Diretor ao caixa1 (42501)');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set cargo_id = %L where user_id = %L and deposito_id = %L',
                         :'cargo_caixa_l1', pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1')) = -1,
                       'servidor: gerente1 não tira o cargo Diretor do admin1 (42501)');
select pg_temp.esperar(pg_temp.tenta(format('update public.funcionarios set cargo_id = %L where user_id = %L and deposito_id = %L',
                         :'cargo_dir_l1', pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = '42501',
                       'servidor: a recusa do cargo Diretor é 42501');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set cargo_id = %L where user_id = %L and deposito_id = %L',
                         :'cargo_caixa_l1', pg_temp.pessoa('entregador1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'servidor: gerente1 dá o cargo Caixa');
select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$update public.cargos set nivel = 'admin' where deposito_id = '00000000-0000-0000-0000-0000000000a1' and nome = 'Gerente'$q$) = 1,
                       'servidor: admin1 põe nível admin num cargo');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set cargo_id = %L where user_id = %L and deposito_id = %L',
                         :'cargo_dir_l1', pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'servidor: admin1 dá o cargo Diretor ao caixa1');
select pg_temp.como('master', 'L1');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set cargo_id = %L where user_id = %L and deposito_id = %L',
                         :'cargo_dir_l1', pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'servidor: Master dá o cargo Diretor ao caixa1');
select pg_temp.como('postgres');

-- ---- I2 (revisão final): o cadastro de um admin (Diretor) só é mexido por admin ou Master ----
-- A política de gerente em funcionarios é FOR ALL: sem o gatilho, gerente desativaria, apagaria
-- ou trocaria a identidade do Diretor. Equipe continua sendo gerida pelo gerente.
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set ativo = false where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1')) = -1,
                       'I2: gerente1 não desativa o cadastro do admin1 (42501)');
select pg_temp.esperar(pg_temp.afeta(format('delete from public.funcionarios where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1')) = -1,
                       'I2: gerente1 não apaga o cadastro do admin1 (42501)');
select pg_temp.esperar(pg_temp.tenta(format('delete from public.funcionarios where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1')) = '42501',
                       'I2: a recusa de apagar o admin1 é 42501');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set %I = %L where user_id = %L and deposito_id = %L',
                         c, v, pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1')) = -1,
                       'I2: gerente1 não troca ' || c || ' do admin1 (42501)')
  from (values ('nome', 'Outro Nome'), ('cpf', '99999999999'), ('telefone', '11999990000'),
               ('whatsapp', '11999990000'), ('email', 'outro@exemplo.com')) x(c, v);
select pg_temp.esperar(pg_temp.afeta($q$delete from public.cargos where deposito_id = '00000000-0000-0000-0000-0000000000a1' and nome = 'Diretor'$q$) = -1,
                       'I2: gerente1 não apaga o cargo Diretor (42501)');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set ativo = false where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'I2: gerente1 continua desativando um cadastro de equipe (caixa1)');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set telefone = %L where user_id = %L and deposito_id = %L',
                         '11999990001', pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'I2: gerente1 continua editando um cadastro de equipe (caixa1)');
select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set ativo = false where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'I2: admin1 desativa um cadastro de admin');
select pg_temp.esperar(pg_temp.afeta(format('delete from public.funcionarios where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'I2: admin1 apaga um cadastro de admin');
select pg_temp.como('master', 'L1');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set ativo = false where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'I2: Master desativa o cadastro do admin1');
select pg_temp.esperar(pg_temp.afeta(format('delete from public.funcionarios where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('admin1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'I2: Master apaga o cadastro do admin1');
select pg_temp.esperar(pg_temp.afeta($q$delete from public.cargos where deposito_id = '00000000-0000-0000-0000-0000000000a1' and nome = 'Diretor'$q$) = 1,
                       'I2: Master apaga o cargo Diretor');
select pg_temp.como('postgres');

-- ---- R20: funcionarios.user_id e clientes.portal_usuario_id só pelo servidor ----
-- A identidade (R18) confia nessas colunas: escrita direta de quem está logado é recusada
-- (42501); o servidor (service_role) e as funções SECURITY DEFINER continuam gravando.
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set user_id = %L where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('gerente1'), pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = -1,
                       'R20: gerente1 não troca funcionarios.user_id');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set user_id = null where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = -1,
                       'R20: gerente1 não desliga funcionarios.user_id');
select pg_temp.esperar(pg_temp.tenta(format('update public.funcionarios set user_id = null where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = '42501',
                       'R20: a recusa de funcionarios.user_id é 42501');
select pg_temp.esperar(pg_temp.afeta(format('update public.clientes set portal_usuario_id = %L where id = %L',
                         pg_temp.pessoa('gerente1'), '00000000-0000-0000-0000-0000000000e2')) = -1,
                       'R20: gerente1 não troca clientes.portal_usuario_id');
select pg_temp.esperar(pg_temp.afeta(format('update public.clientes set portal_usuario_id = null where id = %L',
                         '00000000-0000-0000-0000-0000000000e1')) = -1,
                       'R20: gerente1 não desliga clientes.portal_usuario_id');
select pg_temp.esperar(pg_temp.afeta(format($q$insert into public.funcionarios (nome, cpf, deposito_id, user_id) values ('Novo', '15151515151', '00000000-0000-0000-0000-0000000000a1', %L)$q$,
                         pg_temp.pessoa('clienteB'))) = -1,
                       'R20: gerente1 não insere funcionário já ligado a uma conta');
select pg_temp.esperar(pg_temp.afeta(format($q$insert into public.clientes (nome, telefone, deposito_id, portal_usuario_id) values ('Novo', '11981009999', '00000000-0000-0000-0000-0000000000a1', %L)$q$,
                         pg_temp.pessoa('caixa1'))) = -1,
                       'R20: gerente1 não insere cliente já ligado a uma conta');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.funcionarios (nome, cpf, deposito_id) values ('Novo', '15151515151', '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'R20: gerente1 insere funcionário sem conta (user_id nulo)');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.clientes (nome, telefone, deposito_id) values ('Novo', '11981009999', '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'R20: gerente1 insere cliente sem conta');
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set nome = nome, user_id = user_id where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'R20: gerente1 edita funcionário sem mudar user_id');
select pg_temp.esperar(pg_temp.afeta(format('update public.clientes set nome = nome where id = %L', '00000000-0000-0000-0000-0000000000e1')) = 1,
                       'R20: gerente1 edita cliente sem mudar portal_usuario_id');
select pg_temp.como('master', 'L1');
select pg_temp.esperar(pg_temp.afeta(format('update public.clientes set portal_usuario_id = null where id = %L',
                         '00000000-0000-0000-0000-0000000000e1')) = -1,
                       'R20: nem o Master grava portal_usuario_id direto (só pelo servidor)');
-- service_role (supabaseAdmin) continua gravando.
select pg_temp.como('postgres');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select pg_temp.esperar(pg_temp.afeta(format('update public.funcionarios set user_id = null where user_id = %L and deposito_id = %L',
                         pg_temp.pessoa('caixa1'), '00000000-0000-0000-0000-0000000000a1')) = 1,
                       'R20: service_role grava funcionarios.user_id');
select pg_temp.esperar(pg_temp.afeta(format('update public.clientes set portal_usuario_id = %L where id = %L',
                         pg_temp.pessoa('clienteA'), '00000000-0000-0000-0000-0000000000e7')) = 1,
                       'R20: service_role grava clientes.portal_usuario_id');
select pg_temp.como('postgres');
-- Função SECURITY DEFINER chamada por quem está logado (atualizar_meu_cadastro) continua
-- ligando o cadastro do cliente: roda como o dono, não como authenticated.
insert into public.clientes (id, nome, cpf, telefone, deposito_id)
values ('00000000-0000-0000-0000-0000000000e9', 'Cliente A', '66666666666', '11981000001', '00000000-0000-0000-0000-0000000000a2');
select pg_temp.como('clienteA', 'L1');
select public.atualizar_meu_cadastro('{"nome":"Cliente A R20","telefone":"11981000001"}'::jsonb);
select pg_temp.como('postgres');
select pg_temp.esperar((select portal_usuario_id from public.clientes where id = '00000000-0000-0000-0000-0000000000e9') = pg_temp.pessoa('clienteA'),
                       'R20: atualizar_meu_cadastro (definer) ainda liga portal_usuario_id para o cliente logado');
delete from public.clientes where id = '00000000-0000-0000-0000-0000000000e9';
update public.clientes set nome = 'Cliente A' where portal_usuario_id = pg_temp.pessoa('clienteA');

-- ---- R23: busca de cadastros por identificador compara só os dígitos ----
select pg_temp.como('postgres');
insert into public.funcionarios (id, nome, cpf, telefone, deposito_id)
values ('00000000-0000-0000-0000-0000000000d9', 'Formatado', '151.515.151-51', '(11) 98100-9999', '00000000-0000-0000-0000-0000000000a1');
insert into public.clientes (id, nome, cpf, whatsapp, deposito_id)
values ('00000000-0000-0000-0000-0000000000e8', 'Formatado', '151.515.151-51', '(11) 98100-8888', '00000000-0000-0000-0000-0000000000a1');
do $$
declare n int;
begin
  begin
    select count(*) into n from public.cadastros_por_identificador('funcionarios',
      array['00000000-0000-0000-0000-0000000000a1']::uuid[], array['15151515151'], array[]::text[]) id
      where id = '00000000-0000-0000-0000-0000000000d9';
    perform pg_temp.esperar(n = 1, 'R23: funcionário com CPF formatado é achado pelos dígitos');
    select count(*) into n from public.cadastros_por_identificador('funcionarios',
      array['00000000-0000-0000-0000-0000000000a1']::uuid[], array[]::text[], array['11981009999']) id
      where id = '00000000-0000-0000-0000-0000000000d9';
    perform pg_temp.esperar(n = 1, 'R23: funcionário com telefone formatado é achado pelos dígitos');
    select count(*) into n from public.cadastros_por_identificador('clientes',
      array['00000000-0000-0000-0000-0000000000a1']::uuid[], array[]::text[], array['11981008888']) id
      where id = '00000000-0000-0000-0000-0000000000e8';
    perform pg_temp.esperar(n = 1, 'R23: cliente com whatsapp formatado é achado pelos dígitos');
    select count(*) into n from public.cadastros_por_identificador('funcionarios',
      array['00000000-0000-0000-0000-0000000000a2']::uuid[], array['15151515151'], array['11981009999']);
    perform pg_temp.esperar(n = 0, 'R23: a busca fica nas lojas pedidas');
    -- R21 (0a): lojas nulas = todas as lojas (a regra do cargo admin busca em qualquer loja).
    insert into public.funcionarios (id, nome, cpf, deposito_id)
    values ('00000000-0000-0000-0000-0000000000d8', 'Formatado L2', '15151515151', '00000000-0000-0000-0000-0000000000a2');
    select count(*) into n from public.cadastros_por_identificador('funcionarios',
      null, array['15151515151'], array[]::text[]) id
      where id in ('00000000-0000-0000-0000-0000000000d9', '00000000-0000-0000-0000-0000000000d8');
    perform pg_temp.esperar(n = 2, 'R21: cadastros_por_identificador com lojas nulas busca em todas as lojas');
    delete from public.funcionarios where id = '00000000-0000-0000-0000-0000000000d8';
  exception when undefined_function then
    perform pg_temp.esperar(false, 'R23: cadastros_por_identificador existe');
  end;
end $$;
select pg_temp.esperar(to_regprocedure('public.cadastros_por_identificador(text,uuid[],text[],text[])') is not null
                       and not has_function_privilege('authenticated', 'public.cadastros_por_identificador(text,uuid[],text[],text[])', 'EXECUTE')
                       and not has_function_privilege('anon', 'public.cadastros_por_identificador(text,uuid[],text[],text[])', 'EXECUTE')
                       and has_function_privilege('service_role', 'public.cadastros_por_identificador(text,uuid[],text[],text[])', 'EXECUTE'),
                       'R23: cadastros_por_identificador só para service_role');
delete from public.funcionarios where id = '00000000-0000-0000-0000-0000000000d9';
delete from public.clientes where id = '00000000-0000-0000-0000-0000000000e8';

-- ===== SEÇÃO: cadastro próprio só pela identidade da conta (0d) =====
-- atualizar_meu_cadastro acha os cadastros a sincronizar só pelo CPF do perfil e pelo celular
-- de login da conta (tel…@), nunca pelo telefone/whatsapp do cadastro, que o próprio cliente
-- edita: trocar o whatsapp para o celular de outra pessoa não puxa os cadastros dela.
select pg_temp.como('postgres');
-- clienteA vira conta só de celular (sem CPF) e tem um cadastro antigo sem vínculo na L2.
update public.profiles set cpf = null, email = 'tel11981000001@gestao.local' where id = pg_temp.pessoa('clienteA');
update public.clientes set cpf = null where id = '00000000-0000-0000-0000-0000000000e1';
-- Cadastro antigo de clienteB na L2, sem CPF e sem vínculo, com o celular dela.
insert into public.clientes (id, nome, cpf, telefone, logradouro, deposito_id) values
  ('00000000-0000-0000-0000-0000000000ea', 'Cliente B L2', null, '11981000002', 'Rua B2', '00000000-0000-0000-0000-0000000000a2');
select pg_temp.como('clienteA', 'L1');
select public.atualizar_meu_cadastro('{"nome":"Cliente A","telefone":"11981000001","whatsapp":"11981000002"}'::jsonb);
select public.atualizar_meu_cadastro('{"nome":"Invasor","telefone":"11981000001","whatsapp":"11981000002","logradouro":"Rua Invasor"}'::jsonb);
select pg_temp.como('postgres');
select pg_temp.esperar((select portal_usuario_id is null and nome = 'Cliente B L2' and logradouro = 'Rua B2'
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000ea'),
                       '0d: whatsapp trocado para o celular de clienteB não liga nem altera o cadastro dela na L2');
-- Cadastro antigo da própria clienteA na L2 (sem vínculo, com o celular de login): sincroniza.
insert into public.clientes (id, nome, cpf, telefone, whatsapp, logradouro, deposito_id) values
  ('00000000-0000-0000-0000-0000000000eb', 'Cliente A L2', null, '11981000011', '11981000001', 'Rua A2', '00000000-0000-0000-0000-0000000000a2');
select pg_temp.como('clienteA', 'L1');
select public.atualizar_meu_cadastro('{"nome":"Atacante","telefone":"11981000001","whatsapp":"11981000002","logradouro":"Rua Atacante"}'::jsonb);
select pg_temp.como('postgres');
select pg_temp.esperar((select portal_usuario_id is null and nome = 'Cliente B L2' and logradouro = 'Rua B2'
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000ea'),
                       '0d: depois da sincronização, o cadastro de clienteB na L2 continua fora');
select pg_temp.esperar((select portal_usuario_id = pg_temp.pessoa('clienteB') and nome = 'Cliente B'
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000e2'),
                       '0d: cadastro ligado de clienteB na L1 fica como está');
select pg_temp.esperar((select nome = 'Atacante' and logradouro = 'Rua Atacante' from public.clientes where id = '00000000-0000-0000-0000-0000000000e1'),
                       '0d: o cadastro de clienteA na loja ativa é alterado');
select pg_temp.esperar((select portal_usuario_id = pg_temp.pessoa('clienteA') and nome = 'Atacante' and logradouro = 'Rua Atacante'
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000eb'),
                       '0d: o cadastro de clienteA na L2 (celular de login) continua sincronizado');
delete from public.clientes where id in ('00000000-0000-0000-0000-0000000000ea', '00000000-0000-0000-0000-0000000000eb');
update public.clientes set nome = 'Cliente A', cpf = '66666666666', whatsapp = null, logradouro = null where id = '00000000-0000-0000-0000-0000000000e1';
update public.profiles set cpf = '66666666666', email = 'clienteA@teste.local' where id = pg_temp.pessoa('clienteA');

-- ===== SEÇÃO: D1, CPF sozinho não prova a identidade =====
-- atualizar_meu_cadastro só liga e sincroniza o cadastro de outra loja com o CPF da conta se o
-- telefone ou o whatsapp dele também é um celular da conta (o do login ou um de
-- app_metadata.telefones, I1), ou se ele não tem celular nenhum. Com outro celular, ele pode
-- ser de um estranho que usou o CPF de outra pessoa: fica fora.
select pg_temp.como('postgres');
select pg_temp.esperar((select raw_app_meta_data->'telefones' = '["11981000001"]'::jsonb from auth.users where id = pg_temp.pessoa('clienteA')),
                       'I1: a conta tem em app_metadata.telefones os celulares dos cadastros dela no seed (0052 7b)');
select pg_temp.esperar((select raw_app_meta_data->'telefones' = '[]'::jsonb from auth.users where id = pg_temp.pessoa('master')),
                       'I1: conta sem cadastro com celular fica com app_metadata.telefones vazio (0052 7b é de uma vez só)');
insert into public.clientes (id, nome, cpf, telefone, deposito_id) values
  ('00000000-0000-0000-0000-0000000000ef', 'Outra Pessoa', '666.666.666-66', '11977770000', '00000000-0000-0000-0000-0000000000a2');
select pg_temp.como('clienteA', 'L1');
select public.atualizar_meu_cadastro('{"nome":"Cliente A D1","telefone":"11981000001"}'::jsonb);
select pg_temp.como('postgres');
select pg_temp.esperar((select portal_usuario_id is null and nome = 'Outra Pessoa' and telefone = '11977770000'
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000ef'),
                       'D1: cadastro na L2 com o CPF da conta e outro celular não é ligado nem alterado');
select pg_temp.esperar((select nome = 'Cliente A D1' from public.clientes where id = '00000000-0000-0000-0000-0000000000e1'),
                       'D1: o cadastro da loja ativa continua sendo alterado');
-- Sem celular nenhum: é ligado e sincronizado.
update public.clientes set telefone = null where id = '00000000-0000-0000-0000-0000000000ef';
select pg_temp.como('clienteA', 'L1');
select public.atualizar_meu_cadastro('{"nome":"Cliente A D1 b","telefone":"11981000001"}'::jsonb);
select pg_temp.como('postgres');
select pg_temp.esperar((select portal_usuario_id = pg_temp.pessoa('clienteA') and nome = 'Cliente A D1 b'
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000ef'),
                       'D1: cadastro com o CPF da conta e sem celular é ligado e sincronizado');
-- O whatsapp (formatado) é um celular de app_metadata.telefones da conta: é ligado.
update public.clientes set portal_usuario_id = null, nome = 'Outra Pessoa', telefone = '11977770000', whatsapp = '(11) 98100-0001'
 where id = '00000000-0000-0000-0000-0000000000ef';
select pg_temp.como('clienteA', 'L1');
select public.atualizar_meu_cadastro('{"nome":"Cliente A D1 c","telefone":"11981000001"}'::jsonb);
select pg_temp.como('postgres');
select pg_temp.esperar((select portal_usuario_id = pg_temp.pessoa('clienteA') and nome = 'Cliente A D1 c'
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000ef'),
                       'D1: cadastro com o CPF da conta e um celular de app_metadata.telefones (só dígitos) é ligado');
-- I1: o celular é o de um cadastro de funcionário da conta (inativo, em outra loja), que a
-- equipe edita e que não está em app_metadata.telefones: não é ligado.
update public.clientes set portal_usuario_id = null, nome = 'Outra Pessoa', telefone = '11955550000', whatsapp = null
 where id = '00000000-0000-0000-0000-0000000000ef';
insert into public.funcionarios (id, nome, cpf, telefone, deposito_id, user_id, ativo) values
  ('00000000-0000-0000-0000-0000000000df', 'Cliente A Equipe', '66666666666', '11955550000', '00000000-0000-0000-0000-0000000000a2', pg_temp.pessoa('clienteA'), false);
select pg_temp.como('clienteA', 'L1');
select public.atualizar_meu_cadastro('{"nome":"Cliente A D1 d","telefone":"11981000001"}'::jsonb);
select pg_temp.como('postgres');
select pg_temp.esperar((select portal_usuario_id is null and nome = 'Outra Pessoa'
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000ef'),
                       'I1: cadastro com o CPF da conta e o celular de um funcionário dela (editável) não é ligado');
delete from public.funcionarios where id = '00000000-0000-0000-0000-0000000000df';
-- I1: o cliente troca o próprio celular para o celular do cadastro de outra loja: nem nessa
-- chamada nem na seguinte o cadastro é puxado (app_metadata.telefones não muda).
update public.clientes set telefone = '11966660000' where id = '00000000-0000-0000-0000-0000000000ef';
select pg_temp.como('clienteA', 'L1');
select public.atualizar_meu_cadastro('{"nome":"Cliente A I1","telefone":"11966660000"}'::jsonb);
select public.atualizar_meu_cadastro('{"nome":"Cliente A I1 b","telefone":"11966660000"}'::jsonb);
select pg_temp.como('postgres');
select pg_temp.esperar((select portal_usuario_id is null and nome = 'Outra Pessoa' and telefone = '11966660000'
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000ef'),
                       'I1: o cliente trocar o próprio celular não amplia o que a conta reivindica');
select pg_temp.esperar((select raw_app_meta_data->'telefones' = '["11981000001"]'::jsonb from auth.users where id = pg_temp.pessoa('clienteA')),
                       'I1: atualizar_meu_cadastro não grava o celular novo em app_metadata.telefones');
-- I1: a equipe preenche, no cadastro já ligado à conta, o celular de outro cadastro: idem.
update public.clientes set telefone = '11981000001', whatsapp = '11944440000' where id = '00000000-0000-0000-0000-0000000000e1';
update public.clientes set telefone = '11944440000' where id = '00000000-0000-0000-0000-0000000000ef';
select pg_temp.como('clienteA', 'L1');
select public.atualizar_meu_cadastro('{"nome":"Cliente A I1 c","telefone":"11981000001","whatsapp":"11944440000"}'::jsonb);
select pg_temp.como('postgres');
select pg_temp.esperar((select portal_usuario_id is null and nome = 'Outra Pessoa'
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000ef'),
                       'I1: a equipe preencher o celular de um cadastro já ligado não amplia o que a conta reivindica');
-- D3: cadastro desativado (cliente "excluído" com histórico) não volta a ser ligado.
update public.clientes set portal_usuario_id = null, nome = 'Desativado', telefone = null, whatsapp = null, ativo = false
 where id = '00000000-0000-0000-0000-0000000000ef';
select pg_temp.como('clienteA', 'L1');
select public.atualizar_meu_cadastro('{"nome":"Cliente A D3","telefone":"11981000001"}'::jsonb);
select pg_temp.como('postgres');
select pg_temp.esperar((select portal_usuario_id is null and nome = 'Desativado' and not ativo
                          from public.clientes where id = '00000000-0000-0000-0000-0000000000ef'),
                       'D3: cadastro inativo com o CPF da conta e sem celular não é ligado nem alterado');
delete from public.clientes where id = '00000000-0000-0000-0000-0000000000ef';
update public.clientes set nome = 'Cliente A', telefone = '11981000001', whatsapp = null where id = '00000000-0000-0000-0000-0000000000e1';

-- ===== SEÇÃO: limite =====
-- Limite de tentativas das buscas públicas (0053): tabela só do servidor, contagem por janela.
select pg_temp.como('postgres');
select pg_temp.esperar(to_regclass('public.limites_consulta') is not null
                       and (select relrowsecurity from pg_class where oid = to_regclass('public.limites_consulta'))
                       and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'limites_consulta'),
                       'limite: limites_consulta existe, com RLS ligada e sem políticas');
select pg_temp.esperar(not has_table_privilege('anon', 'public.limites_consulta', 'SELECT')
                       and not has_table_privilege('authenticated', 'public.limites_consulta', 'SELECT')
                       and not has_table_privilege('authenticated', 'public.limites_consulta', 'INSERT'),
                       'limite: anon e authenticated não leem nem gravam limites_consulta');
select pg_temp.esperar(to_regprocedure('public.consumir_limite(text,integer,integer)') is not null
                       and not has_function_privilege('anon', 'public.consumir_limite(text,integer,integer)', 'EXECUTE')
                       and not has_function_privilege('authenticated', 'public.consumir_limite(text,integer,integer)', 'EXECUTE')
                       and has_function_privilege('service_role', 'public.consumir_limite(text,integer,integer)', 'EXECUTE'),
                       'limite: consumir_limite só para service_role');
-- Janela antiga (mais de 1 hora) é apagada na próxima consulta.
insert into public.limites_consulta (chave, janela, contagem) values ('teste:velha', now() - interval '2 hours', 9);
set local role service_role;
select public.consumir_limite('x', 2, 60) as lim1 \gset
select public.consumir_limite('x', 2, 60) as lim2 \gset
select public.consumir_limite('x', 2, 60) as lim3 \gset
select public.consumir_limite('y', 2, 60) as lim_outra \gset
reset role;
select pg_temp.esperar(:'lim1' = 't' and :'lim2' = 't' and :'lim3' = 'f',
                       'limite: consumir_limite(''x'',2,60) três vezes = true, true, false');
select pg_temp.esperar(:'lim_outra' = 't', 'limite: cada chave conta à parte');
select pg_temp.esperar(not exists (select 1 from public.limites_consulta where chave = 'teste:velha'),
                       'limite: janelas com mais de 1 hora são apagadas');
select pg_temp.como('postgres');

-- ===== SEÇÃO: pedido pelo servidor (Task 8) =====
-- O pedido do app (cliente logado, funcionário e visitante) é gravado só pelo servidor
-- (service_role). Nenhum usuário logado insere pedidos_app ou notificacoes direto; a equipe
-- continua lendo, alterando e apagando os da loja ativa. O gatilho de disponibilidade de
-- entrega continua valendo para o insert do servidor.
select pg_temp.como('postgres');
select pg_temp.esperar(not has_table_privilege('authenticated', 'public.pedidos_app', 'INSERT')
                       and not has_table_privilege('anon', 'public.pedidos_app', 'INSERT'),
                       'pedido: authenticated e anon sem INSERT em pedidos_app');
select pg_temp.esperar(not has_table_privilege('authenticated', 'public.notificacoes', 'INSERT')
                       and not has_table_privilege('anon', 'public.notificacoes', 'INSERT'),
                       'pedido: authenticated e anon sem INSERT em notificacoes');
select pg_temp.esperar(not exists (select 1 from pg_policies where schemaname = 'public'
                                     and tablename in ('pedidos_app', 'notificacoes') and cmd in ('ALL', 'INSERT')),
                       'pedido: nenhuma política de INSERT (nem ALL) em pedidos_app e notificacoes');
select pg_temp.esperar(has_table_privilege('service_role', 'public.pedidos_app', 'INSERT')
                       and has_table_privilege('service_role', 'public.notificacoes', 'INSERT'),
                       'pedido: service_role insere pedidos_app e notificacoes');
select pg_temp.esperar(has_function_privilege('service_role', 'public.deposito_ativo(uuid)', 'EXECUTE')
                       and has_function_privilege('service_role', 'public.nivel_usuario(uuid,uuid)', 'EXECUTE'),
                       'pedido: service_role resolve a loja ativa e o nível de quem pede');
-- Negativos por pessoa.
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pedidos_app (cliente_id, cliente_nome, itens, total, deposito_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Cliente A', '[]'::jsonb, 1, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'pedido: clienteA não insere pedidos_app');
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pedidos_app (cliente_id, cliente_nome, itens, total, deposito_id)
  values (null, 'Entregador', '[]'::jsonb, 1, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'pedido: entregador1 não insere pedidos_app');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pedidos_app (cliente_id, cliente_nome, itens, total, deposito_id)
  values (null, 'Caixa', '[]'::jsonb, 1, '00000000-0000-0000-0000-0000000000a1')$q$) = -1,
                       'pedido: caixa1 não insere pedidos_app');
select pg_temp.esperar(pg_temp.conta('pedidos_app') > 0, 'pedido: caixa1 continua lendo pedidos_app da loja ativa');
select pg_temp.esperar(pg_temp.afeta('update public.pedidos_app set status = status') > 0,
                       'pedido: caixa1 continua alterando pedidos_app da loja ativa');
select pg_temp.esperar(pg_temp.afeta('update public.notificacoes set lida = true') > 0,
                       'pedido: caixa1 continua marcando avisos como lidos');
-- O servidor (service_role) insere, e o gatilho de disponibilidade continua valendo.
select pg_temp.como('postgres');
set local role service_role;
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pedidos_app (cliente_id, cliente_nome, itens, total, deposito_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Cliente A', '[]'::jsonb, 1, '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'pedido: service_role insere pedidos_app com a loja recebendo entregas');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pedidos_app (cliente_id, cliente_nome, itens, total, deposito_id)
  values (null, 'Funcionário pedindo para si', '[]'::jsonb, 1, '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'pedido: service_role insere o pedido do funcionário (sem cadastro de cliente)');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.notificacoes (tipo, titulo, mensagem, deposito_id)
  values ('novo_pedido_app', 'Novo pedido pelo App', 'm', '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'pedido: service_role insere o aviso novo_pedido_app');
reset role;
update public.empresa_config set entregas_habilitadas = false where deposito_id = '00000000-0000-0000-0000-0000000000a1';
create function pg_temp.erro_do_insert_servidor() returns text language plpgsql as $$
begin
  set local role service_role;
  insert into public.pedidos_app (cliente_id, cliente_nome, itens, total, deposito_id)
    values ('00000000-0000-0000-0000-0000000000e1', 'Cliente A', '[]'::jsonb, 1, '00000000-0000-0000-0000-0000000000a1');
  reset role;
  return null;
exception when others then
  reset role;
  return sqlerrm;
end $$;
select pg_temp.esperar(pg_temp.erro_do_insert_servidor() = 'Não estamos fazendo entregas nesse momento, tente mais tarde.',
                       'pedido: gatilho de disponibilidade recusa o insert do servidor com entregas pausadas');
update public.empresa_config set entregas_habilitadas = true where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.como('postgres');

-- ===== SEÇÃO: rulings R32/R33 (Task 9) =====
-- R32: empresa_config_publica traz o contato do "Fale conosco" (whatsapp e
-- mensagem_fale_conosco), e continua sem CNPJ, NF-e nem certificado.
select pg_temp.como('postgres');
update public.empresa_config set whatsapp = '21999990000', mensagem_fale_conosco = 'Fale com a Loja Um'
 where deposito_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.como('anon');
select public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1') as r32_anon \gset
select pg_temp.como('clienteA', 'L1');
select public.empresa_config_publica('00000000-0000-0000-0000-0000000000a1') as r32_cli \gset
select pg_temp.como('postgres');
select pg_temp.esperar(:'r32_anon'::jsonb->>'whatsapp' = '21999990000'
                       and :'r32_anon'::jsonb->>'mensagem_fale_conosco' = 'Fale com a Loja Um',
                       'R32: anon recebe whatsapp e mensagem_fale_conosco em empresa_config_publica');
select pg_temp.esperar(:'r32_cli'::jsonb->>'whatsapp' = '21999990000'
                       and :'r32_cli'::jsonb->>'mensagem_fale_conosco' = 'Fale com a Loja Um',
                       'R32: clienteA recebe whatsapp e mensagem_fale_conosco em empresa_config_publica');
select pg_temp.esperar(not exists (select 1 from jsonb_object_keys(:'r32_anon'::jsonb || :'r32_cli'::jsonb) k
                                    where k in ('cnpj', 'inscricao_estadual', 'razao_social', 'email')
                                       or k like 'nfce%' or k like '%cert%' or k like '%csc%'),
                       'R32: empresa_config_publica (anon e clienteA) continua sem CNPJ, NF-e nem certificado');
update public.empresa_config set whatsapp = null, mensagem_fale_conosco = null
 where deposito_id = '00000000-0000-0000-0000-0000000000a1';

-- R33: sou_entregador() vale em qualquer loja (entregador1 com a loja ativa L3, onde é só
-- cliente), e não vale para equipe nem cliente. A L3 vem da seção "funções", que já apagou
-- o vínculo e o cadastro de entregador1 nela: a fixture é refeita aqui e desfeita no fim.
insert into public.depositos (id, nome, slug, ativo)
  values ('00000000-0000-0000-0000-0000000000a3', 'Loja Tres', 'loja-tres', true) on conflict (id) do nothing;
insert into public.usuario_depositos (user_id, deposito_id)
  values ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000a3') on conflict do nothing;
insert into public.clientes (id, nome, cpf, telefone, deposito_id, portal_usuario_id) values
  ('00000000-0000-0000-0000-0000000000e9', 'Entregador Um', '44444444444', '11981000009',
   '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b4');
select pg_temp.esperar(public.nivel_usuario(pg_temp.pessoa('entregador1'), '00000000-0000-0000-0000-0000000000a3') = 'cliente',
                       'R33: (fixture) entregador1 é só cliente na L3');
select pg_temp.como('entregador1', 'L3');
select pg_temp.esperar(public.meu_nivel() = 'cliente', 'R33: entregador1 com a loja ativa L3 tem meu_nivel cliente');
select pg_temp.esperar(public.sou_entregador() is true, 'R33: entregador1 com a loja ativa L3 (só cliente) é entregador');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(public.sou_entregador() is false, 'R33: caixa1 não é entregador');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(public.sou_entregador() is false, 'R33: clienteA não é entregador');
select pg_temp.como('exfunc', 'L1');
select pg_temp.esperar(public.sou_entregador() is false, 'R33: ex-funcionário (cadastro inativo) não é entregador');
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.tenta('select public.sou_entregador()') = '42501', 'R33: anon não executa sou_entregador (42501)');
select pg_temp.como('postgres');
delete from public.clientes where id = '00000000-0000-0000-0000-0000000000e9';
delete from public.usuario_depositos where deposito_id = '00000000-0000-0000-0000-0000000000a3';

-- ===== SEÇÃO: revisão final (I3) =====
-- cliente_telefone_cadastrado responde "existe?" por celular: chamada direta só pela equipe
-- e só para a loja ativa. O servidor (service_role) e o gatilho de telefone único (inclusive
-- dentro de atualizar_meu_cadastro, coberto na seção "funções") continuam usando.
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.tenta($q$select public.cliente_telefone_cadastrado('00000000-0000-0000-0000-0000000000a1', '11981000001')$q$) = '00000',
                       'I3: caixa1 consulta telefone na loja ativa (L1)');
select pg_temp.esperar(public.cliente_telefone_cadastrado('00000000-0000-0000-0000-0000000000a1', '11981000001') is true,
                       'I3: caixa1 vê que o telefone do clienteA existe na L1');
select pg_temp.esperar(pg_temp.tenta($q$select public.cliente_telefone_cadastrado('00000000-0000-0000-0000-0000000000a2', '11981000001')$q$) = '42501',
                       'I3: caixa1 não consulta telefone de outra loja (42501)');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.tenta($q$select public.cliente_telefone_cadastrado('00000000-0000-0000-0000-0000000000a1', '11981000002')$q$) = '42501',
                       'I3: cliente não consulta telefone (42501)');
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar(pg_temp.tenta($q$select public.cliente_telefone_cadastrado('00000000-0000-0000-0000-0000000000a1', '11981000002')$q$) = '42501',
                       'I3: entregador não consulta telefone (42501)');
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.tenta($q$select public.cliente_telefone_cadastrado('00000000-0000-0000-0000-0000000000a1', '11981000002')$q$) = '42501',
                       'I3: anon não executa cliente_telefone_cadastrado (42501)');
select pg_temp.como('postgres');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select pg_temp.esperar(public.cliente_telefone_cadastrado('00000000-0000-0000-0000-0000000000a2', '11981000001') is not null,
                       'I3: service_role consulta telefone de qualquer loja');
select pg_temp.como('postgres');
-- O gatilho de telefone único continua valendo para a equipe (insert com telefone repetido).
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.tenta($q$insert into public.clientes (nome, telefone, deposito_id) values ('Dup', '11981000001', '00000000-0000-0000-0000-0000000000a1')$q$) = '23505',
                       'I3: equipe ainda recebe 23505 ao repetir um telefone na loja');
select pg_temp.como('postgres');

-- ===== SEÇÃO: revisão final (I4): imagens por nível e pela pasta da loja =====
-- Buckets empresa e produtos: gravar e apagar só a equipe da loja ativa, dentro da pasta
-- <deposito_id>/; a subpasta logo/ (logo da loja, em Configurações) só gerente ou admin.
-- Entregador e cliente não gravam. Objetos antigos fora de uma pasta de loja ficam só leitura.
-- A leitura não muda (empresa: só o dono do objeto, para gerar o link assinado). Como apagar
-- e sobrescrever também exigem enxergar o objeto, cada objeto abaixo é do próprio autor do
-- teste: a recusa vem da regra de gravação, não da leitura.
insert into storage.buckets (id, name, public) values ('empresa', 'empresa', false), ('produtos', 'produtos', false)
  on conflict (id) do nothing;
insert into storage.objects (bucket_id, name, owner_id) values
  ('empresa', '00000000-0000-0000-0000-0000000000a1/produtos/x.jpg', '00000000-0000-0000-0000-0000000000b1'),
  ('empresa', '00000000-0000-0000-0000-0000000000a2/produtos/y.jpg', '00000000-0000-0000-0000-0000000000b1'),
  ('empresa', 'logo-1.png', '00000000-0000-0000-0000-0000000000b1'),
  ('empresa', '00000000-0000-0000-0000-0000000000a1/logo/l.png', '00000000-0000-0000-0000-0000000000b3'),
  ('empresa', '00000000-0000-0000-0000-0000000000a1/produtos/c.jpg', '00000000-0000-0000-0000-0000000000b3'),
  ('empresa', '00000000-0000-0000-0000-0000000000a1/produtos/e.jpg', '00000000-0000-0000-0000-0000000000b4'),
  ('empresa', '00000000-0000-0000-0000-0000000000a1/produtos/k.jpg', '00000000-0000-0000-0000-0000000000c1'),
  ('empresa', '00000000-0000-0000-0000-0000000000a2/produtos/z.jpg', '00000000-0000-0000-0000-0000000000b5'),
  ('empresa', '00000000-0000-0000-0000-0000000000a1/produtos/w.jpg', '00000000-0000-0000-0000-0000000000b5');
select set_config('storage.allow_delete_query', 'true', true);  -- o gatilho do storage só aceita DELETE assim

create function pg_temp.sobe(bucket text, nome text) returns int language sql as $$
  select pg_temp.afeta(format('insert into storage.objects (bucket_id, name) values (%L, %L)', bucket, nome))
$$;
create function pg_temp.apaga(nome text) returns int language sql as $$
  select pg_temp.afeta(format('delete from storage.objects where bucket_id = %L and name = %L', 'empresa', nome))
$$;
create function pg_temp.sobrescreve(nome text) returns int language sql as $$
  select pg_temp.afeta(format('update storage.objects set metadata = %L::jsonb where bucket_id = %L and name = %L', '{}', 'empresa', nome))
$$;

select pg_temp.como('admin1', 'L1');
select pg_temp.esperar(pg_temp.sobe(b, '00000000-0000-0000-0000-0000000000a1/produtos/n.jpg') = 1, 'I4: admin1 envia imagem na pasta da L1 (' || b || ')'),
       pg_temp.esperar(pg_temp.sobe(b, '00000000-0000-0000-0000-0000000000a2/produtos/n.jpg') = -1, 'I4: admin1 não envia na pasta da L2 (' || b || ')'),
       pg_temp.esperar(pg_temp.sobe(b, 'logo-123.png') = -1, 'I4: admin1 não envia fora de uma pasta de loja (' || b || ')')
  from unnest(array['empresa', 'produtos']) b;
select pg_temp.esperar(pg_temp.sobe('empresa', '00000000-0000-0000-0000-0000000000a1/logo/n.png') = 1, 'I4: admin1 envia a logo da L1');
select pg_temp.esperar(pg_temp.apaga('00000000-0000-0000-0000-0000000000a1/produtos/x.jpg') = 1, 'I4: admin1 apaga imagem da L1');
select pg_temp.esperar(pg_temp.apaga('00000000-0000-0000-0000-0000000000a2/produtos/y.jpg') = 0, 'I4: admin1 não apaga imagem da L2');
select pg_temp.esperar(pg_temp.sobrescreve('00000000-0000-0000-0000-0000000000a2/produtos/y.jpg') = 0, 'I4: admin1 não sobrescreve imagem da L2');
select pg_temp.esperar(pg_temp.apaga('logo-1.png') = 0 and pg_temp.sobrescreve('logo-1.png') = 0,
                       'I4: objeto antigo sem pasta de loja fica só leitura');
select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.sobe('empresa', '00000000-0000-0000-0000-0000000000a1/logo/n.png') = 1, 'I4: gerente1 envia a logo da L1');
select pg_temp.esperar(pg_temp.sobe('empresa', '00000000-0000-0000-0000-0000000000a1/categorias/n.png') = 1, 'I4: gerente1 envia imagem de categoria da L1');
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.sobe('empresa', '00000000-0000-0000-0000-0000000000a1/produtos/n.jpg') = 1, 'I4: caixa1 (equipe) envia imagem de produto da L1');
select pg_temp.esperar(pg_temp.sobe('empresa', '00000000-0000-0000-0000-0000000000a1/categorias/n.png') = 1, 'I4: caixa1 (equipe) envia imagem de categoria da L1');
select pg_temp.esperar(pg_temp.sobe('empresa', '00000000-0000-0000-0000-0000000000a1/logo/n.png') = -1, 'I4: caixa1 (equipe) não envia a logo');
select pg_temp.esperar(pg_temp.apaga('00000000-0000-0000-0000-0000000000a1/logo/l.png') = 0, 'I4: caixa1 (equipe) não apaga a logo');
select pg_temp.esperar(pg_temp.sobrescreve('00000000-0000-0000-0000-0000000000a1/logo/l.png') = 0, 'I4: caixa1 (equipe) não sobrescreve a logo');
select pg_temp.esperar(pg_temp.sobrescreve('00000000-0000-0000-0000-0000000000a1/produtos/c.jpg') = 1, 'I4: caixa1 (equipe) sobrescreve imagem de produto da L1');
select pg_temp.esperar(pg_temp.apaga('00000000-0000-0000-0000-0000000000a1/produtos/c.jpg') = 1, 'I4: caixa1 (equipe) apaga imagem de produto da L1');
select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.apaga('00000000-0000-0000-0000-0000000000a2/produtos/z.jpg') = 1, 'I4: caixa2 apaga imagem da própria loja (L2)');
select pg_temp.esperar(pg_temp.apaga('00000000-0000-0000-0000-0000000000a1/produtos/w.jpg') = 0, 'I4: caixa2 não apaga imagem da L1');
select pg_temp.como('entregador1', 'L1');
select pg_temp.esperar(pg_temp.sobe(b, '00000000-0000-0000-0000-0000000000a1/produtos/n.jpg') = -1, 'I4: entregador não envia imagem (' || b || ')')
  from unnest(array['empresa', 'produtos']) b;
select pg_temp.esperar(pg_temp.apaga('00000000-0000-0000-0000-0000000000a1/produtos/e.jpg') = 0, 'I4: entregador não apaga imagem');
select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.sobe(b, '00000000-0000-0000-0000-0000000000a1/produtos/n.jpg') = -1, 'I4: cliente não envia imagem (' || b || ')')
  from unnest(array['empresa', 'produtos']) b;
select pg_temp.esperar(pg_temp.apaga('00000000-0000-0000-0000-0000000000a1/produtos/k.jpg') = 0, 'I4: cliente não apaga imagem');
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.sobe('empresa', '00000000-0000-0000-0000-0000000000a1/produtos/n.jpg') = -1, 'I4: anon não envia imagem');
select pg_temp.como('postgres');
delete from storage.objects where bucket_id in ('empresa', 'produtos');
select set_config('storage.allow_delete_query', '', true);

-- ===== SEÇÃO: revisão final (I5): função nova nasce fechada =====
-- Os privilégios padrão do postgres (dono das funções do app) não dão mais EXECUTE a PUBLIC,
-- anon nem authenticated (0056): quem cria uma função e esquece o GRANT recebe uma função que
-- só o servidor (service_role) executa, nunca uma aberta para qualquer um. A função de teste
-- foi criada no começo do arquivo, antes de os helpers reabrirem PUBLIC nesta transação.
select pg_temp.esperar(criador = 'postgres', 'I5: (sanidade) a função de teste foi criada pelo postgres') from _funcao_nova;
select pg_temp.esperar(not anon, 'I5: função nova não é executável por anon') from _funcao_nova;
select pg_temp.esperar(not authenticated, 'I5: função nova não é executável por authenticated') from _funcao_nova;
select pg_temp.esperar(not publico, 'I5: função nova não é executável por PUBLIC') from _funcao_nova;
select pg_temp.esperar(servidor, 'I5: função nova continua executável pelo servidor (service_role)') from _funcao_nova;

-- ===== SEÇÃO: opções e embalagens (Bloco 3, 0066) =====
-- Cinco tabelas por loja: a equipe da loja ativa lê, só o gerente grava, cliente e visitante
-- não leem direto (leem pelo servidor e por cardapio_publico). Um grupo próprio desta seção,
-- para não depender do seed-bloco3.sql.
select pg_temp.como('postgres');
insert into public.opcao_grupos (id, deposito_id, nome, minimo, maximo)
values ('00000000-0000-0000-0000-b30000000e01', '00000000-0000-0000-0000-0000000000a1', 'Grupo de acesso', 0, 1);
insert into public.opcoes (id, deposito_id, grupo_id, nome)
values ('00000000-0000-0000-0000-b30000000e02', '00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-b30000000e01', 'Opção de acesso');
insert into public.produto_opcao_grupos (produto_id, grupo_id, ordem, deposito_id)
values ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-b30000000e01', 1,
        '00000000-0000-0000-0000-0000000000a1');
insert into public.produto_embalagens (id, deposito_id, produto_id, nome, unidades, preco)
values ('00000000-0000-0000-0000-b30000000e03', '00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-0000000000d1', 'Caixa 12', 12, 100);
insert into public.opcao_grupos (id, deposito_id, nome, minimo, maximo)
values ('00000000-0000-0000-0000-b30000000e04', '00000000-0000-0000-0000-0000000000a1', 'Grupo de preço', 0, 1);
insert into public.opcoes (id, deposito_id, grupo_id, nome)
values ('00000000-0000-0000-0000-b30000000e05', '00000000-0000-0000-0000-0000000000a1',
        '00000000-0000-0000-0000-b30000000e04', 'Quando');
insert into public.opcao_precos (opcao_id, quando_opcao_id, acrescimo, deposito_id)
values ('00000000-0000-0000-0000-b30000000e02', '00000000-0000-0000-0000-b30000000e05', 1,
        '00000000-0000-0000-0000-0000000000a1');

select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.conta(t) > 0, 'opções: caixa1 lê ' || t || ' da L1')
  from unnest(array['opcao_grupos', 'opcoes', 'opcao_precos', 'produto_opcao_grupos', 'produto_embalagens']) t;
select pg_temp.esperar(pg_temp.afeta($q$insert into public.opcao_grupos (deposito_id, nome)
  values ('00000000-0000-0000-0000-0000000000a1', 'Do caixa')$q$) = -1, 'opções: caixa1 não cria grupo');
select pg_temp.esperar(pg_temp.afeta($q$update public.opcoes set acrescimo = 99
  where id = '00000000-0000-0000-0000-b30000000e02'$q$) = 0, 'opções: caixa1 não altera opção');
select pg_temp.esperar(pg_temp.afeta($q$delete from public.produto_embalagens
  where id = '00000000-0000-0000-0000-b30000000e03'$q$) = 0, 'opções: caixa1 não apaga embalagem');
select pg_temp.esperar(pg_temp.conta('empresa_config', 'comanda_cozinha or regra_sabores = ''maior''') = 1,
                       'opções: caixa1 lê regra_sabores e comanda_cozinha da loja ativa');

select pg_temp.como('gerente1', 'L1');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.opcao_grupos (deposito_id, nome)
  values ('00000000-0000-0000-0000-0000000000a1', 'Do gerente')$q$) = 1, 'opções: gerente1 cria grupo na loja ativa');
select pg_temp.esperar(pg_temp.afeta($q$update public.opcoes set acrescimo = 2
  where id = '00000000-0000-0000-0000-b30000000e02'$q$) = 1, 'opções: gerente1 altera opção');
select pg_temp.esperar(pg_temp.afeta($q$delete from public.produto_embalagens
  where id = '00000000-0000-0000-0000-b30000000e03'$q$) = 1, 'opções: gerente1 apaga embalagem');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.opcao_grupos (deposito_id, nome)
  values ('00000000-0000-0000-0000-0000000000a2', 'Na outra loja')$q$) = -1, 'opções: gerente1 não cria grupo na L2');

select pg_temp.como('caixa2', 'L2');
select pg_temp.esperar(pg_temp.conta(t, $f$deposito_id = '00000000-0000-0000-0000-0000000000a1'$f$) = 0,
                       'opções: caixa2 (L2) não vê ' || t || ' da L1')
  from unnest(array['opcao_grupos', 'opcoes', 'opcao_precos', 'produto_opcao_grupos', 'produto_embalagens']) t;

select pg_temp.como('clienteA', 'L1');
select pg_temp.esperar(pg_temp.conta(t) = 0, 'opções: clienteA não lê ' || t || ' direto')
  from unnest(array['opcao_grupos', 'opcoes', 'opcao_precos', 'produto_opcao_grupos', 'produto_embalagens']) t;
select pg_temp.esperar(pg_temp.afeta($q$insert into public.opcao_grupos (deposito_id, nome)
  values ('00000000-0000-0000-0000-0000000000a1', 'Do cliente')$q$) = -1, 'opções: clienteA não cria grupo');

-- anon não tem nem SELECT nas cinco tabelas: conta() devolve -1 (negado).
select pg_temp.como('anon');
select pg_temp.esperar(pg_temp.conta(t) = -1, 'opções: anon não lê ' || t)
  from unnest(array['opcao_grupos', 'opcoes', 'opcao_precos', 'produto_opcao_grupos', 'produto_embalagens']) t;
select pg_temp.como('postgres');
delete from public.opcao_grupos where id in ('00000000-0000-0000-0000-b30000000e01', '00000000-0000-0000-0000-b30000000e04');
delete from public.produto_embalagens where id = '00000000-0000-0000-0000-b30000000e03';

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
