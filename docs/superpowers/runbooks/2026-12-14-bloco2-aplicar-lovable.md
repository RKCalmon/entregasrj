# Bloco 2 — aplicar no Lovable (2026-12-14)

Passo a passo para levar o Bloco 2 (caixa, fiado e estoque) ao banco do Lovable Cloud e depois à `main`.

**Só comece com o OK do Ryan.** Isso muda o banco que o app publicado usa, e esse banco é compartilhado com o pai dele. Nenhum passo deste roteiro foi executado ainda.

Arquivos usados (todos em `docs/superpowers/runbooks/`):

- `bloco2-conferir-dados.sql`: só leitura. Confere, linha por linha, os dados que as migrações recusariam ou mudariam. Cada linha diz quando parar.
- `bloco1-exportar-estado.sql`: o export do Bloco 1, reaproveitado sem mudança. Só leitura.
- `bloco2-estado-local-antes.csv`: o resultado desse export no banco local recriado até a `0056`, mais a `0065` (cor da loja, do Bloco 4, que já está na `main` e no Lovable). É a referência do "antes".
- `bloco2-voltar.sql`: desfaz as migrações `0057` a `0064` (ver "Se der problema").

As migrações do bloco são oito, em `drizzle/migrations/`: `0057_autorizacao_gerente`, `0058_venda_aberta`, `0059_pagamento_dividido`, `0060_caixa_fechamento`, `0061_fiado`, `0062_desfazer_venda`, `0063_estoque` e `0064_somente_leitura` (a equipe passa a só ler as tabelas de dinheiro e estoque).

Onde fica o SQL editor: no Lovable, **Database → Manage**. Todo SQL abaixo é para colar lá, a menos que o passo diga PowerShell.

**Os CSVs baixados do SQL editor do Lovable vêm separados por ponto e vírgula (`;`)**, e não por vírgula. Por isso todo comando de comparação abaixo lê o arquivo do Lovable com `Import-Csv -Delimiter ';'`. O `bloco2-estado-local-antes.csv` do repositório é separado por vírgula e é lido sem `-Delimiter`. Foi assim também no Bloco 1.

## Parte 0 — no seu computador

### 0.1 O Bloco 1 está aplicado e juntado, e a `main` não trouxe migração nova

No PowerShell:

```powershell
cd "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
git fetch origin
git merge-base --is-ancestor 6ad4836 origin/main; if ($?) { 'Bloco 1 está na main.' } else { 'PARE: o Bloco 1 não está na main.' }
git log --oneline caixa-fiado-estoque..origin/main
git diff --stat caixa-fiado-estoque...origin/main -- drizzle/migrations
```

- **Bloco 1:** a primeira linha tem que dizer `Bloco 1 está na main.` (o merge `6ad4836`). Se disser `PARE`, pare: o Bloco 2 só vai depois do Bloco 1.
- **Commits na `main` que o branch não tem.** Em 14/12/2026 eram 16: o merge do Bloco 1 (`6ad4836`), a regeneração dos tipos pelo Lovable (`339c038 Work in progress`) e o Bloco 4, fase 1 (de `31143d2` a `c80fd86`).
- **Migrações:** em 14/12/2026 a única migração na `main` que o branch não tinha era a `0065_cor_da_loja` (Bloco 4), já aplicada no Lovable. Ela vem depois das do bloco (`0057` a `0064`) e não precisa de renumeração.
  - Se aparecer outra migração nova com número entre `0057` e `0064`, **pare**: as do bloco precisam ser renumeradas. Peça isso ao Claude. Ao renumerar, mudam também os `when` do `meta/_journal.json` (`1797191000000` a `1797191700000`), que aparecem na trava 3 e no registro do B1, no A0, no D1 e no passo 13 de `bloco2-voltar.sql`, os hashes do B1 e as contagens de linhas.
  - Se aparecer outra migração depois da `0065`, mande a lista ao Claude antes de seguir: a trava 3 do B1 só aceita a `0065` depois da `0056`.

### 0.2 Trazer a `main` para o branch

O branch do bloco precisa ter tudo o que já está na `main` antes do merge da parte D. Peça ao Claude, que faz isto e confere:

```powershell
git switch caixa-fiado-estoque
git merge origin/main
export PATH="$HOME/.bun/bin:$PATH"   # (no Git Bash)
bun test
bunx tsc --noEmit
bash scripts/db-local/reset.sh
bash scripts/db-local/test.sh tests/acessos.sql tests/caixa-fiado-estoque.sql tests/caixa-fiado-estoque-gravacao-direta.sql tests/cor-loja.sql
```

- O `meta/_journal.json` vai dar conflito (as duas pontas acrescentaram entradas no fim). Fica na ordem `0056`, `0057` … `0064`, `0065`.
- Se o merge der outro conflito ou algum teste falhar, pare e chame o Claude.
- **Os hashes do B1 não mudam com o merge** (os oito arquivos do bloco não mudam). Se mudarem, o Claude atualiza o B1.

### 0.3 Não publicar o build local

A pasta `.output` (build local) tem as chaves do banco local embutidas. Ela está no `.gitignore` e nunca deve ser publicada nem copiada para lugar nenhum. O Lovable faz o próprio build a partir do repositório.

### 0.4 Ficar no branch do bloco

```powershell
git switch caixa-fiado-estoque
git status
```

Esperado: `On branch caixa-fiado-estoque`, sem arquivos alterados (as pastas `.claude/` e `.superpowers/` podem aparecer como não rastreadas).

## Parte A — conferir o banco do Lovable

Tudo na parte A é só leitura.

### A0. O Bloco 1 está lá e o Bloco 2 ainda não

Cole e rode:

```sql
select 'versão do Postgres' as item, version() as valor
union all select 'super_admins existe (Bloco 1)', (to_regclass('public.super_admins') is not null)::text
union all select 'Masters', (select count(*) from public.super_admins)::text
union all select 'cor_destaque existe (0065)', exists (select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'empresa_config' and column_name = 'cor_destaque')::text
union all select 'venda_pagamentos existe', (to_regclass('public.venda_pagamentos') is not null)::text
union all select '_bloco2_antes existe', (to_regclass('public._bloco2_antes') is not null)::text
union all select 'função caixa_resumo existe', exists (select 1 from pg_proc
            where pronamespace = 'public'::regnamespace and proname = 'caixa_resumo')::text
union all select 'função venda_criar existe', exists (select 1 from pg_proc
            where pronamespace = 'public'::regnamespace and proname = 'venda_criar')::text
union all select 'histórico do drizzle',
  case when to_regclass('drizzle.__drizzle_migrations') is null then 'não existe'
  else query_to_xml('select count(*) as total, max(created_at) as ultima,
                            max(created_at) filter (where created_at < 1797191000000) as ultima_ate_0056,
                            count(*) filter (where created_at between 1797191000000 and 1797191700000) as do_bloco2,
                            count(*) filter (where created_at = 1797192500000) as da_0065
                       from drizzle.__drizzle_migrations', false, true, '')::text end;
```

Esperado:

- `super_admins existe (Bloco 1)` = `true`, e `Masters` = `2` (o seu e o do Roberto, desde o Bloco 1);
- `cor_destaque existe (0065)` = `true`;
- as quatro linhas do Bloco 2 (`venda_pagamentos`, `_bloco2_antes`, `caixa_resumo`, `venda_criar`) com `false`;
- **histórico do drizzle**: `ultima_ate_0056` = `1797190700000` (a `0056`) e `do_bloco2` = `0`. `da_0065` pode ser `0` ou `1`, conforme a `0065` tenha sido registrada no histórico ou não.

