#!/usr/bin/env bash
# Casos de concorrência do Bloco 2 (caixa, fiado e estoque), no banco local.
#
# Uso: bash scripts/db-local/concorrencia.sh [caso ...]
#      (sem argumentos, roda todos os casos)
#
# Cada caso:
#   1. grava dados com UUIDs fixos, apagando antes os restos de uma rodada anterior;
#   2. roda a sessão A (begin; <como persona>; select <função>; select pg_sleep(2); commit;)
#      em segundo plano;
#   3. espera 0,5 s e roda a sessão B (begin; <como persona>; select <função>; commit;);
#   4. confere o estado final com SQL e sai com código != 0 se não bater.
#
# Diferente do test.sh, aqui há COMMIT de verdade (duas sessões precisam se ver). Por isso cada
# caso limpa o que gravou no começo e no fim. Se algo travar no meio, rode
# `bash scripts/db-local/reset.sh`. Nada aqui toca o banco remoto.
# Os casos são acrescentados nas Tasks 4, 6, 8 e 9.
set -uo pipefail

CONTAINER="supabase_db_entregas-local"
L1="00000000-0000-0000-0000-0000000000a1"
CAIXA1="00000000-0000-0000-0000-0000000000b3"
SESSAO_SEED="00000000-0000-0000-0000-0000000000f1"

psql_db() {
  docker exec -i "$CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t -A -P pager=off "$@"
}

# Entra como a pessoa do seed (autenticada) numa transação já aberta. A loja ativa é gravada ANTES
# (ativar_loja, fora das sessões): um update do perfil dentro delas travaria a linha e faria a
# sessão B esperar a A por causa do perfil, escondendo a corrida que o caso quer provocar.
ativar_loja() { # ativar_loja <user_id> <loja_id>
  echo "update public.profiles set deposito_ativo_id = '$2' where id = '$1';" | psql_db
}
como() { # como <user_id>
  echo "select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated')::text, true);"
  echo "set local role authenticated;"
}

# Sessão A: roda a função, segura a transação 2 s e só então confirma.
sessao_a() { # sessao_a <persona_sql> <chamada>
  { echo "begin;"; echo "$1"; echo "select $2;"; echo "select pg_sleep(2);"; echo "commit;"; } | psql_db
}
# Sessão B: roda a função e confirma.
sessao_b() {
  { echo "begin;"; echo "$1"; echo "select $2;"; echo "commit;"; } | psql_db
}

# Roda A em segundo plano, B depois de 0,5 s; guarda as saídas em $SAIDA_A / $SAIDA_B.
rodar_duas() { # rodar_duas <persona_sql> <chamada>
  SAIDA_A="$(mktemp)"; SAIDA_B="$(mktemp)"
  sessao_a "$1" "$2" >"$SAIDA_A" 2>&1 &
  local pid=$!
  sleep 0.5
  sessao_b "$1" "$2" >"$SAIDA_B" 2>&1
  wait "$pid"
}

# Confere um valor de SQL contra o esperado.
conferir() { # conferir <rótulo> <esperado> <sql>
  local obtido
  obtido="$(echo "$3" | psql_db)"
  if [ "$obtido" = "$2" ]; then
    echo "ok: $1 ($obtido)"
  else
    echo "FALHOU: $1 (esperado $2, obtido ${obtido:-vazio})" >&2
    FALHAS=$((FALHAS + 1))
  fi
}

FALHAS=0

# Apaga as sessões de caixa que os casos criaram (abertas pelo caixa1 na L1) com tudo o que
# aponta para elas: movimentos (inclusive entrega_recebida), vendas e cortesias ligadas. Depois
# a sessão do seed volta a ser a única aberta da L1.
limpar_sessoes_caixa1() {
  psql_db <<SQL
create temp table _sessoes_caso as
  select id from public.caixa_sessoes where deposito_id = '$L1' and aberto_por = '$CAIXA1';
delete from public.caixa_movimentos where sessao_id in (select id from _sessoes_caso);
update public.vendas set sessao_caixa_id = null where sessao_caixa_id in (select id from _sessoes_caso);
update public.vendas set cancelada_sessao_id = null where cancelada_sessao_id in (select id from _sessoes_caso);
update public.cortesias set sessao_caixa_id = null where sessao_caixa_id in (select id from _sessoes_caso);
delete from public.caixa_autorizacoes where registro_id in (select id from _sessoes_caso);
delete from public.caixa_sessoes where id in (select id from _sessoes_caso);
update public.caixa_sessoes set status = 'aberta', fechado_em = null, fechado_por = null,
       valor_fechamento = null, valor_esperado = null, numero_dia = null, resumo = null
 where id = '$SESSAO_SEED';
SQL
}
limpar_abrir() { limpar_sessoes_caixa1; }

