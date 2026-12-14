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

-- Linhas visíveis na tabela como o papel atual; -1 se o acesso for negado.
create function pg_temp.conta(tabela text, filtro text default 'true') returns int
language plpgsql as $$
declare n int;
begin
  execute format('select count(*) from public.%I where %s', tabela, filtro) into n;
  return n;
exception when others then
  return -1;
end $$;

-- Linhas afetadas por um comando DML; -1 se o comando falhar (RLS, permissão...).
-- O bloco de exceção é um savepoint: o erro não derruba a transação do teste.
create function pg_temp.afeta(comando text) returns int
language plpgsql as $$
declare n int;
begin
  execute comando;
  get diagnostics n = row_count;
  return n;
exception when others then
  return -1;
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
select pg_temp.esperar(pg_temp.conta('produtos') = 1,             'caixa1 vê os produtos da loja');
select pg_temp.esperar(pg_temp.conta('pagamentos') = 0,           'caixa1 não vê contas a pagar');
select pg_temp.esperar(pg_temp.conta('funcionarios') <= 0,        'caixa1 não lê a tabela de funcionários');
select pg_temp.esperar(pg_temp.conta('cargos') = 6,               'caixa1 lê os cargos');
select pg_temp.esperar(pg_temp.conta('empresa_config') = 1,       'caixa1 lê empresa_config');
select pg_temp.esperar(pg_temp.afeta('update public.cargos set nome = nome || ''x''') <= 0,
                       'caixa1 não altera cargos');
select pg_temp.esperar(pg_temp.afeta('update public.empresa_config set entregas_habilitadas = false') <= 0,
                       'caixa1 não altera empresa_config');
select pg_temp.esperar(pg_temp.afeta('update public.produtos set preco_venda = 11') = 1,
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
