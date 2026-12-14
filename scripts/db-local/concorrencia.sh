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
# Os casos são acrescentados nas Tasks 4, 6 e 8.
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

limpar_abrir() {
  psql_db <<SQL
delete from public.caixa_sessoes where deposito_id = '$L1' and aberto_por = '$CAIXA1';
update public.caixa_sessoes set status = 'aberta', fechado_em = null where id = '$SESSAO_SEED';
SQL
}

# Dois "Abrir caixa" ao mesmo tempo (clique duplo, duas abas): só uma sessão aberta.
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
  echo "sessão A: $(tr '\n' ' ' <"$SAIDA_A")"
  echo "sessão B: $(tr '\n' ' ' <"$SAIDA_B")"
  rm -f "$SAIDA_A" "$SAIDA_B"
  limpar_abrir
}

# Duas finalizações da mesma venda (clique duplo, duas abas): só uma vale; a outra recebe a mensagem.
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
  psql_db <<SQL
update public.caixa_sessoes set status = 'aberta', fechado_em = null where id = '$SESSAO_SEED';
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
  if grep -q '"venda_id"' "$SAIDA_A"; then echo "ok: sessão A finalizou"; else
    echo "FALHOU: sessão A não finalizou" >&2; FALHAS=$((FALHAS + 1)); fi
  if grep -q 'Venda já finalizada ou cancelada.' "$SAIDA_B"; then echo "ok: sessão B recebeu a mensagem"; else
    echo "FALHOU: sessão B não recebeu 'Venda já finalizada ou cancelada.'" >&2; FALHAS=$((FALHAS + 1)); fi
  rm -f "$SAIDA_A" "$SAIDA_B"
  limpar_finalizar
}

CASOS=("$@")
if [ "${#CASOS[@]}" -eq 0 ]; then
  CASOS=(abrir finalizar)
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