# Quantas sessões (A e B) tiveram sucesso e quantas receberam a mensagem; confere 1 e 1.
# <sucesso> e <mensagem> são padrões de grep da saída.
conferir_um_e_outro() { # conferir_um_e_outro <rótulo> <sucesso> <mensagem>
  local ok=0 msg=0 f
  for f in "$SAIDA_A" "$SAIDA_B"; do
    if grep -q -- "$2" "$f"; then ok=$((ok + 1)); fi
    if grep -q -- "$3" "$f"; then msg=$((msg + 1)); fi
  done
  if [ "$ok" = 1 ] && [ "$msg" = 1 ]; then
    echo "ok: $1 (uma sessão passou, a outra recebeu a mensagem)"
  else
    echo "FALHOU: $1 (sucessos: $ok, mensagens: $msg; esperado 1 e 1)" >&2
    FALHAS=$((FALHAS + 1))
  fi
}

# Dois "Abrir caixa" ao mesmo tempo (clique duplo, duas abas): só uma sessão aberta, e a outra
# recebe "Já existe caixa aberto neste estabelecimento.".
caso_abrir() {
  echo "== caso abrir"
  limpar_abrir
  # A sessão do seed é fechada para o caixa1 abrir o dele.
  psql_db <<SQL
update public.caixa_sessoes set status = 'fechada', fechado_em = now() where id = '$SESSAO_SEED';
SQL
  ativar_loja "$CAIXA1" "$L1"
  rodar_duas "$(como "$CAIXA1")" "public.abrir_caixa(100)"
  conferir "uma sessão aberta na L1" "1" \
    "select count(*) from public.caixa_sessoes where deposito_id = '$L1' and status = 'aberta';"
  conferir "a sessão aberta é do caixa1" "1" \
    "select count(*) from public.caixa_sessoes where deposito_id = '$L1' and status = 'aberta' and aberto_por = '$CAIXA1';"
  echo "sessão A: $(tr '\n' ' ' <"$SAIDA_A")"
  echo "sessão B: $(tr '\n' ' ' <"$SAIDA_B")"
  conferir_um_e_outro "abrir" '^[0-9a-f]\{8\}-' 'Já existe caixa aberto neste estabelecimento.'
  rm -f "$SAIDA_A" "$SAIDA_B"
  limpar_abrir
}

# Duas finalizações da mesma venda (clique duplo, duas abas): só uma vale; a outra recebe a mensagem.
# Não importa qual das duas sessões ganha. A sessão do seed volta ao estado de antes.
VENDA_FIN="00000000-0000-0000-0000-00000000c401"
PROD_FIN="00000000-0000-0000-0000-00000000c402"
limpar_finalizar() {
  psql_db <<SQL
delete from public.estoque_movimentos where venda_id = '$VENDA_FIN' or produto_id = '$PROD_FIN';
delete from public.caixa_movimentos where venda_id = '$VENDA_FIN';
delete from public.vendas where id = '$VENDA_FIN';
delete from public.produtos where id = '$PROD_FIN';
SQL
}

caso_finalizar() {
  echo "== caso finalizar"
  limpar_finalizar
  limpar_sessoes_caixa1
  psql_db <<SQL
insert into public.produtos (id, codigo, descricao, preco_venda, preco_custo, estoque_atual, deposito_id)
  values ('$PROD_FIN', 'CONCFIN', 'Cerveja', 8, 4, 50, '$L1');
insert into public.vendas (id, tipo, status, sessao_caixa_id, deposito_id)
  values ('$VENDA_FIN', 'balcao', 'aberta', '$SESSAO_SEED', '$L1');
insert into public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id)
  values ('$VENDA_FIN', '$PROD_FIN', 1, 8, '$L1');
