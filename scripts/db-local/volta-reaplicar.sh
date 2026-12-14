#!/usr/bin/env bash
# Bloco 2: o script de volta seguido de uma nova aplicação não soma a taxa de serviço duas vezes.
#
# Uso: bash scripts/db-local/volta-reaplicar.sh
#
# Roda tudo numa transação só, desfeita no fim (nada fica gravado no banco local):
#   1. grava uma venda de mesa finalizada com o bloco no ar (total 22 = 20 + taxa 2, paga no pix);
#   2. roda docs/superpowers/runbooks/bloco2-voltar.sql (sem o BEGIN/COMMIT dele);
#   3. confere que a venda ficou em _bloco2_pos_voltar com o total 22;
#   4. aplica as migrações 0057 a 0064 de novo, em ordem;
#   5. confere que o total continua 22 e que o pagamento recriado pela 0059 vale 22.
# Precisa do banco local completo (bash scripts/db-local/reset.sh). Nada aqui toca o banco remoto.
set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONTAINER="supabase_db_entregas-local"
VOLTAR="$RAIZ/docs/superpowers/runbooks/bloco2-voltar.sql"
VENDA="00000000-0000-0000-0000-00000000fe01"
LOJA="00000000-0000-0000-0000-0000000000a1"

{
  echo "begin;"; echo "set client_min_messages = warning;"
  cat <<SQL
insert into public.vendas (id, tipo, status, subtotal, total, taxa_servico, forma_pagamento, finalizada_em, deposito_id)
  values ('$VENDA', 'mesa', 'finalizada', 20, 22, 2, 'pix', now(), '$LOJA');
insert into public.venda_pagamentos (venda_id, deposito_id, forma, valor) values ('$VENDA', '$LOJA', 'pix', 22);
SQL
  # O script de volta, sem o BEGIN; e o COMMIT; dele (a transação é a deste teste).
  sed -e '/^BEGIN;$/d' -e '/^COMMIT;$/d' "$VOLTAR"
  cat <<SQL
do \$t\$ begin
  if to_regclass('public.venda_pagamentos') is not null then raise exception 'a volta não tirou venda_pagamentos'; end if;
  if (select total from public.vendas where id = '$VENDA') <> 22 then raise exception 'a volta mudou o total da venda nova'; end if;
  if not exists (select 1 from public._bloco2_pos_voltar where venda_id = '$VENDA') then
    raise exception 'a venda nova não entrou em _bloco2_pos_voltar'; end if;
end \$t\$;
SQL
  for n in 0057 0058 0059 0060 0061 0062 0063 0064; do
    cat "$RAIZ"/drizzle/migrations/${n}_*.sql
    echo
  done
  cat <<SQL
do \$t\$ begin
  if (select total from public.vendas where id = '$VENDA') <> 22 then
    raise exception 'aplicar de novo somou a taxa outra vez: total %', (select total from public.vendas where id = '$VENDA'); end if;
  if (select sum(valor) from public.venda_pagamentos where venda_id = '$VENDA') <> 22 then
    raise exception 'o pagamento recriado não vale 22'; end if;
  if not exists (select 1 from public._bloco2_antes where tabela = 'vendas' and id = '$VENDA' and coluna = 'total_ja_com_taxa') then
    raise exception 'a 0059 não marcou a venda como já com taxa'; end if;
end \$t\$;
SQL
  echo "rollback;"
} | docker exec -i "$CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t -A -P pager=off > /dev/null
rc=$?
if [ "$rc" -ne 0 ]; then
  echo "FALHOU: volta e nova aplicação do Bloco 2" >&2
  exit 1
fi
echo "Volta e nova aplicação do Bloco 2: a taxa não foi somada duas vezes."
