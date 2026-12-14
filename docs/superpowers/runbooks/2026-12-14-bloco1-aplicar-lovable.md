# Bloco 1 — aplicar no Lovable (2026-12-14)

Passo a passo para levar o Bloco 1 (segurança e níveis de acesso) ao banco do Lovable Cloud e depois à `main`.

**Só comece com o OK do Ryan.** Isso muda o banco que o app publicado usa, e esse banco é compartilhado com o pai dele. Nenhum passo deste roteiro foi executado ainda.

Arquivos usados (todos em `docs/superpowers/runbooks/`):

- `bloco1-exportar-estado.sql`: só leitura. Lista políticas, grants, funções, gatilhos, colunas, índices, restrições, visões, tipos e a publicação do realtime, com um resumo por seção no topo.
- `bloco1-estado-local-antes.csv`: o resultado desse export no banco local recriado só até a `0048`. É a referência do "antes".
- `bloco1-voltar.sql`: desfaz as migrações `0049` a `0054` (ver "Se der problema").

As migrações do bloco são seis, em `drizzle/migrations/`: `0049_niveis_acesso`, `0050_perfil_protegido`, `0051_politicas_por_nivel`, `0052_funcoes_permissoes`, `0053_limite_consultas` e `0054_sou_entregador`.

Onde fica o SQL editor: no Lovable, **Database → Manage**. Todo SQL abaixo é para colar lá, a menos que o passo diga PowerShell.

## Parte 0 — no seu computador

### 0.1 Conferir se a `main` mudou

No PowerShell:

```powershell
cd "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
git fetch origin
git log --oneline seguranca-acessos..origin/main
git diff --stat seguranca-acessos...origin/main
```

- **Esperado:** as duas listas vazias. Em 14/12/2026, a `origin/main` estava em `2ee59e6 Add project README`, que é o ponto onde o branch saiu, e não tinha nada novo.
- **Se aparecer commit novo** (do Lovable ou do seu pai):
  - anote a lista;
  - rode `git diff --stat seguranca-acessos...origin/main -- drizzle/migrations`.
    - Se houver migração nova com número `0049` ou maior, **pare**: as do bloco precisam ser renumeradas antes. Peça isso ao Claude.
    - Se não houver, o branch ainda precisa ser atualizado com a `main` antes do passo D. Peça isso ao Claude também.

### 0.2 Não publicar o build local

A pasta `.output` (build local) tem as chaves do banco local embutidas. Ela está no `.gitignore` e nunca deve ser publicada nem copiada para lugar nenhum. O Lovable faz o próprio build a partir do repositório.

### 0.3 Ficar no branch do bloco

```powershell
git switch seguranca-acessos
git status
```

Esperado: `On branch seguranca-acessos`, sem arquivos alterados (a pasta `.claude/` pode aparecer como não rastreada).

## Parte A — conferir o banco do Lovable (só leitura)

Nada nesta parte altera o banco.

### A1. O bloco ainda não está lá

Cole e rode:

```sql
select 'versão do Postgres' as item, version() as valor
union all select 'super_admins existe', (to_regclass('public.super_admins') is not null)::text
union all select 'limites_consulta existe', (to_regclass('public.limites_consulta') is not null)::text
union all select 'cargos.nivel existe', exists (select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'cargos' and column_name = 'nivel')::text
union all select 'tipo nivel_acesso existe', exists (select 1 from pg_type
            where typnamespace = 'public'::regnamespace and typname = 'nivel_acesso')::text
union all select 'função nivel_usuario existe', exists (select 1 from pg_proc
            where pronamespace = 'public'::regnamespace and proname = 'nivel_usuario')::text
union all select 'função sou_entregador existe', exists (select 1 from pg_proc
            where pronamespace = 'public'::regnamespace and proname = 'sou_entregador')::text
union all select 'histórico do drizzle',
  case when to_regclass('drizzle.__drizzle_migrations') is null then 'não existe'
  else query_to_xml('select count(*) as total, max(created_at) as ultima,
                            count(*) filter (where created_at >= 1797190000000) as do_bloco1
                       from drizzle.__drizzle_migrations', false, true, '')::text end
union all select 'histórico do supabase',
  case when to_regclass('supabase_migrations.schema_migrations') is null then 'não existe'
  when not exists (select 1 from information_schema.columns where table_schema = 'supabase_migrations'
                    and table_name = 'schema_migrations' and column_name = 'statements')
    then query_to_xml('select count(*) as total, max(version) as ultima from supabase_migrations.schema_migrations', false, true, '')::text
  else query_to_xml('select count(*) as total, max(version) as ultima,
                            count(*) filter (where array_to_string(statements, '' '')
                              ~* ''(super_admins|nivel_usuario|limites_consulta|sou_entregador)'') as do_bloco1
                       from supabase_migrations.schema_migrations', false, true, '')::text end;
```