SQL
  ativar_loja "$CAIXA1" "$L1"
  rodar_duas "$(como "$CAIXA1")" "public.finalizar_venda('$VENDA_FIN', '[{\"forma\":\"pix\",\"valor\":8}]'::jsonb)"
  conferir "um pagamento da venda" "1" \
    "select count(*) from public.venda_pagamentos where venda_id = '$VENDA_FIN';"
  conferir "um movimento de caixa da venda" "1" \
    "select count(*) from public.caixa_movimentos where venda_id = '$VENDA_FIN';"
  conferir "estoque baixado uma vez (49)" "49" \
    "select estoque_atual::int from public.produtos where id = '$PROD_FIN';"
  conferir "um movimento de estoque" "1" \
    "select count(*) from public.estoque_movimentos where venda_id = '$VENDA_FIN';"
  echo "sessão A: $(tr '\n' ' ' <"$SAIDA_A")"
  echo "sessão B: $(tr '\n' ' ' <"$SAIDA_B")"
  conferir_um_e_outro "finalizar" '"venda_id"' 'Venda já finalizada ou cancelada.'
  rm -f "$SAIDA_A" "$SAIDA_B"
  limpar_finalizar
  limpar_sessoes_caixa1
  conferir "a sessão do seed voltou a ser a única aberta da L1" "1" \
    "select count(*) from public.caixa_sessoes where deposito_id = '$L1' and status = 'aberta' and id = '$SESSAO_SEED';"
}

# Dois "Fechar" do mesmo caixa (clique duplo, duas abas): só um fecha; o outro recebe
# "Este caixa já está fechado." e o fechado_em é gravado uma vez só.
SESSAO_FECHAR="00000000-0000-0000-0000-00000000c601"
caso_fechar() {
  echo "== caso fechar"
  limpar_sessoes_caixa1
  psql_db <<SQL
update public.caixa_sessoes set status = 'fechada', fechado_em = now() where id = '$SESSAO_SEED';
insert into public.caixa_sessoes (id, aberto_por, status, valor_abertura, deposito_id)
  values ('$SESSAO_FECHAR', '$CAIXA1', 'aberta', 100, '$L1');
SQL
  ativar_loja "$CAIXA1" "$L1"
  local inicio
  inicio="$(echo "select clock_timestamp();" | psql_db)"
  rodar_duas "$(como "$CAIXA1")" "public.fechar_caixa('$SESSAO_FECHAR', 100)"
  echo "sessão A: $(tr '\n' ' ' <"$SAIDA_A")"
  echo "sessão B: $(tr '\n' ' ' <"$SAIDA_B")"
  conferir_um_e_outro "fechar" '"sessao_id"' 'Este caixa já está fechado.'
  conferir "o caixa ficou fechado" "fechada" \
    "select status from public.caixa_sessoes where id = '$SESSAO_FECHAR';"
  # O fechado_em gravado é o do fechamento que passou (o outro não regravou por cima).
  local vencedor
  vencedor="$(grep -h '"sessao_id"' "$SAIDA_A" "$SAIDA_B" | head -1)"
  conferir "fechado_em gravado uma vez (o do fechamento que passou)" "t" \
    "select fechado_em = ('$vencedor'::jsonb->>'fechado_em')::timestamptz and resumo = '$vencedor'::jsonb
       from public.caixa_sessoes where id = '$SESSAO_FECHAR';"
  conferir "uma mudança de status gravada na auditoria" "1" \
    "select count(*) from public.auditoria where entidade = 'caixa_sessoes' and registro_id = '$SESSAO_FECHAR'
        and acao = 'update' and created_at >= '$inicio' and detalhes->'antes'->>'status' = 'aberta' and detalhes->'depois'->>'status' = 'fechada';"
  rm -f "$SAIDA_A" "$SAIDA_B"
  limpar_sessoes_caixa1
}

# O mesmo pagamento de fiado enviado duas vezes (clique duplo, duas abas), com a mesma chave: um
# lançamento e um movimento só; uma sessão grava (repetido = false) e a outra recebe o mesmo
# lançamento com repetido = true. Usa a sessão do seed (aberta) da L1.
CLIENTE_FIADO="00000000-0000-0000-0000-00000000c801"
CHAVE_FIADO="00000000-0000-0000-0000-00000000c8a1"
limpar_fiado() {
  psql_db <<SQL
delete from public.caixa_movimentos where cliente_lancamento_id in
  (select id from public.cliente_lancamentos where cliente_id = '$CLIENTE_FIADO');
delete from public.cliente_lancamentos where cliente_id = '$CLIENTE_FIADO';
delete from public.clientes where id = '$CLIENTE_FIADO';
SQL
}

