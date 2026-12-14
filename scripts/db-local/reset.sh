#!/usr/bin/env bash
# Recria o banco local (Supabase no Docker) com todas as migrações e o seed.
#
# Uso: bash scripts/db-local/reset.sh
#
# Requisitos: Docker em execução e Node (o CLI roda com `npx supabase@2`).
# Nada aqui toca o banco remoto do Lovable nem lê chaves do .env.
#
# Ordem das migrações: primeiro supabase/migrations (legado, com timestamp),
# depois drizzle/migrations/NNNN_*.sql, copiadas como 2026102000NNNN_<nome>.sql
# para ficarem depois das antigas e na ordem NNNN. As migrações originais
# nunca são editadas; qualquer ajuste necessário vai nos pré-passos abaixo.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LOCAL="$RAIZ/scripts/db-local"
DESTINO="$LOCAL/supabase/migrations"
CONTAINER="supabase_db_entregas-local"   # supabase_db_<project_id>

# 1) Recria a pasta de migrações do banco local.
rm -rf "$DESTINO"
mkdir -p "$DESTINO"
cp "$RAIZ"/supabase/migrations/*.sql "$DESTINO"/

# 2) Migrações do drizzle, depois das antigas e na ordem NNNN.
for f in "$RAIZ"/drizzle/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  base="$(basename "$f")"
  num="${base%%_*}"
  nome="${base#*_}"
  cp "$f" "$DESTINO/2026102000${num}_${nome}"
done

# 3) Sobe o banco local e recria do zero com as migrações.
#    O CLI roda dentro de scripts/db-local para que seus arquivos temporários
#    (.temp) fiquem aí e não na pasta supabase/ do Lovable.
cd "$LOCAL"
npx supabase@2 start --workdir "$LOCAL"
# --no-seed: o seed é aplicado no passo 5, com psql.
npx supabase@2 db reset --workdir "$LOCAL" --no-seed

# 4) Pré-passos (somente se alguma migração antiga exigir algo num banco vazio).
#    Nenhum necessário até agora. Se surgir, aplicar aqui com psql_local e
#    comentar o motivo, sem editar a migração.

# 5) Aplica o seed. O psql roda dentro do contêiner do banco (o host não precisa
#    ter psql). A URL equivalente fica em `npx supabase@2 status -o env` (DB_URL).
docker exec -i "$CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q \
  < "$LOCAL/seed.sql"

# 6) Seed do Bloco 2: só se as funções do bloco já existem (as migrações dele foram aplicadas).
if [ "$(docker exec -i "$CONTAINER" psql -U postgres -d postgres -tA \
        -c "select to_regproc('public.bloco2_migrar_pagamentos') is not null")" = "t" ]; then
  docker exec -i "$CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q \
    < "$LOCAL/seed-bloco2.sql"
  echo "Seed do Bloco 2 aplicado."
fi

# 7) Seed do Bloco 3: só se as tabelas de opções já existem (a 0066 foi aplicada).
if [ "$(docker exec -i "$CONTAINER" psql -U postgres -d postgres -tA \
        -c "select to_regclass('public.opcao_grupos') is not null")" = "t" ]; then
  docker exec -i "$CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q \
    < "$LOCAL/seed-bloco3.sql"
  echo "Seed do Bloco 3 aplicado."
fi

echo "Banco local pronto (seed aplicado)."