**Pare** se o Bloco 1 não estiver lá, se alguma linha do Bloco 2 vier `true`, se `do_bloco2` passar de `0` ou se `ultima_ate_0056` for outro número. Mande o resultado ao Claude.

**Anote o `total` do histórico do drizzle**: o passo D1 confere que ele cresceu exatamente 8.

### A1. Conferir os dados (`bloco2-conferir-dados.sql`)

Abra `docs/superpowers/runbooks/bloco2-conferir-dados.sql`, copie o arquivo inteiro, cole no SQL editor e rode. Sai uma tabela com uma linha por conferência. A coluna `situacao` diz `OK`, `PARE` ou `INFO`; `pare_se` diz a condição por extenso; `detalhe` dá até 20 exemplos (loja e número da venda).

Siga só com todas as linhas `OK` ou `INFO`. Para cada `PARE`:

| ordem | O que é | O que fazer |
|---|---|---|
| 0 | Bloco 1 não aplicado, Bloco 2 já existe, ou nenhum Master | Pare e mande ao Claude (é o A0 de novo). |
| 1 | Venda finalizada com total zero ou negativo. A `0059` grava um pagamento com o total, e pagamento zero é recusado. | Mande a lista ao Claude. O banco já tem uma regra contra isso desde antes; se aparecer, é dado mexido à mão. |
| 2 | Venda finalizada com forma de pagamento fora de dinheiro, pix, débito, crédito e fiado (ou vazia). A `0059` para com "Forma de pagamento desconhecida". | Mande o `detalhe` ao Claude, que diz a forma certa de cada uma. Não corrija sozinho. |
| 3 | Lançamento de fiado com forma fora da lista. A `0061` para. | Igual ao item 2. |
| 4 | Loja com mais de um caixa aberto. A `0060` para (passa a valer um caixa aberto por loja). | Feche no app os caixas a mais. Feche todos no B0 de qualquer jeito. |
| 5 | Entrega em dinheiro, de venda finalizada, que não está "entregue" (pendente, em rota ou cancelada). A `0059` grava esse dinheiro como "na rua com o entregador", fora do esperado na gaveta. Se a entrega for marcada como entregue só depois do bloco, o dinheiro entra no caixa que estiver aberto como "dinheiro de entrega de caixa anterior", mesmo que o entregador já o tenha devolvido há dias. | Para cada venda do `detalhe`, no app atual: se o dinheiro já voltou, marque a entrega como **entregue**; se a entrega não aconteceu, **cancele a venda**. Rode o A1 de novo até vir `0`. |
| 6 | Venda finalizada sem o lançamento que o cancelamento novo estorna: sem movimento de caixa (o app antigo não gravava movimento quando não havia caixa aberto) ou, no fiado, sem o débito do cliente. Depois da `0062` essas vendas **não podem ser canceladas** ("O movimento de caixa da venda #N não foi encontrado para estornar."). | Mostre a lista ao Ryan. Toda venda que ainda possa precisar de cancelamento tem que ser cancelada agora, no app atual. As outras podem seguir assim. Siga só depois de o Ryan confirmar a lista. |
| 7 | Venda aberta com item (comanda, mesa ou entrega ainda não finalizada). | Finalize ou cancele cada uma no app atual antes da janela (B0). |

As linhas `INFO` (ordem 8 e 9) são só contagens, para comparar com o B3:

- **8, backfill:** quantas vendas com taxa de serviço vão ter o total trocado (o total passa a incluir a taxa; o número antigo fica guardado em `_bloco2_antes`), quantas vendas finalizadas ganham uma linha de pagamento, quantos movimentos de caixa ganham a forma, quantos pagamentos de fiado sem forma viram `sem_forma` (não entram em fechamento nenhum), quantos caixas fechados têm o resumo e o esperado recalculados (o esperado antigo também fica em `_bloco2_antes`), quantos movimentos de estoque ganham o motivo e quantas entregas abertas de pedido do app mantêm a taxa do pedido.
- **9, fiado com taxa de serviço:** o pagamento novo é gravado com o total já com a taxa, e o débito antigo do cliente fica como está. Se uma dessas vendas for cancelada depois do bloco, o crédito de estorno é o do pagamento e pode passar do débito antigo. Para o total mudar, a `0059` desliga o gatilho `validar_autorizacao_fiado_venda` só durante esse passo, dentro da transação; ele volta ligado antes do fim. Se vier mais que `0`, mostre a lista ao Ryan.

### A2. Exportar o estado atual e comparar com o local

1. Abra `docs/superpowers/runbooks/bloco1-exportar-estado.sql`, copie o arquivo inteiro, cole no SQL editor e rode.
   - **Tire qualquer limite de linhas do editor** ("Limit 100", "1000 rows" ou similar: escolha "sem limite"/"No limit"). O resultado tem 1316 linhas, e um limite corta o CSV sem avisar.
2. Baixe o resultado em CSV com o nome `bloco2-estado-lovable-antes.csv` na pasta Downloads. Guarde esse arquivo: ele é a foto do banco antes do bloco.
3. Confira que o CSV veio inteiro. No PowerShell:

```powershell
$csv = Import-Csv "$env:USERPROFILE\Downloads\bloco2-estado-lovable-antes.csv" -Delimiter ';' -Encoding UTF8
$soma = ($csv | Where-Object { $_.secao -eq '0-resumo' } | Measure-Object -Property detalhe -Sum).Sum
"Linhas no CSV: $($csv.Count). Esperado: $($soma + 15)"
```

   Os dois números têm que ser iguais (a soma das quantidades do resumo, mais 14 linhas de resumo, mais a linha `versao`). Para o banco de antes do bloco, os dois dão `1316`. Se o CSV tiver menos linhas, o editor cortou o resultado: tire o limite e baixe de novo. Se der `0` linhas de resumo, o arquivo foi lido com o separador errado: confira o `-Delimiter ';'`.
4. Compare as primeiras linhas (`secao` = `0-resumo`) com esta tabela. As colunas `detalhe` (quantidade) e `hash` têm que bater nas 14 linhas:

| objeto | quantidade | hash |
|---|---|---|
| acl_padrao | 2 | `f61a2065696a62f59505747699aca157` |
| coluna | 443 | `015673788618a048520c69fab9c790c1` |
| funcao | 76 | `de43d6856edc319b41cf069fa1b4556a` |
| gatilho | 82 | `f5f9bcd8b295069994c3ec9e2a2ab52d` |
| grant_coluna | 75 | `4dcf9b38395d96f2b09d755922450ccf` |
| grant_funcao | 124 | `623975f9e11c908ee0a8b2708fefa5b7` |
| grant_tabela | 120 | `783c6ec24924c027bf3c2e34f2334696` |
| indice | 104 | `51443bf224ba25a4546fca6c686a1b11` |
| politica | 59 | `3ce8cf99da6829bb23dd4cf04dc044ac` |
| publicacao | 25 | `7a3a50d7a095160f955bebe0f989084f` |
| restricao | 148 | `1051b82d095acf36298925ded64841f6` |
| rls | 39 | `20003de53e4c711fa7c65b42f2c725f2` |
| tipo | 2 | `eaa81d217f0ccc3e2c88325d55db766d` |
| visao | 2 | `b61f9dfba4c2f00fe3024dfb4e137bdb` |