caso_fiado() {
  echo "== caso fiado"
  limpar_fiado
  limpar_sessoes_caixa1
  psql_db <<SQL
insert into public.clientes (id, nome, deposito_id, pode_comprar_fiado) values ('$CLIENTE_FIADO', 'Fiado Concorrência', '$L1', true);
insert into public.cliente_lancamentos (cliente_id, tipo, valor, forma_pagamento, deposito_id)
  values ('$CLIENTE_FIADO', 'debito', 50, 'fiado', '$L1');
SQL
  ativar_loja "$CAIXA1" "$L1"
  rodar_duas "$(como "$CAIXA1")" "public.registrar_pagamento_fiado('$CLIENTE_FIADO', 20, 'dinheiro', '$CHAVE_FIADO')"
  echo "sessão A: $(tr '\n' ' ' <"$SAIDA_A")"
  echo "sessão B: $(tr '\n' ' ' <"$SAIDA_B")"
  conferir "um lançamento com a chave" "1" \
    "select count(*) from public.cliente_lancamentos where chave = '$CHAVE_FIADO';"
  conferir "um movimento de caixa do pagamento" "1" \
    "select count(*) from public.caixa_movimentos m join public.cliente_lancamentos l on l.id = m.cliente_lancamento_id
      where l.cliente_id = '$CLIENTE_FIADO';"
  conferir "saldo baixou uma vez (30)" "30.00" \
    "select public.cliente_saldo_fiado('$CLIENTE_FIADO');"
  conferir_um_e_outro "fiado" '"repetido" *: *false' '"repetido" *: *true'
  rm -f "$SAIDA_A" "$SAIDA_B"
  limpar_fiado
  limpar_sessoes_caixa1
}

# O gerente cancela a mesma venda finalizada em duas sessões (clique duplo, duas abas): um
# conjunto de estornos só (caixa, pagamentos, estoque). A segunda espera a trava da venda, vê a
# venda já cancelada e devolve o id sem gravar nada. Usa a sessão do seed (aberta) da L1.
GERENTE1="00000000-0000-0000-0000-0000000000b2"
VENDA_CANC="00000000-0000-0000-0000-00000000c901"
PROD_CANC="00000000-0000-0000-0000-00000000c902"
limpar_cancelar() {
  psql_db <<SQL
delete from public.estoque_movimentos where venda_id = '$VENDA_CANC' or produto_id = '$PROD_CANC';
delete from public.caixa_movimentos where venda_id = '$VENDA_CANC';
delete from public.caixa_auditoria where registro_id = '$VENDA_CANC';
delete from public.vendas where id = '$VENDA_CANC';
delete from public.produtos where id = '$PROD_CANC';
SQL
}

caso_cancelar() {
  echo "== caso cancelar"
  limpar_cancelar
  limpar_sessoes_caixa1
  psql_db <<SQL
insert into public.produtos (id, codigo, descricao, preco_venda, preco_custo, estoque_atual, deposito_id)
  values ('$PROD_CANC', 'CONCCAN', 'Cerveja', 8, 4, 50, '$L1');
insert into public.vendas (id, tipo, status, sessao_caixa_id, deposito_id)
  values ('$VENDA_CANC', 'balcao', 'aberta', '$SESSAO_SEED', '$L1');
insert into public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id)
  values ('$VENDA_CANC', '$PROD_CANC', 1, 8, '$L1');
