#!/usr/bin/env bash
# Roda arquivos SQL de teste no banco local, um por vez.
#
# Uso: bash scripts/db-local/test.sh [arquivo.sql ...]
#      (sem argumentos, roda todos os tests/*.sql)
#
# Cada arquivo roda com `psql -v ON_ERROR_STOP=1` dentro de BEGIN ... ROLLBACK,
# então nada fica gravado no banco. O psql roda dentro do contêiner do banco
# (o host não precisa ter psql); o arquivo entra por stdin. As asserções
# acumulam falhas e o arquivo as lista no fim; sai com código != 0 se houver
# qualquer falha, erro de SQL ou arquivo inexistente.
set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONTAINER="supabase_db_entregas-local"

if [ "$#" -eq 0 ]; then
  set -- "$RAIZ"/tests/*.sql
fi

for arquivo in "$@"; do
  if [ ! -f "$arquivo" ]; then
    echo "Arquivo de teste não encontrado: $arquivo" >&2
    exit 1
  fi
  echo "== $arquivo"
  if ! { echo "begin;"; cat "$arquivo"; echo; echo "rollback;"; } \
      | docker exec -i "$CONTAINER" psql -U postgres -d postgres \
          -v ON_ERROR_STOP=1 -q -t -A -P pager=off; then
    echo "FALHOU: $arquivo" >&2
    exit 1
  fi
done
echo "Todos os testes passaram."
