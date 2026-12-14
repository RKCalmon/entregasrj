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
  values ('00000000-0000-0000-0000-0000000000f1', 'entrada', 1, '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'caixa1 insere em caixa_movimentos (controle positivo)');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.pedidos_app (cliente_id, cliente_nome, itens, total, deposito_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Cliente A', '[]'::jsonb, 1, '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'caixa1 insere pedidos_app (controle positivo)');
select pg_temp.esperar(pg_temp.afeta($q$insert into public.notificacoes (tipo, titulo, mensagem, deposito_id)
  values ('teste', 't', 'm', '00000000-0000-0000-0000-0000000000a1')$q$) = 1,
                       'caixa1 insere notificacoes (controle positivo)');
select pg_temp.esperar(pg_temp.conta('auditoria') <= 0,           'caixa1 não lê auditoria');
select pg_temp.esperar(pg_temp.conta('depositos') = 1,            'caixa1 lê só a própria loja');
select pg_temp.esperar(pg_temp.afeta('update public.depositos set nome = nome') <= 0,
                       'caixa1 não altera depositos');
select pg_temp.esperar(pg_temp.afeta('delete from public.depositos') <= 0,
                       'caixa1 não apaga depositos');
select pg_temp.esperar(pg_temp.afeta('delete from public.cliente_lancamentos') = 2,
                       'caixa1 apaga fiado da loja (controle positivo de delete)');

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