SQL
  ativar_loja "$CAIXA1" "$L1"
  ativar_loja "$GERENTE1" "$L1"
  { echo "begin;"; como "$CAIXA1";
    echo "select public.finalizar_venda('$VENDA_CANC', '[{\"forma\":\"pix\",\"valor\":4},{\"forma\":\"dinheiro\",\"valor\":4}]'::jsonb);";
    echo "commit;"; } | psql_db >/dev/null
  rodar_duas "$(como "$GERENTE1")" "public.cancelar_venda('$VENDA_CANC', 'clique duplo')"
  echo "sessão A: $(tr '\n' ' ' <"$SAIDA_A")"
  echo "sessão B: $(tr '\n' ' ' <"$SAIDA_B")"
  conferir "a venda ficou cancelada" "cancelada" \
    "select status from public.vendas where id = '$VENDA_CANC';"
  conferir "um estorno por pagamento (2)" "2" \
    "select count(*) from public.caixa_movimentos where venda_id = '$VENDA_CANC' and tipo = 'estorno';"
  conferir "os 2 pagamentos estornados" "2" \
    "select count(*) from public.venda_pagamentos where venda_id = '$VENDA_CANC' and estornado_em is not null;"
  conferir "estoque devolvido uma vez (50)" "50" \
    "select estoque_atual::int from public.produtos where id = '$PROD_CANC';"
  conferir "um movimento de estoque de cancelamento" "1" \
    "select count(*) from public.estoque_movimentos where venda_id = '$VENDA_CANC' and motivo = 'cancelamento';"
  conferir "uma auditoria de cancelamento" "1" \
    "select count(*) from public.caixa_auditoria where registro_id = '$VENDA_CANC' and acao = 'cancelar';"
  local ok=0 f
  for f in "$SAIDA_A" "$SAIDA_B"; do
    if grep -q -- "$VENDA_CANC" "$f"; then ok=$((ok + 1)); fi
  done
  if [ "$ok" = 2 ]; then
    echo "ok: cancelar (as duas sessões devolveram o id; a segunda não gravou nada)"
  else
    echo "FALHOU: cancelar (sessões que devolveram o id: $ok; esperado 2)" >&2
    FALHAS=$((FALHAS + 1))
  fi
  rm -f "$SAIDA_A" "$SAIDA_B"
  limpar_cancelar
  limpar_sessoes_caixa1
}

# O entregador conclui a entrega (o gatilho trava entrega → caixa → FK da venda e grava o
# entrega_recebida) enquanto o gerente cancela a venda (venda FOR NO KEY UPDATE → entrega → caixa).
# Sem deadlock: o cancelamento espera a entrega, vê o dinheiro já recebido e o estorno sai da gaveta.
VENDA_ENT="00000000-0000-0000-0000-00000000ca01"
PROD_ENT="00000000-0000-0000-0000-00000000ca02"
limpar_entregue_cancelar() {
  psql_db <<SQL
delete from public.estoque_movimentos where venda_id = '$VENDA_ENT' or produto_id = '$PROD_ENT';
delete from public.caixa_movimentos where venda_id = '$VENDA_ENT';
delete from public.caixa_auditoria where registro_id = '$VENDA_ENT';
delete from public.entregas where venda_id = '$VENDA_ENT';
delete from public.vendas where id = '$VENDA_ENT';
delete from public.produtos where id = '$PROD_ENT';
SQL
}

caso_entregue_cancelar() {
  echo "== caso entregue_cancelar"
  limpar_entregue_cancelar
  limpar_sessoes_caixa1
  psql_db <<SQL
insert into public.produtos (id, codigo, descricao, preco_venda, preco_custo, estoque_atual, deposito_id)
  values ('$PROD_ENT', 'CONCENT', 'Cerveja', 8, 4, 50, '$L1');
insert into public.vendas (id, tipo, status, sessao_caixa_id, deposito_id)
  values ('$VENDA_ENT', 'entrega', 'aberta', '$SESSAO_SEED', '$L1');
insert into public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id)
  values ('$VENDA_ENT', '$PROD_ENT', 1, 8, '$L1');
insert into public.entregas (venda_id, destinatario, status, deposito_id)
  values ('$VENDA_ENT', 'Fulano', 'em_rota', '$L1');
