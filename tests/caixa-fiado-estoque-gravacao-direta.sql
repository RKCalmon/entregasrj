-- Bloco 2: asserções de gravação direta (a equipe só LÊ dinheiro e estoque).
-- FALHA até a Task 11; o arquivo principal (caixa-fiado-estoque.sql) passa em toda task.
--   bash scripts/db-local/test.sh tests/caixa-fiado-estoque-gravacao-direta.sql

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

-- Caixa aberto pelo próprio arquivo na L1 (gravado como postgres, sem depender de abrir_caixa).
insert into public.caixa_sessoes (id, aberto_por, status, valor_abertura, deposito_id)
values ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000b3', 'aberta', 0,
        '00000000-0000-0000-0000-0000000000a1');
insert into public.cortesias (id, tipo, justificativa, sessao_caixa_id, deposito_id)
values ('00000000-0000-0000-0000-0000000000c9', 'cortesia', 'teste', '00000000-0000-0000-0000-0000000000f3',
        '00000000-0000-0000-0000-0000000000a1');

-- ===== SEÇÃO: gravação direta =====
select pg_temp.como('caixa1', 'L1');
select pg_temp.esperar(pg_temp.afeta($$insert into public.caixa_movimentos (sessao_id, tipo, valor, deposito_id)
  values ('00000000-0000-0000-0000-0000000000f3', 'sangria', 1, '00000000-0000-0000-0000-0000000000a1')$$) = -1,
  'gravação direta: equipe não insere em caixa_movimentos');
select pg_temp.esperar(pg_temp.afeta($$update public.venda_itens set preco_unitario = 0$$) = -1,
  'gravação direta: equipe não altera venda_itens');
select pg_temp.esperar(pg_temp.afeta($$delete from public.cliente_lancamentos$$) = -1,
  'gravação direta: equipe não apaga cliente_lancamentos');
select pg_temp.esperar(pg_temp.erro($$update public.produtos set estoque_atual = 0
  where id = '00000000-0000-0000-0000-0000000000d3'$$) = 'Use Ajustar estoque.',
  'gravação direta: estoque_atual só muda por Ajustar estoque');
select pg_temp.esperar(pg_temp.afeta($$delete from public.cortesias$$) = -1,
  'gravação direta: equipe não apaga cortesias');
select pg_temp.como('postgres');

-- ===== SEÇÃO: Task 11 (0064), as outras travas =====
select pg_temp.como('caixa1', 'L1');
select public.venda_criar('entrega') as gd_ent \gset
select pg_temp.como('postgres');

-- Taxa calculada: só venda_gravar_taxa_calculada (o servidor) grava um valor; zerar continua livre
-- (endereço novo, pedido do app). Nem o dono grava um valor direto.
select pg_temp.esperar(pg_temp.erro(format('update public.vendas set taxa_entrega_calculada = 5 where id = %L', :'gd_ent'))
    = 'Você não tem permissão para isso.',
  'taxa calculada: update direto com valor é recusado (até como dono)');
select pg_temp.esperar(pg_temp.erro($$insert into public.vendas (tipo, status, taxa_entrega_calculada, deposito_id)
    values ('entrega', 'aberta', 5, '00000000-0000-0000-0000-0000000000a1')$$) = 'Você não tem permissão para isso.',
  'taxa calculada: insert direto com valor é recusado');
select public.venda_gravar_taxa_calculada(:'gd_ent', 6);
select pg_temp.esperar((select taxa_entrega_calculada = 6 from public.vendas where id = :'gd_ent'),
  'taxa calculada: venda_gravar_taxa_calculada continua gravando');
select pg_temp.esperar(pg_temp.erro(format('update public.vendas set taxa_entrega_calculada = null where id = %L', :'gd_ent')) is null,
  'taxa calculada: zerar continua livre');
select pg_temp.esperar(pg_temp.erro(format('update public.vendas set observacoes = %L where id = %L', 'x', :'gd_ent')) is null,
  'taxa calculada: mudar outra coluna da venda não esbarra na trava');