Esperado:

- as seis linhas "existe" com `false`;
- **histórico do drizzle**: ou `não existe`, ou `ultima` = `1797183899905` (é a `0048`) e `do_bloco1` = `0`;
- **histórico do supabase**: ou `não existe`, ou `do_bloco1` = `0`.

**Pare** se qualquer "existe" vier `true`, se `do_bloco1` passar de `0` ou se a última do drizzle for outro número. Nesses casos o banco não está no ponto esperado. Mande o resultado ao Claude.

Anote a versão do Postgres e como o histórico apareceu. Isso diz como o Lovable registra as migrações: o `drizzle.config.ts` aponta para `LOVABLE_DB_MIGRATION_URL`, então é provável que ele aplique `drizzle/migrations` com o histórico do drizzle. O script do passo B registra as seis migrações nesse histórico, se ele existir. Assim o Lovable não as roda de novo quando o código chegar à `main`. Se ele rodar mesmo assim, as migrações são idempotentes e o resultado é o mesmo.

### A2. Exportar o estado atual e comparar com o local

1. Abra `docs/superpowers/runbooks/bloco1-exportar-estado.sql`, copie o arquivo inteiro, cole no SQL editor e rode.
2. Baixe o resultado em CSV com o nome `bloco1-estado-lovable-antes.csv` na pasta Downloads. Guarde esse arquivo: ele é a foto do banco antes do bloco.
3. Compare as primeiras linhas (`secao` = `0-resumo`) com esta tabela. As colunas `detalhe` (quantidade) e `hash` têm que bater nas 13 linhas:

| objeto | detalhe | hash |
|---|---|---|
| coluna | 436 | `35a4e95dfd83c03bd81e451f95d672ac` |
| funcao | 56 | `ed6648744d82140423e6ddcd011b49ad` |
| gatilho | 69 | `1d5978a59c59e0c0e73a02f9410f4e96` |
| grant_coluna | 72 | `40e2b953df30d2b0e2654823e29f6977` |
| grant_funcao | 174 | `323887bf97865ba6922d1b29c905f687` |
| grant_tabela | 117 | `39b819e402b9760988ba3c8868180f56` |
| indice | 99 | `c78dd6c7e74e03f29409d3d6053a64e4` |
| politica | 55 | `af717490acf4c276d377e8aac4543e85` |
| publicacao | 25 | `7a3a50d7a095160f955bebe0f989084f` |
| restricao | 143 | `bffd0dbc1c8bfb81a8e41fb7934c8261` |
| rls | 37 | `a20d447d7288269ee134074a86f59c49` |
| tipo | 1 | `32cfb65b7aeac105a9792c8a6c25b83b` |
| visao | 1 | `61213ec934f57b64a61214059bccf4d1` |

4. **Se alguma linha não bater, pare.** Veja quais objetos diferem com este comando no PowerShell:

```powershell
$repo = "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
$remoto = "$env:USERPROFILE\Downloads\bloco1-estado-lovable-antes.csv"
$linha = { "$($_.secao) | $($_.objeto) | $($_.hash)" }
$a = Import-Csv "$repo\docs\superpowers\runbooks\bloco1-estado-local-antes.csv" -Encoding UTF8 |
  Where-Object { $_.secao -ne '0-resumo' } | ForEach-Object $linha
$b = Import-Csv $remoto -Encoding UTF8 |
  Where-Object { $_.secao -ne '0-resumo' -and $_.secao -ne 'versao' } | ForEach-Object $linha
$dif = Compare-Object $a $b -CaseSensitive
if (-not $dif) { 'Igual ao local.' } else {
  $dif | ForEach-Object { if ($_.SideIndicator -eq '<=') { "só no local:   $($_.InputObject)" } else { "só no Lovable: $($_.InputObject)" } }
}
```