select public.venda_gravar_taxa_calculada('$VENDA_ENT', 0);
SQL
  ativar_loja "$CAIXA1" "$L1"
  ativar_loja "$GERENTE1" "$L1"
  { echo "begin;"; como "$CAIXA1";
    echo "select public.finalizar_venda('$VENDA_ENT', '[{\"forma\":\"dinheiro\",\"valor\":8}]'::jsonb);";
    echo "commit;"; } | psql_db >/dev/null
  SAIDA_A="$(mktemp)"; SAIDA_B="$(mktemp)"
  { echo "begin;";
    echo "update public.entregas set status = 'entregue', entregue_em = now() where venda_id = '$VENDA_ENT';";
    echo "select pg_sleep(2);"; echo "commit;"; } | psql_db >"$SAIDA_A" 2>&1 &
  local pid=$!
  sleep 0.5
  sessao_b "$(como "$GERENTE1")" "public.cancelar_venda('$VENDA_ENT', 'cliente devolveu')" >"$SAIDA_B" 2>&1
  wait "$pid"
  echo "sessão A (entregador): $(tr '\n' ' ' <"$SAIDA_A")"
  echo "sessão B (gerente): $(tr '\n' ' ' <"$SAIDA_B")"
  conferir "sem deadlock nem erro nas duas sessões" "0" \
    "select $(cat "$SAIDA_A" "$SAIDA_B" | grep -c -E 'ERROR|deadlock');"
  conferir "a venda ficou cancelada" "cancelada" \
    "select status from public.vendas where id = '$VENDA_ENT';"
  conferir "a entrega ficou cancelada" "cancelada" \
    "select status from public.entregas where venda_id = '$VENDA_ENT';"
  conferir "um entrega_recebida" "1" \
    "select count(*) from public.caixa_movimentos where venda_id = '$VENDA_ENT' and tipo = 'entrega_recebida';"
  conferir "um estorno fora da rua (sai da gaveta)" "1" \
    "select count(*) from public.caixa_movimentos where venda_id = '$VENDA_ENT' and tipo = 'estorno' and not na_rua;"
  rm -f "$SAIDA_A" "$SAIDA_B"
  limpar_entregue_cancelar
  limpar_sessoes_caixa1
}

# Entrega de OUTRA venda da mesma loja: o gatilho da fila de avisos (0036) toma a trava global
# 87321451 em todo UPDATE de entregas.status, antes do caixa. O entregador conclui a venda X
# (entrega X → aviso → caixa) enquanto o gerente cancela a venda Y (venda Y → entrega Y → aviso
# → caixa). Roda nas duas ordens (o entregador segurando a transação, depois o gerente).
VENDA_X="00000000-0000-0000-0000-00000000ca11"
VENDA_Y="00000000-0000-0000-0000-00000000ca12"
PROD_XY="00000000-0000-0000-0000-00000000ca13"
limpar_entregue_outra() {
  psql_db <<SQL
delete from public.estoque_movimentos where venda_id in ('$VENDA_X', '$VENDA_Y') or produto_id = '$PROD_XY';
delete from public.caixa_movimentos where venda_id in ('$VENDA_X', '$VENDA_Y');
delete from public.caixa_auditoria where registro_id in ('$VENDA_X', '$VENDA_Y');
delete from public.entregas where venda_id in ('$VENDA_X', '$VENDA_Y');
delete from public.vendas where id in ('$VENDA_X', '$VENDA_Y');
delete from public.produtos where id = '$PROD_XY';
SQL
}
preparar_entregue_outra() {
  limpar_entregue_outra
  limpar_sessoes_caixa1
  psql_db <<SQL
insert into public.produtos (id, codigo, descricao, preco_venda, preco_custo, estoque_atual, deposito_id)
  values ('$PROD_XY', 'CONCXY', 'Cerveja', 8, 4, 50, '$L1');
insert into public.vendas (id, tipo, status, sessao_caixa_id, deposito_id) values
  ('$VENDA_X', 'entrega', 'aberta', '$SESSAO_SEED', '$L1'),
  ('$VENDA_Y', 'entrega', 'aberta', '$SESSAO_SEED', '$L1');
insert into public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id) values
  ('$VENDA_X', '$PROD_XY', 1, 8, '$L1'), ('$VENDA_Y', '$PROD_XY', 1, 8, '$L1');
insert into public.entregas (venda_id, destinatario, status, deposito_id) values
  ('$VENDA_X', 'Fulano', 'em_rota', '$L1'), ('$VENDA_Y', 'Beltrano', 'em_rota', '$L1');