-- Entrega cancelada é final: não muda de status (nem como dono, nem pelo entregador).
update public.entregas set status = 'cancelada' where venda_id = '00000000-0000-0000-0000-000000000a11';
select pg_temp.esperar(pg_temp.erro($$update public.entregas set status = 'entregue'
    where venda_id = '00000000-0000-0000-0000-000000000a11'$$) = 'A entrega foi cancelada e não pode mudar de status.',
  'entrega: cancelada não vira entregue');
select pg_temp.esperar(pg_temp.erro($$update public.entregas set status = 'em_rota', saiu_em = now()
    where venda_id = '00000000-0000-0000-0000-000000000a11'$$) = 'A entrega foi cancelada e não pode mudar de status.',
  'entrega: cancelada não vira em_rota (nem por esse caminho até entregue)');
select pg_temp.esperar(pg_temp.erro($$update public.entregas set status = 'pendente'
    where venda_id = '00000000-0000-0000-0000-000000000a11'$$) = 'A entrega foi cancelada e não pode mudar de status.',
  'entrega: cancelada não volta a pendente');
select pg_temp.como('entregador1', 'L1');
-- Como entregador: o update recusa ou não alcança a linha; o efeito, se houvesse, ficaria.
do $$ begin
  update public.entregas set status = 'em_rota' where venda_id = '00000000-0000-0000-0000-000000000a11';
exception when others then null;
end $$;
select pg_temp.como('postgres');
select pg_temp.esperar((select status from public.entregas where venda_id = '00000000-0000-0000-0000-000000000a11') = 'cancelada',
  'entrega: entregador não tira a entrega de cancelada');
select pg_temp.esperar(pg_temp.erro($$update public.entregas set status = 'cancelada', updated_at = now()
    where venda_id = '00000000-0000-0000-0000-000000000a11'$$) is null,
  'entrega: cancelada continua aceitando update sem virar entregue');

-- Fiado: o cliente com lançamentos não é apagado (RESTRICT); o servidor pega o 23503 e desativa.
select pg_temp.esperar((select confdeltype = 'r' from pg_constraint where conname = 'cliente_lancamentos_cliente_id_fkey'),
  'fiado: cliente_lancamentos_cliente_id_fkey é RESTRICT');
insert into public.clientes (id, nome, deposito_id) values
  ('00000000-0000-0000-0000-00000000ce11', 'Cliente com crédito', '00000000-0000-0000-0000-0000000000a1');
insert into public.cliente_lancamentos (cliente_id, tipo, valor, descricao, deposito_id)
  values ('00000000-0000-0000-0000-00000000ce11', 'credito', 5, 'teste', '00000000-0000-0000-0000-0000000000a1');
select pg_temp.esperar(pg_temp.erro($$delete from public.clientes where id = '00000000-0000-0000-0000-00000000ce11'$$)
    like '%cliente_lancamentos_cliente_id_fkey%',
  'fiado: apagar cliente com lançamentos dá erro de FK (23503)');

-- Exclusão do operador (servidor, service_role): soltar created_by/vendedor_id/fechado_por continua.
set local role service_role;
select pg_temp.esperar(pg_temp.afeta($$update public.caixa_movimentos set created_by = null$$) >= 0,
  'servidor: service_role solta caixa_movimentos.created_by');
select pg_temp.esperar(pg_temp.afeta($$update public.estoque_movimentos set created_by = null$$) >= 0,
  'servidor: service_role solta estoque_movimentos.created_by');
select pg_temp.esperar(pg_temp.afeta($$update public.vendas set vendedor_id = null where vendedor_id = '00000000-0000-0000-0000-0000000000b1'$$) >= 1,
  'servidor: service_role solta vendas.vendedor_id');
select pg_temp.esperar(pg_temp.afeta($$update public.caixa_sessoes set fechado_por = null$$) >= 0,
  'servidor: service_role solta caixa_sessoes.fechado_por');
reset role;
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
