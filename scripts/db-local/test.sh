#!/usr/bin/env bash
# Roda arquivos SQL de teste no banco local, um por vez.
#
# Uso: bash scripts/db-local/test.sh [arquivo.sql ...]
#      (sem argumentos, roda todos os tests/*.sql)
#
# Cada arquivo roda com `psql -v ON_ERROR_STOP=1` dentro de BEGIN ... ROLLBACK,
# então nada fica gravado no banco. O psql roda dentro do contêiner do banco
# (o host não precisa ter psql); o arquivo entra por stdin. Sai com código != 0
# na primeira asserção que falhar.
set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONTAINER="supabase_db_entregas-local"

if [ "$#" -eq 0 ]; then
  set -- "$RAIZ"/tests/*.sql
fi

for arquivo in "$@"; do
  echo "== $arquivo"
  if ! { echo "begin;"; cat "$arquivo"; echo; echo "rollback;"; } \
      | docker exec -i "$CONTAINER" psql -U postgres -d postgres \
          -v ON_ERROR_STOP=1 -q -t -A -P pager=off; then
    echo "FALHOU: $arquivo" >&2
    exit 1
  fi
done
echo "Todos os testes passaram."