select public.venda_gravar_taxa_calculada('$VENDA_X', 0);
select public.venda_gravar_taxa_calculada('$VENDA_Y', 0);
SQL
  ativar_loja "$CAIXA1" "$L1"
  ativar_loja "$GERENTE1" "$L1"
  { echo "begin;"; como "$CAIXA1";
    echo "select public.finalizar_venda('$VENDA_X', '[{\"forma\":\"dinheiro\",\"valor\":8}]'::jsonb);";
    echo "select public.finalizar_venda('$VENDA_Y', '[{\"forma\":\"dinheiro\",\"valor\":8}]'::jsonb);";
    echo "commit;"; } | psql_db >/dev/null
}
conferir_entregue_outra() { # conferir_entregue_outra <ordem>
  echo "sessão A: $(tr '\n' ' ' <"$SAIDA_A")"
  echo "sessão B: $(tr '\n' ' ' <"$SAIDA_B")"
  conferir "$1: sem deadlock nem erro nas duas sessões" "0" \
    "select $(cat "$SAIDA_A" "$SAIDA_B" | grep -c -E 'ERROR|deadlock');"
  conferir "$1: X entregue com um entrega_recebida" "entregue 1" \
    "select (select status from public.entregas where venda_id = '$VENDA_X') || ' ' || (select count(*) from public.caixa_movimentos where venda_id = '$VENDA_X' and tipo = 'entrega_recebida');"
  conferir "$1: Y cancelada, entrega cancelada, um estorno na rua" "cancelada cancelada 1" \
    "select (select status from public.vendas where id = '$VENDA_Y') || ' ' || (select status from public.entregas where venda_id = '$VENDA_Y') || ' ' || (select count(*) from public.caixa_movimentos where venda_id = '$VENDA_Y' and tipo = 'estorno' and na_rua);"
  rm -f "$SAIDA_A" "$SAIDA_B"
}
caso_entregue_outra() {
  echo "== caso entregue_outra"
  local pid
  # 1) O entregador primeiro (segura 2 s); o gerente cancela a outra venda no meio.
  preparar_entregue_outra
  SAIDA_A="$(mktemp)"; SAIDA_B="$(mktemp)"
  { echo "begin;";
    echo "update public.entregas set status = 'entregue', entregue_em = now() where venda_id = '$VENDA_X';";
    echo "select pg_sleep(2);"; echo "commit;"; } | psql_db >"$SAIDA_A" 2>&1 &
  pid=$!
  sleep 0.5
  sessao_b "$(como "$GERENTE1")" "public.cancelar_venda('$VENDA_Y', 'cliente desistiu')" >"$SAIDA_B" 2>&1
  wait "$pid"
  conferir_entregue_outra "entregador primeiro"
  # 2) O gerente primeiro (segura 2 s); o entregador conclui a outra venda no meio.
  preparar_entregue_outra
  SAIDA_A="$(mktemp)"; SAIDA_B="$(mktemp)"
  sessao_a "$(como "$GERENTE1")" "public.cancelar_venda('$VENDA_Y', 'cliente desistiu')" >"$SAIDA_A" 2>&1 &
  pid=$!
  sleep 0.5
  { echo "begin;";
    echo "update public.entregas set status = 'entregue', entregue_em = now() where venda_id = '$VENDA_X';";
    echo "commit;"; } | psql_db >"$SAIDA_B" 2>&1
  wait "$pid"
  conferir_entregue_outra "gerente primeiro"
  limpar_entregue_outra
  limpar_sessoes_caixa1
}

# Duas vendas no fiado para o mesmo cliente ao mesmo tempo (dois caixas): cada uma cabe sozinha no
# limite (30 de 50), as duas juntas não (60). Sem a trava do cliente, as duas leriam o saldo 0 e
# passariam sem código. Com a trava, a segunda espera a primeira, lê o saldo 30 e pede o gerente.
CLIENTE_LIM="00000000-0000-0000-0000-00000000cb01"
VENDA_LA="00000000-0000-0000-0000-00000000cb02"
VENDA_LB="00000000-0000-0000-0000-00000000cb03"
PROD_LIM="00000000-0000-0000-0000-00000000cb04"
limpar_fiado_limite() {
  psql_db <<SQL
delete from public.estoque_movimentos where venda_id in ('$VENDA_LA', '$VENDA_LB') or produto_id = '$PROD_LIM';
delete from public.caixa_movimentos where venda_id in ('$VENDA_LA', '$VENDA_LB');
delete from public.cliente_lancamentos where cliente_id = '$CLIENTE_LIM';
delete from public.vendas where id in ('$VENDA_LA', '$VENDA_LB');
delete from public.produtos where id = '$PROD_LIM';
delete from public.clientes where id = '$CLIENTE_LIM';
SQL
}