5. **Se alguma linha não bater, pare.** Veja quais objetos diferem com este comando no PowerShell:

```powershell
$repo = "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
$remoto = "$env:USERPROFILE\Downloads\bloco2-estado-lovable-antes.csv"
$linha = { "$($_.secao) | $($_.objeto) | $($_.hash)" }
$a = Import-Csv "$repo\docs\superpowers\runbooks\bloco2-estado-local-antes.csv" -Encoding UTF8 |
  Where-Object { $_.secao -ne '0-resumo' -and $_.secao -ne 'versao' } | ForEach-Object $linha
$b = Import-Csv $remoto -Delimiter ';' -Encoding UTF8 |
  Where-Object { $_.secao -ne '0-resumo' -and $_.secao -ne 'versao' } | ForEach-Object $linha
$dif = Compare-Object $a $b -CaseSensitive
if (-not $dif) { 'Igual ao local.' } else {
  $dif | ForEach-Object { if ($_.SideIndicator -eq '<=') { "só no local:   $($_.InputObject)" } else { "só no Lovable: $($_.InputObject)" } }
}
```

- "só no Lovable" é algo que existe no banco e não no repositório (por exemplo, uma política criada pelo chat do Lovable). Precisa ser tratado antes de seguir.
- "só no local" é algo do repositório que o banco não tem.

Mande a saída e o CSV ao Claude. Não siga até a diferença estar explicada.

### A3. Quem deixa de autorizar como gerente

Desde a `0057`, só autoriza (desconto acima do limite, fiado acima do limite, cancelamento, fechamento com entrega na rua) quem tem nível `admin` ou `gerente` na loja, ou o Master. Antes, também apareciam na lista de responsáveis pessoas reconhecidas só pelo CPF (um cadastro de funcionário Gestor, Diretor ou Gerente sem conta ligada, com o mesmo CPF do perfil) ou só pelo cargo do perfil. Essas pessoas deixam de aparecer. Esta consulta (só leitura) lista quem perde a autorização:

```sql
select d.nome as loja, p.nome as pessoa, p.email, p.id as user_id, d.id as deposito_id,
       coalesce(public.nivel_usuario(p.id, d.id)::text, 'sem nível') as nivel_depois
from public.profiles p
cross join public.depositos d
where (exists (select 1 from public.funcionarios f join public.cargos c on c.id = f.cargo_id
                where f.deposito_id = d.id and f.ativo
                  and (f.user_id = p.id or (f.user_id is null and f.cpf = p.cpf))
                  and lower(c.nome) in ('gestor', 'diretor', 'gerente'))
       or (not exists (select 1 from public.funcionarios f where f.deposito_id = d.id and f.ativo
                        and (f.user_id = p.id or (f.user_id is null and f.cpf = p.cpf)))
           and p.deposito_id = d.id
           and exists (select 1 from public.cargos c where c.id = p.cargo_id and lower(c.nome) in ('gestor', 'diretor', 'gerente'))))
  and exists (select 1 from public.usuario_depositos ud where ud.user_id = p.id and ud.deposito_id = d.id)
  and not coalesce(public.is_super_admin(p.id), false)
  and coalesce(public.nivel_usuario(p.id, d.id)::text, '') not in ('admin', 'gerente')
order by loja, pessoa;
```

- Esperado: 0 linhas, ou só contas de teste.
- Para cada pessoa real que precisa continuar autorizando: ligue o cadastro de funcionário à conta com cargo de nível Gerente ou Admin. É o passo A5 do runbook do Bloco 1 (`2026-12-14-bloco1-aplicar-lovable.md`), opção i (ligar) ou ii (criar). Hoje isso também dá para fazer pela tela Equipe.

## Parte B — aplicar (uma vez só)

### B0. Combinar a janela

1. **Com o Roberto:** do passo B1 até o fim da parte D (código publicado pelo Lovable), ele **não usa o Lovable**. Nada de pedir mudanças no chat do Lovable, nem editar ou publicar. Uma mudança dele nessa janela pode criar migração ou commit na `main` no meio do caminho. Espere o OK dele.
2. **Com as lojas fechadas.** Do B2 até o fim da parte D, o app publicado é o antigo com o banco novo, e o app antigo **não registra venda nenhuma**: ele grava a venda direto na tabela, e o banco novo só deixa as funções gravarem (ver parte C). Escolha um horário sem movimento.
3. **Antes do B1, no app atual:**
   - finalize ou cancele as vendas abertas com item (A1, ordem 7);
   - resolva as entregas em dinheiro do A1, ordem 5;
   - **feche o caixa de todas as lojas.** A conta do caixa muda com o bloco (só o dinheiro conta na gaveta). Um caixa aberto antes e fechado depois misturaria as duas regras. Depois do merge, cada loja abre um caixa novo, já com o código novo.
4. Rode o A1 de novo. Tem que vir sem `PARE`, e as ordens 5 e 7 com `0`.
5. A janela tem que ser curta: faça B1 a D em seguida, sem pausa.

**Por que o banco vai primeiro:**

- código novo com banco velho quebra a venda, o caixa e o fiado, porque as funções que ele chama (`venda_criar`, `finalizar_venda` nova, `caixa_resumo`...) ainda não existem;
- código velho com banco novo também não vende, mas abre, lê e mostra o que já existe (parte C). E o caminho de volta é só o `bloco2-voltar.sql`.

### B1. Montar o SQL da aplicação

No PowerShell, com o branch `caixa-fiado-estoque` aberto (passo 0.4), cole tudo de uma vez:

```powershell
$repo = "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
$utf8 = New-Object System.Text.UTF8Encoding $false
$inicio = @'
-- Bloco 2: migrações 0057 a 0064 numa transação só. Montado pelo runbook; rodar UMA vez.
BEGIN;
DO $aplicar$
BEGIN
  -- Trava 1: nada do bloco 2 pode existir ainda.
  IF to_regclass('public.venda_pagamentos') IS NOT NULL
     OR to_regclass('public._bloco2_antes') IS NOT NULL
     OR to_regprocedure('public.finalizar_venda(uuid,jsonb,numeric,numeric,boolean,text)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
                 AND proname IN ('venda_criar', 'caixa_resumo', 'estoque_ajustar', 'autorizacao_consumir'))
     OR EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public'
                   AND (table_name, column_name) IN (('caixa_autorizacoes', 'motivos'), ('caixa_movimentos', 'forma'),
                                                     ('empresa_config', 'desconto_limite_pct'), ('cliente_lancamentos', 'chave'))) THEN
    RAISE EXCEPTION 'O Bloco 2 já existe (inteiro ou em parte) neste banco. Nada foi alterado.';
  END IF;
  -- Trava 2: o Bloco 1 está aplicado (o bloco 2 usa sou_equipe, nivel_usuario e o Master).
  IF to_regclass('public.super_admins') IS NULL
     OR to_regprocedure('public.sou_equipe()') IS NULL
     OR to_regprocedure('public.nivel_usuario(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'O Bloco 1 não está aplicado neste banco. Nada foi alterado.';
  END IF;
  -- Trava 3: se o Lovable usa o histórico do drizzle, ele vai até a 0056, sem nada do bloco 2.
  --          Depois dela só pode haver a 0065 (Bloco 4, cor da loja), se ela foi registrada.
  IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
    IF (SELECT max(created_at) FROM drizzle.__drizzle_migrations WHERE created_at < 1797191000000)
         IS DISTINCT FROM 1797190700000
       OR EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations
                   WHERE created_at >= 1797191000000 AND created_at <> 1797192500000) THEN
      RAISE EXCEPTION 'O histórico do drizzle não está na 0056 (com ou sem a 0065). Nada foi alterado.';
    END IF;
  END IF;
  -- Trava 4: os dados que as migrações recusariam (a mesma conferência do passo A1).
  IF EXISTS (SELECT 1 FROM public.vendas WHERE status = 'finalizada' AND total <= 0) THEN
    RAISE EXCEPTION 'Há venda finalizada com total zero ou negativo (A1, item 1). Nada foi alterado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vendas WHERE status = 'finalizada'
              AND (forma_pagamento IS NULL OR forma_pagamento NOT IN ('dinheiro','pix','debito','credito','fiado'))) THEN
    RAISE EXCEPTION 'Há venda finalizada com forma de pagamento fora da lista (A1, item 2). Nada foi alterado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cliente_lancamentos
              WHERE forma_pagamento IS NOT NULL
                AND forma_pagamento NOT IN ('dinheiro','pix','debito','credito','fiado','sem_forma')
                AND NOT (tipo = 'credito' AND venda_id IS NULL AND btrim(forma_pagamento) = '')) THEN
    RAISE EXCEPTION 'Há lançamento de fiado com forma de pagamento fora da lista (A1, item 3). Nada foi alterado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.caixa_sessoes WHERE status = 'aberta'
              GROUP BY deposito_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Há loja com mais de um caixa aberto (A1, item 4). Nada foi alterado.';
  END IF;
END $aplicar$;

'@
$fim = @'

-- Registro no histórico do drizzle (só se ele existir), para o Lovable não rodar de novo.
DO $aplicar$
BEGIN
  IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL THEN
    INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
    SELECT v.hash, v.criado
    FROM (VALUES
      ('a4747fdd378e0148959cb810f5c8bcf8f4dcf870c7cad66f4354e56bcd0b5540', 1797191000000::bigint),
      ('cd27251cad7820861d29d2d053187ab9dcdcc41f8d57c88b6d415e1e75f8976d', 1797191100000::bigint),
      ('090a61a15a8a506ace2356fa29a2ee4551429786ba0ac580965fa8db2c6c9e8e', 1797191200000::bigint),
      ('f3e6cdfdd85fa4ff06426a3349a9fa1ddf4cd40ef54f1eeede8fb3bb8a38f697', 1797191300000::bigint),
      ('9479dfe837d9df8b66cef426eb543b65dbd4d631f0c45c42ff0fb3a03a619063', 1797191400000::bigint),
      ('511e6b0589fa0c1d02e9659d27aab5b491c645331e77b57da9c999624ceb454c', 1797191500000::bigint),
      ('e8706c8ff50fa305f4fcd42aee30fa03cb8ecd05581ccc08162ccd6b7c8821dd', 1797191600000::bigint),
      ('f44421b26b400e0948651b591c66427b561430ff0fe5b4bca07311fd095c318c', 1797191700000::bigint)
    ) AS v(hash, criado)
    WHERE NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations m WHERE m.created_at = v.criado);
  END IF;
END $aplicar$;

-- Conferência final: se algo faltar, nada é gravado.
DO $aplicar$
BEGIN
  IF to_regclass('public.venda_pagamentos') IS NULL OR to_regclass('public._bloco2_antes') IS NULL
     OR to_regprocedure('public.finalizar_venda(uuid,jsonb,numeric,numeric,boolean,text)') IS NULL
     OR to_regprocedure('public.fechar_caixa(uuid,numeric,text,text)') IS NULL
     OR to_regprocedure('public.cancelar_venda(uuid,text,text)') IS NULL
     OR to_regprocedure('public.registrar_pagamento_fiado(uuid,numeric,text,uuid,text)') IS NULL
     OR to_regprocedure('public.finalizar_venda(uuid,text,numeric,numeric)') IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.produtos'::regclass AND tgname = 'tg_produtos_estoque_protegido')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.entregas'::regclass AND tgname = 'tg_entrega_cancelada_fixa')
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendas'
                     AND policyname = 'Equipe lê a loja ativa')
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendas'
                 AND policyname = 'Equipe opera a loja ativa')
     OR has_table_privilege('authenticated', 'public.vendas', 'INSERT')
     OR (SELECT confdeltype FROM pg_constraint WHERE conname = 'cliente_lancamentos_cliente_id_fkey'
          AND conrelid = 'public.cliente_lancamentos'::regclass) IS DISTINCT FROM 'r' THEN
    RAISE EXCEPTION 'A aplicação não terminou como esperado. Nada foi alterado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vendas v WHERE v.status = 'finalizada'
              AND NOT EXISTS (SELECT 1 FROM public.venda_pagamentos p WHERE p.venda_id = v.id))
     OR EXISTS (SELECT 1 FROM public.caixa_sessoes WHERE status = 'fechada' AND resumo IS NULL) THEN
    RAISE EXCEPTION 'O backfill não cobriu todas as vendas finalizadas ou caixas fechados. Nada foi alterado.';
  END IF;
  -- Desde o Bloco 1 há dois Masters (o seu e o do Roberto): o bloco 2 não mexe neles.
  IF (SELECT count(*) FROM public.super_admins) < 1 THEN
    RAISE EXCEPTION 'super_admins ficou vazia. Nada foi alterado.';
  END IF;
END $aplicar$;

COMMIT;
'@
$nomes = '0057_autorizacao_gerente', '0058_venda_aberta', '0059_pagamento_dividido', '0060_caixa_fechamento',
         '0061_fiado', '0062_desfazer_venda', '0063_estoque', '0064_somente_leitura'
$partes = foreach ($n in $nomes) {
  "-- ==== $n.sql ====`n" + [IO.File]::ReadAllText("$repo\drizzle\migrations\$n.sql", $utf8).Replace("`r`n", "`n") + "`n"
}
$sql = $inicio + ($partes -join "`n") + $fim
$saida = "$env:TEMP\bloco2-aplicar.sql"
[IO.File]::WriteAllText($saida, $sql, $utf8)
# Versão sem as travas de "ainda não aplicado", só para o passo D1 (repetir as oito em cima do bloco).
$reaplicar = "-- Bloco 2: as oito migrações de novo, sem as travas. Só para o passo D1.`nBEGIN;`n" + ($partes -join "`n") + $fim
[IO.File]::WriteAllText("$env:TEMP\bloco2-reaplicar.sql", $reaplicar, $utf8)
Set-Clipboard -Value $sql
"Montado: $saida ($((Get-Content $saida).Count) linhas). Já está copiado: cole no SQL editor."
```

Esperado: `Montado: ...\bloco2-aplicar.sql (2705 linhas)`. O SQL já fica na área de transferência.

O mesmo comando grava `%TEMP%\bloco2-reaplicar.sql`, que só é usado no passo D1, se for preciso. Não rode esse arquivo agora.

**Hashes SHA-256.** Os oito hashes do registro no histórico são o SHA-256 de cada arquivo, como o drizzle grava (conferidos em 14/12/2026):

| migração | SHA-256 |
|---|---|
| `0057_autorizacao_gerente.sql` | `a4747fdd378e0148959cb810f5c8bcf8f4dcf870c7cad66f4354e56bcd0b5540` |
| `0058_venda_aberta.sql` | `cd27251cad7820861d29d2d053187ab9dcdcc41f8d57c88b6d415e1e75f8976d` |
| `0059_pagamento_dividido.sql` | `090a61a15a8a506ace2356fa29a2ee4551429786ba0ac580965fa8db2c6c9e8e` |
| `0060_caixa_fechamento.sql` | `f3e6cdfdd85fa4ff06426a3349a9fa1ddf4cd40ef54f1eeede8fb3bb8a38f697` |
| `0061_fiado.sql` | `9479dfe837d9df8b66cef426eb543b65dbd4d631f0c45c42ff0fb3a03a619063` |
| `0062_desfazer_venda.sql` | `511e6b0589fa0c1d02e9659d27aab5b491c645331e77b57da9c999624ceb454c` |
| `0063_estoque.sql` | `e8706c8ff50fa305f4fcd42aee30fa03cb8ecd05581ccc08162ccd6b7c8821dd` |
| `0064_somente_leitura.sql` | `f44421b26b400e0948651b591c66427b561430ff0fe5b4bca07311fd095c318c` |

Os arquivos montados também têm hash fixo. Para conferir, no PowerShell:

```powershell
Get-FileHash "$env:TEMP\bloco2-aplicar.sql", "$env:TEMP\bloco2-reaplicar.sql" | Format-Table Hash, Path
```

Esperado: `fa13e1de36737499a154ef4be65cd25941946c449c5c50d89cf40e739253bc6d` para `bloco2-aplicar.sql` e `34c310485369ee2a654ccd14f29777c53af1e46e4aeefc1e53b186f9f7497c5c` para `bloco2-reaplicar.sql` (2656 linhas). Se algum hash não bater, um dos oito arquivos mudou depois de 14/12/2026 (ou o merge do passo 0.2 o mudou): peça ao Claude para atualizar os hashes e as contagens antes de usar.

O que o SQL montado faz, numa transação só:

- **Trava 1:** recusa se qualquer parte do Bloco 2 já existir.
- **Trava 2:** recusa se o Bloco 1 não estiver aplicado.
- **Trava 3:** se o histórico do drizzle existe, ele tem que ir até a `0056` e não ter nada do Bloco 2; depois da `0056` só aceita a `0065`.
- **Trava 4:** repete as paradas do A1 (ordens 1 a 4), com a mensagem que diz qual item do A1 olhar.
- As oito migrações, em ordem, com os backfills.
- O registro das oito no histórico do drizzle (só se ele existir), para o Lovable não as rodar de novo.
- **Conferência final:** as funções novas existem e as antigas sumiram; os gatilhos de proteção existem; a equipe não grava mais direto em `vendas`; a FK do fiado é `RESTRICT`; toda venda finalizada tem pagamento e todo caixa fechado tem resumo; e há pelo menos um Master (desde o Bloco 1 são dois: o seu e o do Roberto). Se algo faltar, nada é gravado.

### B2. Rodar no SQL editor

1. Cole no SQL editor (Ctrl+V) e rode uma vez.
2. Tudo roda numa transação, na ordem `0057` → `0064`, junto com o registro no histórico.
3. Avisos (`NOTICE`) são normais, por exemplo "trigger ... does not exist, skipping".
4. Aparecem três resultados dos backfills, com as contagens (`bloco2_migrar_pagamentos`, `bloco2_migrar_caixas`, `bloco2_migrar_fiado`). Anote: eles têm que bater com as linhas `INFO` do A1.

Resultado:

- **Sem erro:** aplicado. Siga para B3.
- **Com erro:** a transação inteira é desfeita, e o banco fica como estava. Copie a mensagem e mande ao Claude. Não tente rodar só uma parte.
- **Se aparecer `current transaction is aborted`** (aqui ou em qualquer passo depois de um erro), rode só `ROLLBACK;` no editor antes de qualquer outra coisa. Isso fecha a transação que ficou aberta, e nada é gravado.

**Regras desta aplicação:**

- **Uma vez só e inteira:** as oito juntas, em ordem.
- Se um dia precisar repetir, rode as oito de novo, em ordem: é o `bloco2-reaplicar.sql` do passo D1. No teste local, repetir as oito em cima do bloco não mudou nem o export nem os dados.

### B3. Conferir o resultado

1. Rode `bloco1-exportar-estado.sql` de novo (sem limite de linhas). As linhas `0-resumo` agora têm que bater com esta tabela, que é o banco local completo com a `0065`:

| objeto | quantidade | hash |
|---|---|---|
| acl_padrao | 2 | `f61a2065696a62f59505747699aca157` |
| coluna | 473 | `be66e02e4a870f92c6774402fc757ed9` |
| funcao | 113 | `502d35573a4e0b84971c83b7da1d2349` |
| gatilho | 91 | `d6e85a79824c6cb4a8bf477317abcd18` |
| grant_coluna | 75 | `4dcf9b38395d96f2b09d755922450ccf` |
| grant_funcao | 175 | `7ca5446f7037d3bc128da856323a0671` |
| grant_tabela | 123 | `ad4ff54b3b933b2dbc16b7ffc72b4ec5` |
| indice | 114 | `741260a3f1f765d5d1a2661e31a3b1b7` |
| politica | 60 | `71725c202f802e7c51dfe6c9d4f3e624` |
| publicacao | 26 | `9d7fe35d6f29fa8073c701ce38cfbc96` |
| restricao | 168 | `51fde6784170a9ec0e50abb8094b5f1c` |
| rls | 41 | `cf7b00d633dc759ff421e5248fc504a7` |
| tipo | 2 | `eaa81d217f0ccc3e2c88325d55db766d` |
| visao | 2 | `b61f9dfba4c2f00fe3024dfb4e137bdb` |

   Baixe esse resultado também, como `bloco2-estado-lovable-depois.csv`, e confira a contagem como no A2, passo 3 (com `-Delimiter ';'`): para o banco com o bloco, os dois números dão `1480`.

2. Confira os backfills (só leitura):

```sql
select 'vendas com o total antigo guardado' as item, count(*)::text as valor from public._bloco2_antes where tabela = 'vendas'
union all select 'caixas com o esperado antigo guardado', count(*)::text from public._bloco2_antes where tabela = 'caixa_sessoes'
union all select 'vendas finalizadas sem pagamento (tem que ser 0)', count(*)::text from public.vendas v
  where v.status = 'finalizada' and not exists (select 1 from public.venda_pagamentos p where p.venda_id = v.id)