- "só no Lovable" é algo que existe no banco e não no repositório (por exemplo, uma política criada pelo chat do Lovable). Ele precisa ser tratado antes de seguir.
- "só no local" é algo do repositório que o banco não tem.

Mande a saída e o CSV ao Claude. Não siga até a diferença estar explicada.

Uma diferença só de formato, causada por uma versão do Postgres diferente da local (17), também aparece aqui. Quem decide se ela é inofensiva é o Claude, olhando o `detalhe` no CSV.

### A3. O CPF do Master aponta para uma pessoa só

A `0049` cria o Master na tabela `super_admins` a partir do perfil com o CPF do Master. Como o CPF já pôde ser editado, confira:

```sql
select p.id, p.nome, p.email, p.created_at,
       exists (select 1 from auth.users u where u.id = p.id) as tem_login,
       (select string_agg(d.nome, ', ') from public.usuario_depositos ud
          join public.depositos d on d.id = ud.deposito_id where ud.user_id = p.id) as lojas
from public.profiles p
where regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') = '12553244738';
```

Esperado: **exatamente 1 linha**, com `tem_login` = `true`, e ela é a conta do Master que você usa.

**Pare** se vierem 0 linhas, mais de uma, ou uma conta que não é a do Master. O passo B também recusa sozinho quando não há exatamente uma.

### A4. Quem fica sem acesso depois do bloco

Depois do bloco, o nível vem do cadastro de funcionário (pelo cargo) ou do cadastro de cliente em cada loja, e não mais do papel global. Esta consulta antecipa o nível de cada pessoa em cada loja ligada a ela, sem contar o Master. É uma aproximação da regra da `0049`.

```sql
select loja, pessoa, email, papeis_antigos, nivel_depois
from (
  select d.nome as loja, p.nome as pessoa, p.email,
         (select string_agg(ur.role::text, ',') from public.user_roles ur where ur.user_id = ud.user_id) as papeis_antigos,
         coalesce(
           (select case min(case lower(btrim(c.nome)) when 'diretor' then 1 when 'gerente' then 2
                                                       when 'entregador' then 4 else 3 end)
                     when 1 then 'admin' when 2 then 'gerente' when 3 then 'equipe' when 4 then 'entregador' end
              from public.funcionarios f join public.cargos c on c.id = f.cargo_id
             where f.deposito_id = ud.deposito_id and f.ativo
               and (f.user_id = ud.user_id
                    or (f.user_id is null
                        and regexp_replace(coalesce(f.cpf, ''), '\D', '', 'g') <> ''
                        and regexp_replace(coalesce(f.cpf, ''), '\D', '', 'g')
                            = regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g')))),
           (select 'cliente' where exists (select 1 from public.clientes cl
                                            where cl.portal_usuario_id = ud.user_id
                                              and cl.deposito_id = ud.deposito_id)),
           'SEM ACESSO') as nivel_depois
  from public.usuario_depositos ud
  join public.profiles p on p.id = ud.user_id
  join public.depositos d on d.id = ud.deposito_id
  where regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') <> '12553244738'
) x
order by (nivel_depois = 'SEM ACESSO') desc, loja, pessoa;
```

- As linhas `SEM ACESSO` aparecem primeiro. Essas pessoas não entram mais naquela loja depois do bloco.
- Confira principalmente quem tem `admin` ou `manager` em `papeis_antigos`. Por exemplo, a conta do Roberto: se ela não tem cadastro de funcionário com cargo Diretor ou Gerente na loja, ela perde a gestão.
- **Antes de aplicar, corrija pelo app:** cadastre como funcionário, com o cargo certo, cada pessoa real que precisa continuar entrando.
- Quem é só teste pode ficar sem acesso.
- Rode a consulta de novo até a lista estar como você quer.

## Parte B — aplicar (uma vez só)

### B1. Montar o SQL da aplicação

No PowerShell, com o branch `seguranca-acessos` aberto (passo 0.3), cole tudo de uma vez:

```powershell
$repo = "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
$utf8 = New-Object System.Text.UTF8Encoding $false
$inicio = @'
-- Bloco 1: migrações 0049 a 0054 numa transação só. Montado pelo runbook; rodar UMA vez.
BEGIN;
DO $aplicar$
BEGIN
  -- Trava 1: nada do bloco pode existir ainda.
  IF to_regclass('public.super_admins') IS NOT NULL
     OR to_regclass('public.limites_consulta') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
                 AND proname IN ('nivel_usuario', 'meu_nivel', 'sou_entregador'))
     OR EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'cargos' AND column_name = 'nivel')
     OR EXISTS (SELECT 1 FROM pg_type WHERE typnamespace = 'public'::regnamespace AND typname = 'nivel_acesso') THEN
    RAISE EXCEPTION 'O Bloco 1 já existe (inteiro ou em parte) neste banco. Nada foi alterado.';
  END IF;
  -- Trava 2: exatamente um perfil (com login) tem o CPF do Master.
  IF (SELECT count(*) FROM public.profiles p
       WHERE regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') = '12553244738'
         AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id)) <> 1 THEN
    RAISE EXCEPTION 'Era esperado exatamente 1 perfil com o CPF do Master. Nada foi alterado.';
  END IF;
  -- Trava 3: se o Lovable usa o histórico do drizzle, ele termina na 0048.
  IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL
     AND (SELECT max(created_at) FROM drizzle.__drizzle_migrations) IS DISTINCT FROM 1797183899905 THEN
    RAISE EXCEPTION 'O histórico do drizzle não termina na 0048. Nada foi alterado.';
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
      ('28c65b506b6b67a18faf8d161bbd6e2b3190bb3d3eba74cc939c291228a71476', 1797190000000::bigint),
      ('3f799313985a9eded708deb895e39e6959a51e70b27541fba285fe674abaa0e6', 1797190100000::bigint),
      ('5587bb1c3fb6c124a212c96a88defd62d81846392cf7a7e67317107f35306859', 1797190200000::bigint),
      ('0a4c6c9998213fad0a8809fc5d16ca6ee3894cc870ffa6d16e839e0285621737', 1797190300000::bigint),
      ('0a581e8bf52aceafaa6aa0d7176ee7f8881a0eaeeeaacb1edb8fd7f3745fdcc7', 1797190400000::bigint),
      ('f71ca4d8e095435aeda9a5d09361bae45c57ed3cf45414d2c716b7f769d2c1b5', 1797190500000::bigint)
    ) AS v(hash, criado)
    WHERE NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations m WHERE m.created_at = v.criado);
  END IF;
END $aplicar$;

-- Conferência final: se algo faltar, nada é gravado.
DO $aplicar$
BEGIN
  IF to_regclass('public.super_admins') IS NULL OR to_regclass('public.limites_consulta') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'sou_entregador') THEN
    RAISE EXCEPTION 'A aplicação não terminou como esperado. Nada foi alterado.';
  END IF;
  IF (SELECT count(*) FROM public.super_admins) <> 1 THEN
    RAISE EXCEPTION 'super_admins deveria ter exatamente 1 linha (o Master). Nada foi alterado.';
  END IF;
END $aplicar$;

COMMIT;
'@
$nomes = '0049_niveis_acesso', '0050_perfil_protegido', '0051_politicas_por_nivel',
         '0052_funcoes_permissoes', '0053_limite_consultas', '0054_sou_entregador'
$partes = foreach ($n in $nomes) {
  "-- ==== $n.sql ====`n" + [IO.File]::ReadAllText("$repo\drizzle\migrations\$n.sql", $utf8).Replace("`r`n", "`n") + "`n"
}
$sql = $inicio + ($partes -join "`n") + $fim
$saida = "$env:TEMP\bloco1-aplicar.sql"
[IO.File]::WriteAllText($saida, $sql, $utf8)
Set-Clipboard -Value $sql
"Montado: $saida ($((Get-Content $saida).Count) linhas). Já está copiado: cole no SQL editor."
```

Esperado: `Montado: ...\bloco1-aplicar.sql (1717 linhas)`. O SQL já fica na área de transferência.

Os hashes são o SHA-256 de cada arquivo, como o drizzle grava. Se alguma das seis migrações mudar depois de 14/12/2026, peça ao Claude para atualizar os hashes e a contagem de linhas antes de usar.

### B2. Rodar no SQL editor

1. Cole no SQL editor (Ctrl+V) e rode uma vez.
2. Tudo roda numa transação, na ordem 0049 → 0054, junto com o registro no histórico.
3. Avisos (`NOTICE`) são normais, por exemplo "policy ... does not exist, skipping".
4. Se aparecer um `WARNING` dizendo que `super_admins` está vazia, algo está errado. A conferência final então recusa tudo.

Resultado:

- **Sem erro:** aplicado. Siga para B3.
- **Com erro:** a transação inteira é desfeita, e o banco fica como estava. Copie a mensagem e mande ao Claude. Não tente rodar só uma parte.

**Regras desta aplicação:**

- **Uma vez só e inteira:** as seis juntas, em ordem.
- **Nunca rode a `0052` sozinha depois.** Ela tira a execução de todas as funções de `public` e devolve só a lista dela, então apagaria os grants da `0053`, da `0054` e de qualquer migração futura.
- Se um dia precisar repetir, rode as seis de novo, em ordem.

### B3. Conferir o resultado

1. Rode `bloco1-exportar-estado.sql` de novo. As linhas `0-resumo` agora têm que bater com esta tabela, que é o banco local completo:

| objeto | detalhe | hash |
|---|---|---|
| coluna | 442 | `32a419457ba8ed0a16efb449269c9e28` |
| funcao | 76 | `2ee6bfd5d701ca033f421a26f87c7cd6` |
| gatilho | 82 | `3a70d26f38cbf3e7a496568d6b31e770` |
| grant_coluna | 74 | `67dbd14c4b12a10140be2b1a8a86f4f9` |
| grant_funcao | 124 | `623975f9e11c908ee0a8b2708fefa5b7` |
| grant_tabela | 120 | `783c6ec24924c027bf3c2e34f2334696` |
| indice | 104 | `51443bf224ba25a4546fca6c686a1b11` |
| politica | 62 | `5460c47639b1594babdada3daa2a4ab4` |
| publicacao | 25 | `7a3a50d7a095160f955bebe0f989084f` |
| restricao | 147 | `7c2ebd7e659b095eb20ffa00951e49a0` |
| rls | 39 | `20003de53e4c711fa7c65b42f2c725f2` |
| tipo | 2 | `eaa81d217f0ccc3e2c88325d55db766d` |
| visao | 2 | `b61f9dfba4c2f00fe3024dfb4e137bdb` |

   Baixe esse resultado também, como `bloco1-estado-lovable-depois.csv`.

2. Veja quem ficou sem nível:

```sql
select ap.motivo, d.nome as loja, p.nome as pessoa, p.email
from public.acessos_pendentes ap
join public.profiles p on p.id = ap.user_id
join public.depositos d on d.id = ap.deposito_id
order by ap.motivo, loja, pessoa;
```

   Tem que ser a mesma lista de `SEM ACESSO` do passo A4, ou menor.
   - **`vinculo_sem_nivel`:** a pessoa está ligada à loja, mas não tem cadastro de funcionário ativo nem de cliente nela.
   - **`admin_ou_gerente_sem_cadastro_de_funcionario`:** a pessoa tinha papel global de gestão e não tem cadastro de funcionário na loja.
   - **Como corrigir:** cadastre a pessoa como funcionário pelo app, entrando como Master ou como admin da loja.

## Parte C — teste rápido com o app atual (antes do merge)

Neste momento o banco já é o novo, mas o código publicado ainda é o antigo. Confira em entregasrj.lovable.app que o básico não quebrou:

1. O Master entra pelo CPF e abre o painel.
2. Alguém da equipe entra e abre a tela de vendas.
3. O cardápio público `/<slug-da-loja>` carrega sem login.

O spec aceita que o pedido de cliente logado fique fora do ar até o passo D. O app antigo grava esse pedido direto pelo navegador, e o banco novo não deixa mais.

Se algo grave quebrar aqui, vá para "Se der problema". O código ainda não está na `main`, então basta rodar o script de volta.

## Parte D — juntar na `main`

Faça logo depois da parte C, para a janela entre o banco e o código ser curta. No PowerShell:

```powershell
cd "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
git fetch origin
git log --oneline seguranca-acessos..origin/main
```

Se essa lista vier com algo, pare: a `main` mudou depois do passo 0.1. Se vier vazia:

```powershell
git switch main
git pull --ff-only origin main
git merge --no-ff seguranca-acessos -m "Bloco 1: segurança e níveis de acesso por loja"
git push origin main
git log --oneline -1
```

Anote o hash do merge que o último comando mostra. Ele é usado no "Se der problema".

Depois do push:

1. **Espere o Lovable sincronizar e publicar.** Confira no Lovable que o último commit apareceu e que o build terminou sem erro.
2. **Tipos do banco.** `src/integrations/supabase/types.ts` precisa ser regenerado a partir do banco novo.
   - O Lovable costuma fazer isso sozinho quando ele mesmo cria uma migração. Com a migração aplicada por fora, peça no chat do Lovable: "Regenere `src/integrations/supabase/types.ts` a partir do banco atual, sem mudar mais nada."
   - Se ele não fizer, o Claude pode gerar os tipos a partir do banco local, que tem a mesma estrutura, com `npx supabase@2 gen types typescript --local --workdir scripts/db-local --schema public`.
3. **Pendências depois da regeneração** (não remover antes): os casts provisórios marcados `TODO(Task 11)` podem sair. São estes:
   - `src/hooks/useAuth.tsx:23`: `meu_nivel`, `sou_master` e `sou_entregador`;
   - `src/hooks/useDepositoAtual.tsx:29`: `nivel_usuario`;
   - `src/lib/acesso.server.ts:10`: `meu_nivel`, `sou_master` etc.;
   - `src/lib/acesso.server.ts:124` e `src/lib/acesso.server.ts:217`: `cargos.nivel`;
   - `src/lib/empresa-publica.ts:36`: `empresa_config_publica`;
   - `src/lib/equipe-resumo.ts:21`: `equipe_resumo`;
   - `src/routes/_authenticated/cargos.tsx:45`: `cargos.nivel`;
   - `src/routes/_authenticated/portal.pedidos.tsx:151`: `cliente_historico`.

## Parte E — teste de uso real em entregasrj.lovable.app

Repita o roteiro de `2026-12-14-bloco1-teste-de-uso.md`, agora com contas reais. As pessoas do seed (caixa1, gerente1...) só existem no banco local, então o roteiro aqui é **por nível**.

O banco é o de verdade. Use clientes e produtos de teste e cancele as vendas de teste no fim.

| Nível | O que conferir |
|---|---|
| Master | Entra pelo CPF. Troca de loja e abre o caixa em outra loja. Vê o painel de estabelecimentos. Opera uma loja onde não tem cadastro de funcionário. |
| admin (Diretor) | Vê Equipe, Cargos, Configurações, Contas a pagar e Auditoria. Na tela Cargos, o campo "Nível de acesso" mostra Admin e salva. Reseta a senha de alguém da própria loja. |
| gerente | Mesmas telas de gestão. O nível de cargo não oferece Admin. Não reseta a senha de um admin. Não acha pessoa de outra loja ("Usuário não encontrado neste estabelecimento."). |
| equipe (Caixa, Atendente) | Abre o caixa, faz venda no balcão, comanda com 10%, venda no fiado, sangria e fecha o caixa. Cria entrega com entregador. **Não** vê Equipe, Cargos, Configurações, Contas a pagar nem Auditoria. Vê Relatórios. Em Clientes, não tem "criar acesso" nem edição. |
| entregador | Entra em `/portal` e `/portal/entregas`. Aceita, inicia e entrega. O GPS atualiza. Vê as entregas de todas as lojas onde trabalha, mesmo com outra loja ativa. |
| cliente | Faz pedido logado, e a taxa mostrada é a gravada. O histórico mostra o primeiro nome do entregador. Vê o fiado em `/portal/conta` e edita o próprio cadastro. "Fale conosco" abre o WhatsApp da loja. |
| sem login | `/<slug>` (cardápio), `/pedidos/<slug>` como visitante e `/rastrear/<token>` carregam. Pelo celular, o visitante vê só o primeiro nome e "rua · bairro". |
| casos cruzados | Uma pessoa que é cliente numa loja e funcionária em outra muda de nível ao trocar a loja ativa. Um funcionário desativado perde o acesso de equipe na hora (e vira cliente, se também tiver cadastro de cliente). |

Anote o resultado de cada linha. Se algo falhar, mande ao Claude antes de qualquer correção no Lovable.

## Se der problema (script de volta)

`bloco1-voltar.sql` desfaz as migrações `0049` a `0054`:

- tira as políticas, os gatilhos, as funções, a visão, os índices e a restrição criados pelo bloco;
- apaga as tabelas `super_admins` e `limites_consulta`, a coluna `cargos.nivel` e o tipo `nivel_acesso`;
- devolve a definição antiga de `has_role`, `is_admin_or_manager`, `is_caixa`, `is_super_admin`, `handle_new_user`, `atualizar_meu_cadastro`, das funções do caixa, fiado, entregador, GPS e Traccar e de `registrar_auditoria`;
- recria as políticas e os grants de antes;
- tira as seis linhas do histórico do drizzle.

Não apaga dados do negócio (vendas, clientes, caixa, entregas, fiado). Perdem-se só a linha do Master em `super_admins` (o Master volta a ser reconhecido pelo CPF), as contagens de `limites_consulta` e o nível escolhido em cada cargo. Roda numa transação e pode ser rodado de novo.

Ordem:

1. **Se o código novo já está na `main`**, primeiro desfaça o merge. O código novo chama funções que o script apaga.

   ```powershell
   cd "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
   git switch main
   git pull --ff-only origin main
   git revert -m 1 <hash-do-merge-anotado-no-passo-D>
   git push origin main
   ```

   Espere o Lovable publicar a reversão.
2. Abra `docs/superpowers/runbooks/bloco1-voltar.sql`, copie o arquivo inteiro, cole no SQL editor e rode. Avisos `NOTICE ... does not exist, skipping` são normais.
   - Se aparecer `WARNING ... profiles.deposito_id tem linhas sem valor`, é porque contas criadas depois do bloco ficaram sem loja. A coluna continua aceitando vazio. Avise o Claude.
3. Rode `bloco1-exportar-estado.sql` e compare com o passo A2 (a mesma tabela e o mesmo comando de comparação). Tem que dar "Igual ao local." e bater com o `bloco1-estado-lovable-antes.csv`.

Teste feito no banco local em 14/12/2026:

- **Banco completo, com o seed → volta:** o export ficou idêntico ao do banco só até a `0048` (arquivo inteiro igual, byte a byte). As contagens de vendas, itens, clientes, fiado, entregas, caixa, funcionários, cargos, perfis e produtos não mudaram.
- **Volta rodada duas vezes:** mesmo resultado.
- **Banco até a `0048` montado com fim de linha LF, como o do Lovable:**
  - deu o mesmo export do banco local;
  - a aplicação montada pelo B1 rodou sem erro e deu o mesmo export do banco completo;
  - uma segunda aplicação foi recusada pela trava 1;
  - a volta deixou o banco idêntico ao de antes, com o histórico do drizzle de volta à `0048`.

## Ações que só você pode fazer

- **Trocar senhas.** Troque já a senha do Master e a da conta do Roberto. As duas aparecem fixas nas migrações antigas de `supabase/migrations/` (de junho de 2026), que estão no repositório.
- **Cadastro público.** Confira no Lovable (Users → configurações de autenticação) se o cadastro público por e-mail está ligado.
  - Desligue se o app não precisar. Hoje as contas são criadas pelo servidor (equipe e clientes).
  - Com o novo `handle_new_user` isso deixou de ser perigoso, mas é melhor saber (spec §12).
- **Chave de serviço.** Confirme que o ambiente do servidor no Lovable tem `SUPABASE_SERVICE_ROLE_KEY`. O login pelo celular (a chave da escolha de login é derivada dela) e as funções do servidor dependem dela.

## Regras que ficam para depois

- **Funções novas.** Toda função nova leva `REVOKE ALL ... FROM PUBLIC, anon` e um `GRANT EXECUTE` explícito, e entra na lista permitida de `tests/acessos.sql`.
- **Tabelas novas.** Toda tabela operacional nova usa as políticas por nível. As duas regras estão no `AGENTS.md`.
- **Nunca reaplicar a `0052` sozinha** (ver B2).
- **Nunca rodar `drizzle-kit push` nem `generate`.** O `drizzle/schema.ts` está vazio, e o drizzle mandaria apagar tudo.

## Testes SQL que já falhavam antes do bloco

Estes testes falham no banco local desde antes da Task 10. Não são causados pelo bloco:

- `tests/cargos-defaults.sql` termina com "division by zero";
- `tests/entrega-avisos.sql` termina com "No finalized delivery and subscribed courier available to verify reminders".