caso_fiado_limite() {
  echo "== caso fiado_limite"
  limpar_fiado_limite
  limpar_sessoes_caixa1
  psql_db <<SQL
insert into public.clientes (id, nome, deposito_id, pode_comprar_fiado, limite_fiado)
  values ('$CLIENTE_LIM', 'Limite Concorrência', '$L1', true, 50);
insert into public.produtos (id, codigo, descricao, preco_venda, preco_custo, estoque_atual, deposito_id)
  values ('$PROD_LIM', 'CONCLIM', 'Cerveja', 30, 10, 50, '$L1');
insert into public.vendas (id, tipo, status, sessao_caixa_id, cliente_id, deposito_id) values
  ('$VENDA_LA', 'balcao', 'aberta', '$SESSAO_SEED', '$CLIENTE_LIM', '$L1'),
  ('$VENDA_LB', 'balcao', 'aberta', '$SESSAO_SEED', '$CLIENTE_LIM', '$L1');
insert into public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id) values
  ('$VENDA_LA', '$PROD_LIM', 1, 30, '$L1'), ('$VENDA_LB', '$PROD_LIM', 1, 30, '$L1');
SQL
  ativar_loja "$CAIXA1" "$L1"
  SAIDA_A="$(mktemp)"; SAIDA_B="$(mktemp)"
  sessao_a "$(como "$CAIXA1")" "public.finalizar_venda('$VENDA_LA', '[{\"forma\":\"fiado\",\"valor\":30}]'::jsonb)" >"$SAIDA_A" 2>&1 &
  local pid=$!
  sleep 0.5
  sessao_b "$(como "$CAIXA1")" "public.finalizar_venda('$VENDA_LB', '[{\"forma\":\"fiado\",\"valor\":30}]'::jsonb)" >"$SAIDA_B" 2>&1
  wait "$pid"
  echo "sessão A: $(tr '\n' ' ' <"$SAIDA_A")"
  echo "sessão B: $(tr '\n' ' ' <"$SAIDA_B")"
  conferir_um_e_outro "fiado_limite" '"venda_id"' 'Esta operação precisa de autorização do gerente: Fiado acima do limite.'
  conferir "um débito de fiado só (saldo 30)" "30.00" \
    "select public.cliente_saldo_fiado('$CLIENTE_LIM');"
  rm -f "$SAIDA_A" "$SAIDA_B"
  limpar_fiado_limite
  limpar_sessoes_caixa1
}

# Dois "Enviar para a cozinha" da mesma venda (clique duplo, dois aparelhos): só um separa a
# linha (e imprime); o outro recebe [] e não imprime. Hambúrguer (Lanches, vai para a cozinha) do seed do Bloco 3.
VENDA_COZ="00000000-0000-0000-0000-00000000c901"
PROD_COZ="00000000-0000-0000-0000-b30000000003"
limpar_cozinha() {
  psql_db <<SQL
delete from public.vendas where id = '$VENDA_COZ';
SQL
}
caso_cozinha() {
  echo "== caso cozinha"
  limpar_cozinha
  psql_db <<SQL
update public.empresa_config set comanda_cozinha = true where deposito_id = '$L1';
insert into public.vendas (id, tipo, status, sessao_caixa_id, deposito_id)
  values ('$VENDA_COZ', 'balcao', 'aberta', '$SESSAO_SEED', '$L1');
insert into public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id)
  values ('$VENDA_COZ', '$PROD_COZ', 2, 27.90, '$L1');
SQL
  ativar_loja "$CAIXA1" "$L1"
  rodar_duas "$(como "$CAIXA1")" "public.venda_itens_cozinha_marcar('$VENDA_COZ')"
  echo "sessão A: $(tr '\n' ' ' <"$SAIDA_A")"
  echo "sessão B: $(tr '\n' ' ' <"$SAIDA_B")"
  conferir_um_e_outro "cozinha" '"quantidade": 2' '^\[\]$'
  conferir "a linha ficou com cozinha_qtd = 2" "2" \
    "select cozinha_qtd::int from public.venda_itens where venda_id = '$VENDA_COZ';"
  rm -f "$SAIDA_A" "$SAIDA_B"
  limpar_cozinha
}

CASOS=("$@")
if [ "${#CASOS[@]}" -eq 0 ]; then
  CASOS=(abrir finalizar fechar fiado cancelar entregue_cancelar entregue_outra fiado_limite cozinha)
fi

for c in "${CASOS[@]}"; do
  if ! declare -F "caso_$c" >/dev/null; then
    echo "Caso desconhecido: $c" >&2
    exit 2
  fi
  "caso_$c"
done

if [ "$FALHAS" -gt 0 ]; then
  echo "$FALHAS conferência(s) falharam." >&2
  exit 1
fi
echo "Todos os casos passaram."