union all select 'caixas fechados sem resumo (tem que ser 0)', count(*)::text from public.caixa_sessoes where status = 'fechada' and resumo is null
union all select 'caixas abertos (tem que ser 0, B0)', count(*)::text from public.caixa_sessoes where status = 'aberta'
union all select 'movimentos de caixa sem forma (tem que ser 0)', count(*)::text from public.caixa_movimentos where forma is null
union all select 'dinheiro na rua (A1, ordem 5: tem que ser 0)', count(*)::text from public.caixa_movimentos where na_rua
union all select 'Masters', count(*)::text from public.super_admins;
```

   - As duas primeiras linhas têm que bater com as contagens `INFO` do A1 (vendas com taxa de serviço e caixas fechados).
   - As linhas "tem que ser 0" têm que dar `0`. Se não derem, mande ao Claude.
   - `Masters` = `2`.

## Parte C — teste rápido com o app atual (antes do merge)

Neste momento o banco já é o novo, mas o código publicado ainda é o antigo. Confira em entregasrj.lovable.app que o app abre e lê:

1. O Master entra e abre o painel.
2. Alguém da equipe entra e abre as telas Vendas, Caixa e Clientes (a lista e o histórico aparecem).
3. O cardápio público `/<slug-da-loja>` carrega sem login.

**Não tente vender.** Até o fim da parte D, o app antigo com o banco novo tem estes problemas conhecidos:

- **Venda, caixa e fiado não gravam.** O app antigo grava a venda, os itens, o caixa e o fiado direto nas tabelas, e o banco novo só deixa as funções gravarem ("permission denied"). As funções antigas que mudaram de assinatura (`finalizar_venda`, `fechar_caixa`, `cancelar_venda`, `registrar_pagamento_fiado`) também não existem mais.
- **Cortesia e ajuste de estoque** não gravam, pelo mesmo motivo. Salvar um produto mudando o estoque é recusado ("Use Ajustar estoque"); salvar sem mexer no estoque funciona.
- **Pedido de cliente pelo app** continua entrando (é gravado pelo servidor), mas a equipe só consegue atendê-lo com o código novo.

Se algo grave quebrar aqui (por exemplo, o login ou o cardápio), vá para "Se der problema". O código ainda não está na `main`, então basta rodar o script de volta.

## Parte D — juntar na `main`

Faça logo depois da parte C, para a janela entre o banco e o código ser curta. No PowerShell:

```powershell
cd "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
git fetch origin
git log --oneline caixa-fiado-estoque..origin/main
```

**Se essa lista vier com algo**, a `main` mudou durante a janela (alguém usou o Lovable, ou o passo 0.2 não foi feito). Não faça o merge ainda:

1. Pare e anote os commits listados.
2. Veja se algum deles traz migração: `git diff --stat caixa-fiado-estoque...origin/main -- drizzle/migrations`.
3. **Se trouxe migração com número entre `0057` e `0064`:** volte o banco (seção "Se der problema", passos 2 e 3; o código ainda não está na `main`). Depois chame o Claude para renumerar e recomeçar da parte A.
4. **Se não trouxe:** refaça o passo 0.2 (com o Claude) e volte ao começo desta parte D.

Se a lista vier vazia:

```powershell
git switch main
git pull --ff-only origin main
git merge --no-ff caixa-fiado-estoque -m "Bloco 2: caixa, fiado e estoque pelas funções do banco"
git push origin main
git log --oneline -1
```

Anote o hash do merge que o último comando mostra. Ele é usado no "Se der problema".

Depois do push:

1. **Espere o Lovable sincronizar e publicar.** Confira no Lovable que o último commit apareceu e que o build terminou sem erro.
2. **D1. Conferir o banco depois da sincronização** (abaixo), antes de qualquer outra coisa.
3. **Recarregar o app em todo aparelho.** Avise todo mundo (Roberto, equipe e entregadores) para fechar e abrir de novo o app ou o PWA (no celular, fechar de vez e abrir; no navegador, Ctrl+Shift+R). Até recarregar, o aparelho continua com o código antigo, que não vende.
4. **Abrir o caixa de cada loja** pelo app novo.
5. **Tipos do banco.** `src/integrations/supabase/types.ts` precisa ser regenerado a partir do banco novo.
   - Peça no chat do Lovable: "Regenere `src/integrations/supabase/types.ts` a partir do banco atual, sem mudar mais nada." No Bloco 1 ele fez isso sozinho ao sincronizar (commit `339c038`).
   - Se ele não fizer, o Claude pode gerar os tipos a partir do banco local, que tem a mesma estrutura, com `npx supabase@2 gen types typescript --local --workdir scripts/db-local --schema public`.
6. **Pendências depois da regeneração** (não remover antes): os casts provisórios marcados `TODO(tipos do Lovable)` podem sair, num commit do Claude. Os do Bloco 2 são:
   - `src/lib/autorizacao.server.ts:54`: `caixa_autorizacoes.motivos` e `.valores` (0057);
   - `src/lib/taxa-venda.functions.ts:12`: `venda_gravar_taxa_calculada` (0058);
   - `src/lib/venda-rpc.ts:11` e `:112`: as funções da 0058 e da 0059 e `venda_pagamentos`;
   - `src/lib/caixa-rpc.ts:9` e `:80`: as funções da 0060 e `caixa_sessoes.resumo`;
   - `src/lib/caixa-resumo.ts:88`: as funções da 0060 e da 0061.

   Os do Bloco 1 (`useAuth.tsx`, `useDepositoAtual.tsx`, `acesso.server.ts`, `empresa-publica.ts`, `equipe-resumo.ts`, `cargos.tsx`, `portal.pedidos.tsx`) já podiam sair depois da regeneração do Bloco 1 e saem no mesmo commit.

### D1. Conferir o banco depois da sincronização

Faça depois que o Lovable publicar o merge e antes da parte E.

1. Rode de novo a consulta do A0. Agora o esperado é:
   - as quatro linhas do Bloco 2 com `true`;
   - **histórico do drizzle**: `do_bloco2` = `8`, com `total` = o total anotado no A0 mais 8.

   Se `do_bloco2` passar de 8, o Lovable rodou as migrações de novo ao sincronizar. Isso sozinho não é problema: no teste local, rodar as oito de novo, em ordem, sobre o banco já migrado (e já com vendas, cancelamentos, fiado e ajustes feitos pelo código novo) não mudou nada, nem o export nem os dados. O que decide é o passo 2.

2. Rode `bloco1-exportar-estado.sql` (sem limite de linhas, como no A2). As linhas `0-resumo` têm que bater com a tabela do B3. Baixe como `bloco2-estado-lovable-depois-da-sincronizacao.csv` e confira a contagem de linhas como no A2, passo 3 (`1480`).

3. **Se bateu:** siga para o passo 3 da parte D (recarregar os aparelhos).

4. **Se não bateu**, não siga para a parte E:
   1. Veja o resultado do passo 1.
   2. **Se as quatro linhas do Bloco 2 vierem `false`** (o bloco sumiu): as travas do B1 passam. Rode `%TEMP%\bloco2-aplicar.sql` como no B2 e confira de novo os passos 1 e 2.
   3. **Se o bloco existe** (o caso normal), o `bloco2-aplicar.sql` é recusado pela trava 1 ("O Bloco 2 já existe..."), e isso é o esperado. Rode uma vez o `%TEMP%\bloco2-reaplicar.sql`, montado no B1: são as oito migrações de novo, em ordem, sem as travas, com a mesma conferência final.
      - Para copiar o arquivo: `Get-Content "$env:TEMP\bloco2-reaplicar.sql" -Raw -Encoding UTF8 | Set-Clipboard` no PowerShell.
      - Depois confira de novo o passo 2.
   4. **Se ainda não bater**, ou se der erro: vá para "Se der problema" (o código já está na `main`, então comece pelo passo 1 de lá) e chame o Claude.
   5. Se aparecer `current transaction is aborted`, rode `ROLLBACK;` antes de qualquer outra coisa.

## Parte E — teste de uso real em entregasrj.lovable.app

Repita o roteiro de `2026-12-14-bloco2-teste-de-uso.md` (o dia de loja da Task 12), agora com contas reais. As pessoas do seed (caixa1, gerente1...) só existem no banco local, então aqui o roteiro é **por nível**.

O banco é o de verdade. Use produtos de teste (crie e depois desative) e um cliente de teste para o fiado, e cancele as vendas de teste no fim. Cancelar grava os estornos no caixa (nada some), então faça o teste num caixa aberto só para isso e feche-o no fim.

| Nível | O que conferir |
|---|---|
| equipe (Caixa) | Abre o caixa. Balcão com pix + dinheiro (troco). Mesa com 10% dividida por 3 pessoas ("Dividir por N pessoas"), "Voltar" e finalizar de novo. Entrega em dinheiro com entregador: o caixa mostra "na rua com o entregador" e não deixa fechar. Pagamento de fiado com clique duplo (grava um só). Sangria. Cortesia. Ajuste de estoque ("Ajustar estoque"). |
| gerente / admin | Autoriza com a senha: desconto acima do limite, fiado acima do limite, cancelamento de venda finalizada e fechamento com entrega na rua. Cancela a venda de balcão do teste e vê os estornos no caixa. O gerente que opera o caixa não precisa do diálogo. |
| entregador | Conclui a entrega em `/portal/entregas`. O dinheiro entra no caixa aberto, e o caixa libera "Fechar caixa". |
| Master | Abre o caixa de outra loja e vê o resumo. Aparece como "Master" na lista de quem autoriza. |
| Relatórios e Painel | Os números do dia batem com o resumo do caixa (a entrega só conta depois de concluída). |
| fechamento | Fecha com o contado. O resumo impresso e o da tela são iguais, e o caixa fechado mostra o mesmo resumo depois (congelado). |

Anote o resultado de cada linha. Se algo falhar, mande ao Claude antes de qualquer correção no Lovable.

### E1. NFC-e de teste com pagamento dividido e taxa de serviço (antes de usar em produção)

A nota não inclui a taxa de serviço no total (`vNF`). Quando as partes do pagamento somam mais que a nota (a parte da taxa), o app manda a diferença como troco (`valor_troco`, o `vTroco` do XML). A documentação da Focus NFe não deixa claro onde esse campo vai, e a SEFAZ rejeita a nota se ele estiver errado (rejeições **866** e **869**, sobre pagamento e troco). Confirme antes de emitir uma nota assim em produção:

1. Numa loja com NFC-e habilitada, em **Configurações → NFC-e**, mude o **Ambiente** para **Testes (sem valor fiscal)**. Faça isso com a loja fechada: enquanto estiver assim, toda nota da loja sai em teste.
2. Faça uma venda de mesa com 10% (por exemplo, R$ 65,00 + 10% = R$ 71,50), paga em duas formas (por exemplo, R$ 40,00 em dinheiro e R$ 31,50 no pix), e emita a NFC-e.
3. **Esperado:** nota autorizada em homologação.
   - Rejeição **866** ou **869**: anote a mensagem inteira e mande ao Claude. Até a correção, não emita NFC-e de venda com taxa de serviço paga em mais de uma forma.
   - Erro de autenticação da Focus NFe: o servidor usa um token só (`FOCUS_NFE_TOKEN`) para os dois ambientes, e ele pode ser só de produção. Mande a mensagem ao Claude.
4. Cancele a nota de teste e a venda de teste, e volte o **Ambiente** para **Produção (valor fiscal)**.

## Perguntas para o contador

Leve estas duas, e mande as respostas ao Claude:

1. **Engradado na NFC-e.** Quando a venda tem engradado (caixa de garrafas), ele aparece na nota como "CX" (uma caixa), com a quantidade de caixas? É do Bloco 3 (pedido e cardápio), mas fica anotado aqui para ir na mesma conversa.
2. **Taxa de serviço (10%) na NFC-e.** Ela entra no total da nota (`vNF`, por exemplo como "outras despesas", `vOutro`) ou fica fora? Hoje fica fora: a nota vai sem a taxa, e o que o cliente pagou a mais vai como troco (`valor_troco`). Se o contador disser que entra, a mudança no app é pequena.

## Se der problema (script de volta)

`bloco2-voltar.sql` desfaz as migrações `0057` a `0064`:

- tira os gatilhos do bloco (inclusive `tg_vendas_taxa_calculada_protegida`, `tg_entrega_cancelada_fixa`, `tg_produtos_estoque_protegido` e `tg_produtos_estoque_inicial`);
- devolve os números de antes guardados em `_bloco2_antes` (o total das vendas com taxa de serviço e o esperado dos caixas fechados antes do bloco), e volta para vazio a forma `sem_forma` dos pagamentos de fiado antigos;
- recria `finalizar_venda(uuid,text,numeric,numeric)`, `fechar_caixa(uuid,numeric,text)`, `cancelar_venda(uuid)` e `registrar_pagamento_fiado(uuid,numeric,text,text)` com a definição e os grants de antes, e devolve a definição antiga das outras funções que o bloco mudou;
- apaga as funções novas (inclusive `bloco2_migrar_*`), as colunas e os índices novos, e as tabelas `venda_pagamentos` e `_bloco2_antes`;
- a FK `cliente_lancamentos_cliente_id_fkey` volta a `ON DELETE CASCADE`;
- devolve à equipe os privilégios de gravação das tabelas e as políticas "Equipe opera a loja ativa", exatamente como eram;
- **não** recria o índice único da `0029` (um movimento de caixa por venda): uma venda paga em partes tem um movimento por parte, e o índice recusaria;
- tira do histórico do drizzle as linhas da `0057` à `0064`.

Não apaga dados do negócio (vendas, itens, caixa, fiado, estoque, cortesias, entregas). O que fica como o bloco deixou está no cabeçalho do script. Principalmente:

- **vendas pagas em partes depois do bloco ficam com `forma_pagamento = 'misto'`.** O app antigo não conhece essa forma: na totalização por forma, essas vendas não entram em forma nenhuma;
- os movimentos de caixa "estorno" e "entrega_recebida" ficam. O fechamento antigo não os soma. Se existir algum, a regra antiga de `caixa_movimentos.tipo` volta como `NOT VALID` (aparece um `WARNING`), sem conferir essas linhas;
- perdem-se as linhas de `venda_pagamentos` e as colunas novas (forma e "na rua" dos movimentos, resumo congelado do caixa, motivo do estoque, chave do pagamento de fiado).

Roda numa transação e pode ser rodado de novo.

Ordem:

1. **Se o código novo já está na `main`**, primeiro desfaça na `main` tudo o que veio com ele. O código novo chama funções que o script apaga.
   1. Liste os commits feitos na `main` depois do merge do passo D (por exemplo, a regeneração dos tipos do passo D5 ou a retirada dos casts do passo D6):

      ```powershell
      cd "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
      git switch main
      git pull --ff-only origin main
      git log --oneline <hash-do-merge-anotado-no-passo-D>..HEAD
      ```

   2. Reverta cada um desses commits, do mais novo para o mais antigo, e por último o merge:

      ```powershell
      git revert --no-edit <hash-do-commit-mais-novo>
      git revert --no-edit <hash-do-commit-seguinte>
      git revert -m 1 --no-edit <hash-do-merge-anotado-no-passo-D>
      git push origin main
      ```

      - Se a lista do passo anterior vier vazia, rode só a linha do merge e o `push`.
      - Se a lista tiver um commit que não é do bloco (do Roberto, por exemplo), pare e chame o Claude.

   3. Espere o Lovable publicar a reversão, e peça a todo mundo para recarregar o app.

2. Abra `docs/superpowers/runbooks/bloco2-voltar.sql`, copie o arquivo inteiro, cole no SQL editor e rode.
   - Avisos `NOTICE ... does not exist, skipping` são normais.
   - `WARNING Restrição caixa_movimentos_tipo_check devolvida como NOT VALID` é esperado se o bloco chegou a cancelar alguma venda ou receber dinheiro de entrega (ver acima).
   - **Se der `ERROR`** (por exemplo, `cannot drop function ... because other objects depend on it`, quando algo criado pelo Lovable depende de uma função do bloco): rode `ROLLBACK;`, não aplique mais nada e chame o Claude. O script roda numa transação, então nada foi alterado.
   - Se aparecer `current transaction is aborted`, rode `ROLLBACK;` antes de qualquer outra coisa.

3. Rode `bloco1-exportar-estado.sql` (sem limite de linhas) e baixe como `bloco2-estado-lovable-depois-da-volta.csv`. Compare com a foto que o próprio Lovable deu antes do bloco (A2):

   ```powershell
   $antes = "$env:USERPROFILE\Downloads\bloco2-estado-lovable-antes.csv"
   $depois = "$env:USERPROFILE\Downloads\bloco2-estado-lovable-depois-da-volta.csv"
   $linha = { "$($_.secao) | $($_.objeto) | $($_.hash)" }
   $a = Import-Csv $antes -Delimiter ';' -Encoding UTF8 | Where-Object { $_.secao -ne '0-resumo' -and $_.secao -ne 'versao' } | ForEach-Object $linha
   $b = Import-Csv $depois -Delimiter ';' -Encoding UTF8 | Where-Object { $_.secao -ne '0-resumo' -and $_.secao -ne 'versao' } | ForEach-Object $linha
   $dif = Compare-Object $a $b -CaseSensitive
   if (-not $dif) { 'Igual ao Lovable de antes.' } else {
     $dif | ForEach-Object { if ($_.SideIndicator -eq '<=') { "só antes:  $($_.InputObject)" } else { "só depois: $($_.InputObject)" } }
   }
   ```

   Esperado, e só isto:

   - `só antes:  indice | caixa_movimentos.caixa_movimentos_venda_unica_idx | 16f56337e5f87fead37c9fab11ceb3b4` (o índice da `0029`, que não volta de propósito);
   - **se** apareceu o `WARNING` do passo 2, também o par `restricao | caixa_movimentos.caixa_movimentos_tipo_check` (antes sem e depois com `NOT VALID`).

   Qualquer outra diferença: mande a saída ao Claude.

## Teste feito no banco local

Tudo no Docker local (`supabase_db_entregas-local`), em 14/12/2026. O Lovable não foi tocado.

- **Banco de antes:** recriado só até a `0056`, mais a `0065`. O resumo do export é igual ao resumo que o Lovable deu no B3 do Bloco 1, mais os quatro objetos da `0065` (coluna `cor_destaque`, a regra do hex, o grant da coluna e a função `cardapio_publico`). Esse export é o `bloco2-estado-local-antes.csv`.
- **Dados de legado** gravados no banco de antes, como o app antigo gravava: um caixa fechado (esperado 88), uma mesa finalizada com taxa de serviço, uma mesa cancelada com taxa, uma entrega em dinheiro pendente, um pagamento de fiado sem forma e o histórico do drizzle simulado (as 57 linhas do Lovable mais a da `0065`).
- **`bloco2-conferir-dados.sql`:** tudo `OK` no banco limpo. Com dados ruins de propósito (venda com forma `cheque`, mesa aberta com item, segundo caixa aberto, a entrega pendente), deu `PARE` nas ordens 2, 4, 5, 6 e 7, com a venda certa no `detalhe`.
- **Travas do B1**, uma de cada vez, sobre esse banco: o histórico sem a `0065` passa; com a `0065` passa; com uma linha do bloco, uma linha depois da `0065` ou sem a `0056`, recusa. Sem a tabela `super_admins` recusa (Bloco 1). Rodar o B1 duas vezes: a segunda é recusada pela trava 1.
- **B1 rodado no banco de antes:** sem erro. Backfill: 6 pagamentos, 2 vendas com a taxa somada, 1 caixa com resumo, 1 pagamento de fiado com `sem_forma`. Histórico do drizzle com 66 linhas (57 + `0065` + 8). O export ficou igual ao do banco recriado do zero com as oito migrações, mais os objetos da `0065`.
- **Uso com o código novo** depois do B1 (pagamento dividido, cancelamento, mesa com taxa, pagamento de fiado, sangria, ajuste de estoque, produto novo) e **depois o `bloco2-reaplicar.sql`:** dados e export idênticos aos de antes de reaplicar.
- **Achado e corrigido:** reaplicar a `0059` somava de novo a taxa de serviço ao total das vendas novas (22 virava 24). A `0059` agora só mexe em vendas sem pagamento gravado, e `tests/caixa-fiado-estoque.sql` tem um teste para isso.
- **`bloco2-voltar.sql` depois desse uso:** sem erro, com o `WARNING` do `NOT VALID` (havia estornos). Comparado com o antes: só o índice da `0029` e o par da regra `caixa_movimentos_tipo_check`, e as duas linhas de resumo deles. Histórico do drizzle de volta a 58 linhas. Os números antigos voltaram (mesa 20 e 15, esperado do caixa 88, forma do fiado vazia). Rodado de novo, nada mudou.
- **`bloco2-voltar.sql` num banco recriado do zero, sem uso:** sem erro e sem `WARNING`. A única diferença para o antes é o índice da `0029` (resumo `indice` 103, hash `465e71f7a44f3d308543715b5507f305`).
- **Testes SQL** no banco recriado do zero (`reset.sh`): passam todos os de `tests/*.sql`, menos `cargos-defaults` e `entrega-avisos` (ver Notas).

## Notas

- **Quem deixa de autorizar.** A lista de responsáveis (e quem pode autorizar) passou a vir só do nível na loja (`admin` ou `gerente`) ou do Master. Pessoas reconhecidas antes só pelo CPF (cadastro de funcionário de gestão sem conta ligada) ou só pelo cargo do perfil saem da lista. O A3 mostra quem são, e o A5 do Bloco 1 resolve.
- **Tipos do Lovable.** O Lovable regenera `src/integrations/supabase/types.ts` depois do push (passo D5). Só então os casts `TODO(tipos do Lovable)` podem sair (passo D6).
- **Testes SQL que falham e não são do bloco.** `tests/cargos-defaults.sql` ("division by zero") e `tests/entrega-avisos.sql` ("No finalized delivery and subscribed courier available to verify reminders") foram escritos pelo Lovable e falham com os dados do seed local, porque precisam de uma loja e de uma entrega reais. Já falhavam antes do Bloco 1 e não têm relação com este bloco.
- **Nunca rodar `drizzle-kit push` nem `generate`.** O `drizzle/schema.ts` está vazio, e o drizzle mandaria apagar tudo.
