# Bloco 1 — aplicar no Lovable (2026-12-14)

Passo a passo para levar o Bloco 1 (segurança e níveis de acesso) ao banco do Lovable Cloud e depois à `main`.

**Só comece com o OK do Ryan.** Isso muda o banco que o app publicado usa, e esse banco é compartilhado com o pai dele. Nenhum passo deste roteiro foi executado ainda.

Arquivos usados (todos em `docs/superpowers/runbooks/`):

- `bloco1-exportar-estado.sql`: só leitura. Lista políticas, grants, funções, gatilhos, colunas, índices, restrições, visões, tipos e a publicação do realtime, com um resumo por seção no topo.
- `bloco1-estado-local-antes.csv`: o resultado desse export no banco local recriado só até a `0048`. É a referência do "antes".
- `bloco1-voltar.sql`: desfaz as migrações `0049` a `0056` (ver "Se der problema").

As migrações do bloco são oito, em `drizzle/migrations/`: `0049_niveis_acesso`, `0050_perfil_protegido`, `0051_politicas_por_nivel`, `0052_funcoes_permissoes`, `0053_limite_consultas`, `0054_sou_entregador`, `0055_storage_por_nivel` (imagens da loja no storage por nível) e `0056_funcoes_nascem_fechadas` (função nova não nasce aberta para todos).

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
    - Se houver migração nova com número `0049` ou maior, **pare**: as do bloco precisam ser renumeradas antes. Peça isso ao Claude. Ao renumerar, os números `when` do `meta/_journal.json` mudam, e com eles também:
      - a última migração antes do bloco (`1797183899905`, hoje a `0048`): na trava 3 do B1 e no resultado esperado do A1;
      - os oito `when` do bloco (`1797190000000` a `1797190700000`): no registro do histórico do B1, no corte `>= 1797190000000` do A1 e do D1 e na lista do passo 7 de `bloco1-voltar.sql` (linhas 972 e 973);
      - os hashes SHA-256 do B1 e a contagem de linhas esperada.
    - Se não houver, o branch ainda precisa ser atualizado com a `main` antes do passo D. Peça isso ao Claude também.

### 0.2 Não publicar o build local

A pasta `.output` (build local) tem as chaves do banco local embutidas. Ela está no `.gitignore` e nunca deve ser publicada nem copiada para lugar nenhum. O Lovable faz o próprio build a partir do repositório.

### 0.3 Ficar no branch do bloco

```powershell
git switch seguranca-acessos
git status
```

Esperado: `On branch seguranca-acessos`, sem arquivos alterados (a pasta `.claude/` pode aparecer como não rastreada).

## Parte A — conferir o banco do Lovable

De A1 a A4 é só leitura. Só gravam a correção de CPF do A3b (uma conta por vez, e só se a consulta achar algo) e o A5, que corrige uma conta de cada vez.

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
union all select 'política de imagens do bloco existe', exists (select 1 from pg_policies
            where schemaname = 'storage' and tablename = 'objects'
              and policyname = 'Equipe envia imagens da loja ativa')::text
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

- as sete linhas "existe" com `false`;
- **histórico do drizzle**: ou `não existe`, ou `ultima` = `1797183899905` (é a `0048`) e `do_bloco1` = `0`;
- **histórico do supabase**: ou `não existe`, ou `do_bloco1` = `0`.

**Pare** se qualquer "existe" vier `true`, se `do_bloco1` passar de `0` ou se a última do drizzle for outro número. Nesses casos o banco não está no ponto esperado. Mande o resultado ao Claude.

Rode também, à parte, quem é o dono das funções de `public` (só leitura):

```sql
select proowner::regrole, count(*) from pg_proc where pronamespace='public'::regnamespace group by 1;
```

Esperado: uma linha só, com `postgres`. O bloco roda como `postgres`: a `0052` só consegue fechar as funções de que o `postgres` é dono, e a `0056` só muda o que nasce fechado nas funções que o `postgres` criar. **Se aparecer outro dono** (por exemplo `supabase_admin` ou o papel de migração do Lovable), pare e mande o resultado ao Claude. As funções desse dono ficariam com a execução que têm hoje (abertas), e as que ele criar depois nasceriam abertas.

Anote a versão do Postgres e como o histórico apareceu. **Se o histórico do drizzle existir, anote o `total`**: o passo D1 confere que ele cresceu exatamente 8. Isso diz como o Lovable registra as migrações: o `drizzle.config.ts` aponta para `LOVABLE_DB_MIGRATION_URL`, então é provável que ele aplique `drizzle/migrations` com o histórico do drizzle. O script do passo B registra as oito migrações nesse histórico, se ele existir. Assim o Lovable não as roda de novo quando o código chegar à `main`. Se ele rodar mesmo assim, as migrações são idempotentes e o resultado é o mesmo.

### A2. Exportar o estado atual e comparar com o local

1. Abra `docs/superpowers/runbooks/bloco1-exportar-estado.sql`, copie o arquivo inteiro, cole no SQL editor e rode.
   - **Tire qualquer limite de linhas do editor** (opção do tipo "Limit 100", "1000 rows" ou similar: escolha "sem limite"/"No limit"). O resultado tem cerca de 1.300 linhas, e um limite corta o CSV sem avisar.
2. Baixe o resultado em CSV com o nome `bloco1-estado-lovable-antes.csv` na pasta Downloads. Guarde esse arquivo: ele é a foto do banco antes do bloco.
3. Confira que o CSV veio inteiro. No PowerShell:

```powershell
$csv = Import-Csv "$env:USERPROFILE\Downloads\bloco1-estado-lovable-antes.csv" -Encoding UTF8
$soma = ($csv | Where-Object { $_.secao -eq '0-resumo' } | Measure-Object -Property detalhe -Sum).Sum
"Linhas no CSV: $($csv.Count). Esperado: $($soma + 15)"
```

   Os dois números têm que ser iguais: a soma das quantidades do resumo, mais 14 linhas de resumo, mais a linha `versao`. Para o banco de antes do bloco, os dois dão `1302`. Se o CSV tiver menos linhas, o editor cortou o resultado: tire o limite e baixe de novo.
4. Compare as primeiras linhas (`secao` = `0-resumo`) com esta tabela. As colunas `detalhe` (quantidade) e `hash` têm que bater nas 14 linhas:

| objeto | detalhe | hash |
|---|---|---|
| acl_padrao | 2 | `a2401a91165d45f9625dccfbbfe32acd` |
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

5. **Se alguma linha não bater, pare.** Veja quais objetos diferem com este comando no PowerShell:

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

A seção `acl_padrao` mostra quem ganha EXECUTE numa função nova criada pelo `postgres` (o padrão de todos os schemas e o do schema `public`). Antes do bloco, o esperado é `PUBLIC:EXECUTE` no primeiro e `anon`, `authenticated` e `service_role` no segundo. Se vier diferente, mande ao Claude: a `0056` muda exatamente isso.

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

### A3b. CPFs mexidos antes do bloco

Antes do bloco, qualquer conta podia editar o próprio CPF no perfil. Depois dele, o CPF do perfil vira identidade: a `0049` liga a essa conta o cadastro de funcionário com o mesmo CPF (dando o nível do cargo), e, depois do merge, a sincronização liga a ela os cadastros de cliente com esse CPF em todas as lojas. Um CPF trocado no perfil entregaria a uma pessoa o acesso de outra. Esta consulta é só leitura:

```sql
with perfis as (
  select p.id, p.nome, p.email, p.cpf, p.created_at,
         regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') as cpf_digitos,
         substring(lower(p.email) from '^(\d{11})@gestao\.local$') as cpf_do_email,
         lower(p.email) ~ '^tel\d{10,11}@gestao\.local$' as entra_pelo_celular
  from public.profiles p
)
select problema, id, nome, email, cpf, created_at,
       (select count(*) from public.funcionarios f
         where regexp_replace(coalesce(f.cpf, ''), '\D', '', 'g') = x.cpf_digitos) as funcionarios_com_esse_cpf,
       (select count(*) from public.clientes c
         where regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g') = x.cpf_digitos) as clientes_com_esse_cpf
from (
  select '1 CPF do perfil diferente do e-mail de login' as problema, * from perfis
   where cpf_do_email is not null and cpf_digitos <> '' and cpf_digitos <> cpf_do_email
  union all
  select '2 CPF em mais de um perfil', * from perfis
   where cpf_digitos <> '' and cpf_digitos in (select cpf_digitos from perfis where cpf_digitos <> ''
                                                group by cpf_digitos having count(*) > 1)
  union all
  select '3 conta de celular com CPF', * from perfis
   where entra_pelo_celular and cpf_digitos <> ''
) x
order by problema, cpf, created_at;
```

Esperado: **0 linhas**. Para cada linha que vier, mostre ao Ryan e decida com ele antes de seguir:

- **`1 CPF do perfil diferente do e-mail de login`:** a conta entra com um CPF (o do e-mail) e o perfil diz outro. O certo é o do e-mail, que é o que a pessoa digita para entrar. Se o Ryan confirmar, volte o perfil ao CPF do login:

  ```sql
  update public.profiles set cpf = substring(lower(email) from '^(\d{11})@gestao\.local$')
   where id = '<ID>' and lower(email) ~ '^\d{11}@gestao\.local$'
  returning id, nome, email, cpf;
  ```

  Esperado: 1 linha. Se der erro de CPF duplicado (`profiles_cpf_uniq`), outra conta já tem esse CPF: pare e chame o Claude.
- **`2 CPF em mais de um perfil`:** o mesmo CPF (só os dígitos, com ou sem pontos) está em duas ou mais contas. A `0049` não liga nenhuma delas por CPF, mas a sincronização ligaria os cadastros de cliente à que entrar primeiro. Com o Ryan, descubra de quem é o CPF (normalmente a conta cujo e-mail é `<esse cpf>@gestao.local`) e tire o CPF das outras, uma por vez:

  ```sql
  update public.profiles set cpf = null where id = '<ID_DA_CONTA_QUE_NAO_E_DONA>' returning id, nome, email, cpf;
  ```

- **`3 conta de celular com CPF`:** a conta entra pelo celular (`tel...@gestao.local`) e tem um CPF no perfil. Pode ser legítimo (a pessoa informou o próprio CPF), mas também pode ser alguém que digitou o CPF de outra pessoa. Compare o nome e o celular da conta com os cadastros de funcionário e de cliente que têm esse CPF (as duas últimas colunas dizem quantos são). Se o CPF não for dela, tire-o com o mesmo `update ... set cpf = null` do item anterior.

Depois das correções, rode a consulta de novo até ela vir vazia (ou só com linhas do tipo 3 que o Ryan confirmou como legítimas). Rode o A3 de novo também, se alguma correção tocou o CPF do Master.

### A4. Quem fica sem acesso depois do bloco

Depois do bloco, o nível vem do cadastro de funcionário (pelo cargo) ou do cadastro de cliente em cada loja, e não mais do papel global. Esta consulta antecipa o nível de cada pessoa em cada loja ligada a ela, sem contar o Master. É uma aproximação da regra da `0049`.

```sql
select loja, pessoa, email, papeis_antigos, nivel_depois, user_id, deposito_id
from (
  select d.nome as loja, p.nome as pessoa, p.email, ud.user_id, ud.deposito_id,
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
- Também confira se o nível previsto é o certo. Quem aparece como `equipe` e devia ser gerente precisa de outro cargo.
- **A consulta só liga pelo CPF.** Um cadastro de funcionário sem `user_id` só é ligado à conta quando os dois têm o mesmo CPF. Conta sem CPF no perfil (por exemplo, quem entra pelo celular) nunca é ligada sozinha: ela sempre precisa do passo A5.
- Para cada pessoa real que precisa continuar entrando, use o passo A5. Anote o `user_id` e o `deposito_id` da linha.
- Quem é só teste pode ficar sem acesso.

**Confira também cada ligação por CPF que a `0049` vai fazer**, e não só as linhas `SEM ACESSO`. A `0049` grava `funcionarios.user_id` em todo cadastro de funcionário que hoje está sem conta e cujo CPF é o de um único perfil. Daí em diante, essa conta tem o nível do cargo naquela loja. Esta consulta (só leitura, a mesma regra da `0049`) lista essas ligações:

```sql
select d.nome as loja, f.nome as funcionario, f.cpf, c.nome as cargo, f.ativo,
       p.id as conta_que_sera_ligada, p.nome as nome_da_conta, p.email
from public.funcionarios f
join public.depositos d on d.id = f.deposito_id
left join public.cargos c on c.id = f.cargo_id
join public.profiles p
  on regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') = regexp_replace(f.cpf, '\D', '', 'g')
where f.user_id is null
  and regexp_replace(coalesce(f.cpf, ''), '\D', '', 'g') <> ''
  and (select count(*) from public.profiles p2
        where regexp_replace(coalesce(p2.cpf, ''), '\D', '', 'g') = regexp_replace(f.cpf, '\D', '', 'g')) = 1
  and not exists (select 1 from public.funcionarios o where o.user_id = p.id and o.deposito_id = f.deposito_id)
order by loja, funcionario;
```

Mostre a lista inteira ao Ryan. **Ele precisa confirmar linha por linha** que `nome_da_conta` e `email` são mesmo da pessoa do cadastro `funcionario`, com o cargo certo. Se alguma não for:

- o CPF do perfil está errado: corrija pelo A3b antes de aplicar; ou
- o cadastro de funcionário é antigo e não deve dar acesso: desative-o (`update public.funcionarios set ativo = false where id = '<FUNCIONARIO_ID>' returning id, nome, ativo;`, com o id da consulta do A5, passo 2).

Não siga para a parte B com uma ligação que o Ryan não confirmou.

### A5. Corrigir uma conta sem acesso (SQL, uma pessoa por vez)

Estes comandos rodam no SQL editor, que entra como dono do banco (`postgres`). Eles valem tanto antes de aplicar quanto depois (no passo B3). Troque cada `<...>` pelo valor da linha do A4 ou do B3, mantendo as aspas simples.

1. Veja os cargos da loja e o nível de cada um, para escolher o `cargo_id` (Diretor = `admin`, Gerente = `gerente`):

```sql
select c.id as cargo_id, c.nome as cargo,
       coalesce(to_jsonb(c) ->> 'nivel',
                case lower(btrim(c.nome)) when 'diretor' then 'admin' when 'gerente' then 'gerente'
                                          when 'entregador' then 'entregador' else 'equipe' end) as nivel
from public.cargos c
where c.deposito_id = '<DEPOSITO_ID>'
order by nivel, c.nome;
```

   Antes de aplicar, a coluna `nivel` ainda não existe, e a consulta mostra o nível que a `0049` vai dar pelo nome do cargo.

2. Veja se a pessoa já tem um cadastro de funcionário nessa loja (por exemplo, sem `user_id` ou com outro CPF):

```sql
select f.id as funcionario_id, f.nome, f.cpf, f.telefone, f.user_id, f.ativo, c.nome as cargo
from public.funcionarios f
left join public.cargos c on c.id = f.cargo_id
where f.deposito_id = '<DEPOSITO_ID>'
order by f.nome;
```

3. **Se o cadastro existe** (opção i): ligue-o à conta e reative.

```sql
update public.funcionarios
   set user_id = '<USER_ID>', ativo = true
 where id = '<FUNCIONARIO_ID>'
   and deposito_id = '<DEPOSITO_ID>'
   and (user_id is null or user_id = '<USER_ID>')
returning id, nome, user_id, ativo, cargo_id;
```

   - Esperado: 1 linha.
   - 0 linhas: o cadastro já pertence a outra conta. Pare e chame o Claude.
   - Se o cargo também estiver errado, troque-o depois pelo app, ou rode `update public.funcionarios set cargo_id = '<CARGO_ID>' where id = '<FUNCIONARIO_ID>' and deposito_id = '<DEPOSITO_ID>' returning id, nome, cargo_id;`.

4. **Se não existe** (opção ii): crie o cadastro com o cargo escolhido no passo 1.

```sql
insert into public.funcionarios (user_id, nome, cpf, telefone, deposito_id, cargo_id, ativo)
select p.id, p.nome, coalesce(p.cpf, ''), nullif('<CELULAR_OU_VAZIO>', ''), '<DEPOSITO_ID>', '<CARGO_ID>', true
from public.profiles p
where p.id = '<USER_ID>'
  and exists (select 1 from public.cargos c where c.id = '<CARGO_ID>' and c.deposito_id = '<DEPOSITO_ID>')
  and not exists (select 1 from public.funcionarios f where f.user_id = p.id and f.deposito_id = '<DEPOSITO_ID>')
returning id, nome, deposito_id, cargo_id;
```

   - `<CELULAR_OU_VAZIO>`: o celular com DDD que a pessoa usa para entrar, só dígitos. Ou deixe `''` (vazio).
   - Esperado: 1 linha.
   - 0 linhas significa uma de três coisas: o `cargo_id` não é dessa loja, o `user_id` está errado, ou a pessoa já tem cadastro nessa loja (então use a opção i).
   - O CPF e o endereço podem ser completados depois pela tela Equipe.

5. Rode de novo a consulta do A4 (ou do B3, se o bloco já foi aplicado). A pessoa tem que sair da lista de `SEM ACESSO` com o nível certo.

## Parte B — aplicar (uma vez só)

### B0. Combinar a janela com o Roberto

1. Avise o Roberto: do passo B1 até o fim da parte D (código publicado pelo Lovable), ele **não usa o Lovable**. Nada de pedir mudanças no chat do Lovable, nem editar ou publicar. Uma mudança dele nessa janela pode criar migração ou commit na `main` no meio do caminho.
2. Espere o OK dele antes de seguir.
3. A janela tem que ser curta: faça B1 a D em seguida, sem pausa.

**Por que o banco vai primeiro:**

- código novo com banco velho quebra o login e todas as telas, porque as funções que ele chama (`meu_nivel`, `sou_master`, `equipe_resumo`...) ainda não existem;
- código velho com banco novo quebra só os caminhos listados na parte C.

### B1. Montar o SQL da aplicação

No PowerShell, com o branch `seguranca-acessos` aberto (passo 0.3), cole tudo de uma vez:

```powershell
$repo = "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
$utf8 = New-Object System.Text.UTF8Encoding $false
$inicio = @'
-- Bloco 1: migrações 0049 a 0056 numa transação só. Montado pelo runbook; rodar UMA vez.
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
     OR EXISTS (SELECT 1 FROM pg_type WHERE typnamespace = 'public'::regnamespace AND typname = 'nivel_acesso')
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                 AND policyname = 'Equipe envia imagens da loja ativa') THEN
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
      ('0a14f9a96b029eafe1df7bb98a01a3f7bef38df92752f00ce3cdc3ae145c7fca', 1797190200000::bigint),
      ('c469a1efc8a79014cd948c3e2dbb9bab461a8cb7dd952f6fae43d2ff59324524', 1797190300000::bigint),
      ('0a581e8bf52aceafaa6aa0d7176ee7f8881a0eaeeeaacb1edb8fd7f3745fdcc7', 1797190400000::bigint),
      ('f71ca4d8e095435aeda9a5d09361bae45c57ed3cf45414d2c716b7f769d2c1b5', 1797190500000::bigint),
      ('d3595d6cbda8763c72a42cd0ea37c900af884588bc5b7954d55b8342d285473e', 1797190600000::bigint),
      ('02ae541f7cab68a71bce230b316dc8cbcf752e0cc4fce46363ccec89396f5a5e', 1797190700000::bigint)
    ) AS v(hash, criado)
    WHERE NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations m WHERE m.created_at = v.criado);
  END IF;
END $aplicar$;

-- Conferência final: se algo faltar, nada é gravado.
DO $aplicar$
BEGIN
  IF to_regclass('public.super_admins') IS NULL OR to_regclass('public.limites_consulta') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'sou_entregador')
     OR (to_regclass('storage.objects') IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                          AND policyname = 'Equipe envia imagens da loja ativa')) THEN
    RAISE EXCEPTION 'A aplicação não terminou como esperado. Nada foi alterado.';
  END IF;
  IF (SELECT count(*) FROM public.super_admins) <> 1 THEN
    RAISE EXCEPTION 'super_admins deveria ter exatamente 1 linha (o Master). Nada foi alterado.';
  END IF;
END $aplicar$;

COMMIT;
'@
$nomes = '0049_niveis_acesso', '0050_perfil_protegido', '0051_politicas_por_nivel',
         '0052_funcoes_permissoes', '0053_limite_consultas', '0054_sou_entregador',
         '0055_storage_por_nivel', '0056_funcoes_nascem_fechadas'
$partes = foreach ($n in $nomes) {
  "-- ==== $n.sql ====`n" + [IO.File]::ReadAllText("$repo\drizzle\migrations\$n.sql", $utf8).Replace("`r`n", "`n") + "`n"
}
$sql = $inicio + ($partes -join "`n") + $fim
$saida = "$env:TEMP\bloco1-aplicar.sql"
[IO.File]::WriteAllText($saida, $sql, $utf8)
# Versão sem as travas de "ainda não aplicado", só para o passo D1 (repetir as oito em cima do bloco).
$reaplicar = "-- Bloco 1: as oito migrações de novo, sem as travas. Só para o passo D1.`nBEGIN;`n" + ($partes -join "`n") + $fim
[IO.File]::WriteAllText("$env:TEMP\bloco1-reaplicar.sql", $reaplicar, $utf8)
Set-Clipboard -Value $sql
"Montado: $saida ($((Get-Content $saida).Count) linhas). Já está copiado: cole no SQL editor."
```

Esperado: `Montado: ...\bloco1-aplicar.sql (1890 linhas)`. O SQL já fica na área de transferência.

O mesmo comando grava `%TEMP%\bloco1-reaplicar.sql`, que só é usado no passo D1, se for preciso. Não rode esse arquivo agora.

Os hashes são o SHA-256 de cada arquivo, como o drizzle grava. Se alguma das oito migrações mudar depois de 14/12/2026, peça ao Claude para atualizar os hashes e a contagem de linhas antes de usar.

### B2. Rodar no SQL editor

1. Cole no SQL editor (Ctrl+V) e rode uma vez.
2. Tudo roda numa transação, na ordem 0049 → 0056, junto com o registro no histórico.
3. Avisos (`NOTICE`) são normais, por exemplo "policy ... does not exist, skipping".
4. Se aparecer um `WARNING` dizendo que `super_admins` está vazia, algo está errado. A conferência final então recusa tudo.
5. Se aparecer o `WARNING` "Privilégios padrão do postgres não alterados: rode esta migração como postgres.", o editor não entrou como `postgres`. O resto foi aplicado, mas as funções novas continuam nascendo abertas. Mande o aviso ao Claude, que diz o que rodar. Nesse caso, a linha `acl_padrao` do B3 vem diferente: isso quer dizer que a `0056` não foi aplicada.

Resultado:

- **Sem erro:** aplicado. Siga para B3.
- **Com erro:** a transação inteira é desfeita, e o banco fica como estava. Copie a mensagem e mande ao Claude. Não tente rodar só uma parte.
- **Se aparecer `current transaction is aborted`** (aqui ou em qualquer passo depois de um erro), rode só `ROLLBACK;` no editor antes de qualquer outra coisa. Isso fecha a transação que ficou aberta, e nada é gravado.

**Regras desta aplicação:**

- **Uma vez só e inteira:** as oito juntas, em ordem.
- **Nunca rode a `0052` sozinha depois.** Ela tira a execução de todas as funções de `public` e devolve só a lista dela, então apagaria os grants da `0053`, da `0054` e de qualquer migração futura.
- Se um dia precisar repetir, rode as oito de novo, em ordem: é o `bloco1-reaplicar.sql` do passo D1.

### B3. Conferir o resultado

1. Rode `bloco1-exportar-estado.sql` de novo. As linhas `0-resumo` agora têm que bater com esta tabela, que é o banco local completo:

| objeto | detalhe | hash |
|---|---|---|
| acl_padrao | 2 | `f61a2065696a62f59505747699aca157` |
| coluna | 442 | `32a419457ba8ed0a16efb449269c9e28` |
| funcao | 76 | `3be3398cde07020affe94d499a6993a3` |
| gatilho | 82 | `f5f9bcd8b295069994c3ec9e2a2ab52d` |
| grant_coluna | 74 | `67dbd14c4b12a10140be2b1a8a86f4f9` |
| grant_funcao | 124 | `623975f9e11c908ee0a8b2708fefa5b7` |
| grant_tabela | 120 | `783c6ec24924c027bf3c2e34f2334696` |
| indice | 104 | `51443bf224ba25a4546fca6c686a1b11` |
| politica | 59 | `3ce8cf99da6829bb23dd4cf04dc044ac` |
| publicacao | 25 | `7a3a50d7a095160f955bebe0f989084f` |
| restricao | 147 | `7c2ebd7e659b095eb20ffa00951e49a0` |
| rls | 39 | `20003de53e4c711fa7c65b42f2c725f2` |
| tipo | 2 | `eaa81d217f0ccc3e2c88325d55db766d` |
| visao | 2 | `b61f9dfba4c2f00fe3024dfb4e137bdb` |

   Baixe esse resultado também, como `bloco1-estado-lovable-depois.csv`.

   **Se a linha `acl_padrao` não bater, a `0056` não foi aplicada** (as funções novas continuam nascendo abertas para PUBLIC, anon e authenticated), mesmo que o resto bata. Veja se apareceu o `WARNING` do B2, passo 5, e mande ao Claude.

2. Veja quem ficou sem nível:

```sql
select ap.motivo, d.nome as loja, p.nome as pessoa, p.email, ap.user_id, ap.deposito_id
from public.acessos_pendentes ap
join public.profiles p on p.id = ap.user_id
join public.depositos d on d.id = ap.deposito_id
order by ap.motivo, loja, pessoa;
```

   Tem que ser a mesma lista de `SEM ACESSO` do passo A4, ou menor.
   - **`vinculo_sem_nivel`:** a pessoa está ligada à loja, mas não tem cadastro de funcionário ativo nem de cliente nela.
   - **`admin_ou_gerente_sem_cadastro_de_funcionario`:** a pessoa tinha papel global de gestão e não tem cadastro de funcionário na loja.
   - **Como corrigir:** use os comandos do passo A5 no SQL editor, com o `user_id` e o `deposito_id` desta lista, e rode esta consulta de novo. Não use o app para isso agora: até o fim da parte D o app publicado ainda é o código antigo.

3. Confira os celulares das contas (I1). A `0052` (parte 7b) grava uma vez, em `app_metadata.telefones` de cada conta, os telefones e whatsapps dos cadastros de cliente e de funcionário ligados a ela, ou a lista vazia. Daí em diante só o servidor muda essa lista, e é só contra ela (e o celular do login) que o CPF de um cadastro em outra loja é conferido:

```sql
select count(*) filter (where raw_app_meta_data ? 'telefones') as contas_com_a_chave,
       count(*) filter (where jsonb_array_length(coalesce(raw_app_meta_data->'telefones', '[]'::jsonb)) > 0) as contas_com_celulares,
       count(*) filter (where exists (select 1 from public.clientes c where c.portal_usuario_id = u.id)
                           or exists (select 1 from public.funcionarios f where f.user_id = u.id)) as contas_ligadas,
       count(*) as contas
from auth.users u;
```

   - `contas_com_a_chave` tem que ser igual a `contas`.
   - `contas_com_celulares` tem que ser perto de `contas_ligadas`. Fica menor só pelas contas ligadas a cadastros sem celular nenhum. Quem ficar sem celular e perder uma loja volta pelo "Adicionar celular ao acesso" (roteiro de uso, "Cliente que deixou de ver uma loja").
   - Se o B2 parou com `permission denied for table users`, o SQL editor não pôde gravar em `auth.users`. Nada foi aplicado (é uma transação só): mande a mensagem ao Claude.

## Parte C — teste rápido com o app atual (antes do merge)

Neste momento o banco já é o novo, mas o código publicado ainda é o antigo. Confira em entregasrj.lovable.app que o básico não quebrou:

1. O Master entra pelo CPF e abre o painel.
2. Alguém da equipe entra e abre a tela de vendas.
3. O cardápio público `/<slug-da-loja>` carrega sem login.

Até o fim da parte D, o app antigo com o banco novo tem estes problemas conhecidos, aceitos pelo spec por serem curtos:

- **Pedido de cliente logado** fica fora do ar. O app antigo grava o pedido direto pelo navegador, e o banco novo não deixa mais.
- **Nomes de outras pessoas** (de quem atendeu, de quem lançou, da equipe) podem aparecer vazios ou faltando. O app antigo lê `profiles` direto, e o banco novo só mostra os perfis permitidos pelo nível.
- **Quem tinha papel global de admin ou gerente, mas tem cargo de equipe na loja,** continua vendo no menu as telas de gestão (o app antigo decide o menu pelo papel global). Ao abrir ou salvar nelas, recebe "Você não tem permissão para isso." ou listas vazias. Isso é o banco novo funcionando.
- **Entregador cai no layout da equipe** em vez de `/portal`. O `useAuth` antigo descobre o cargo lendo `funcionarios` direto pelo navegador, e o banco novo só deixa o gerente ler essa tabela. Sem o cargo, o app antigo não sabe que a pessoa é entregador. As entregas dele continuam no banco e reaparecem em `/portal/entregas` com o código novo.
- **Caixa perde o botão "Novo cliente"** (tela Clientes), pelo mesmo motivo: o app antigo só mostra o botão quando lê o cargo "Caixa" em `funcionarios`.
- **Envio de imagem (logo, categoria, produto) falha no app antigo.** Pela `0055`, a equipe só grava imagens dentro da pasta da loja ativa (`<deposito_id>/...`), e só o gerente grava o logo. O app antigo grava fora dessa pasta. As imagens que já existem continuam aparecendo; com o código novo, trocar uma imagem cria um arquivo novo na pasta da loja (o antigo fica só para leitura).
- **Caixa não consegue escolher entregador** ao criar ou editar uma entrega: a lista de entregadores do app antigo também vem de `funcionarios`, e chega vazia. Durante a janela, um gerente faz a atribuição.
- **Contas criadas pelo app antigo durante a janela ficam com `profiles.cpf` vazio.** O cadastro antigo manda o CPF só nos metadados da conta, e o `handle_new_user` novo ignora os metadados (de propósito: assim ninguém se apropria do CPF de outra pessoa). A conta entra normalmente (o login usa o e-mail `<cpf>@gestao.local`), e o código novo já lê o CPF do e-mail quando o perfil está vazio. Mesmo assim, preencha o perfil no passo D, item 3 (o "acerto do CPF").

Se algo grave quebrar aqui, vá para "Se der problema". O código ainda não está na `main`, então basta rodar o script de volta.

## Parte D — juntar na `main`

Faça logo depois da parte C, para a janela entre o banco e o código ser curta. No PowerShell:

```powershell
cd "$env:USERPROFILE\OneDrive\Área de Trabalho\entregas"
git fetch origin
git log --oneline seguranca-acessos..origin/main
```

**Se essa lista vier com algo**, a `main` mudou durante a janela (alguém usou o Lovable). Não faça o merge ainda:

1. Pare e anote os commits listados.
2. Veja se algum deles traz migração:

   ```powershell
   git diff --stat seguranca-acessos...origin/main -- drizzle/migrations
   ```

3. **Se trouxe migração `0049` ou maior:** volte o banco (seção "Se der problema", passos 2 e 3; o código ainda não está na `main`). Depois chame o Claude para renumerar e recomeçar da parte A.
4. **Se não trouxe:** traga a `main` para o branch e rode os testes de novo:

   ```powershell
   git switch seguranca-acessos
   git merge origin/main
   bun test
   bunx tsc --noEmit
   bash scripts/db-local/reset.sh
   bash scripts/db-local/test.sh tests/acessos.sql
   ```

   - Se o merge der conflito ou algum teste falhar, pare e chame o Claude. O banco do Lovable fica como está, e o app antigo segue com os problemas da parte C.
   - Se tudo passar (`0 fail`, nenhum erro do `tsc` e "Todos os testes passaram."), volte ao começo desta parte D.

Se a lista vier vazia:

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
2. **D1. Conferir o banco depois da sincronização.** O Lovable pode ter rodado as migrações de novo ao receber o código. Siga o passo D1 abaixo antes de qualquer outra coisa.
3. **Acerto do CPF das contas criadas na janela** (parte C, último item). Depois do D1, rode no SQL editor:

   ```sql
   update public.profiles p
      set cpf = substring(p.email from 1 for 11)
    where p.cpf is null
      and p.email ~ '^\d{11}@gestao\.local$'
      and not exists (select 1 from public.profiles o
                       where regexp_replace(coalesce(o.cpf, ''), '\D', '', 'g') = substring(p.email from 1 for 11))
   returning p.id, p.nome, p.email, p.cpf;
   ```

   - Só alcança perfis sem CPF cujo e-mail de login é `<11 dígitos>@gestao.local`, ou seja, o CPF que a própria pessoa digita para entrar. Contas de celular (`tel...@`) ficam como estão.
   - Pode vir 0 linhas (ninguém se cadastrou na janela), e está certo.
   - Depois, rode `select p.id, p.nome, p.email from public.profiles p where p.cpf is null and p.email ~ '^\d{11}@gestao\.local$';`. Tem que vir vazio. Se vier alguma linha, outro perfil já tem aquele CPF: mande ao Claude.
   - No teste local, uma conta criada como o app antigo cria (e-mail `<cpf>@gestao.local`, CPF só nos metadados) ficou com `profiles.cpf` vazio, e este comando a preencheu com o CPF do e-mail.
4. **Recarregar o app em todo aparelho.** Avise todo mundo (Roberto, equipe e entregadores) para fechar e abrir de novo o app ou o PWA (no celular, fechar de vez e abrir; no navegador, Ctrl+Shift+R). Até recarregar, o aparelho continua com o código antigo. Faça isso antes da parte E.
5. **Tipos do banco.** `src/integrations/supabase/types.ts` precisa ser regenerado a partir do banco novo.
   - O Lovable costuma fazer isso sozinho quando ele mesmo cria uma migração. Com a migração aplicada por fora, peça no chat do Lovable: "Regenere `src/integrations/supabase/types.ts` a partir do banco atual, sem mudar mais nada."
   - Se ele não fizer, o Claude pode gerar os tipos a partir do banco local, que tem a mesma estrutura, com `npx supabase@2 gen types typescript --local --workdir scripts/db-local --schema public`.
6. **Pendências depois da regeneração** (não remover antes): os casts provisórios marcados `TODO(Task 11)` podem sair. São estes:
   - `src/hooks/useAuth.tsx:23`: `meu_nivel`, `sou_master` e `sou_entregador`;
   - `src/hooks/useDepositoAtual.tsx:29`: `nivel_usuario`;
   - `src/lib/acesso.server.ts:10`: `meu_nivel`, `sou_master` etc.;
   - `src/lib/acesso.server.ts:124` e `src/lib/acesso.server.ts:217`: `cargos.nivel`;
   - `src/lib/empresa-publica.ts:36`: `empresa_config_publica`;
   - `src/lib/equipe-resumo.ts:21`: `equipe_resumo`;
   - `src/routes/_authenticated/cargos.tsx:45`: `cargos.nivel`;
   - `src/routes/_authenticated/portal.pedidos.tsx:151`: `cliente_historico`.

### D1. Conferir o banco depois da sincronização

Faça depois que o Lovable publicar o merge e antes da parte E.

1. Rode de novo a consulta do A1. Agora o esperado é:
   - as sete linhas "existe" com `true`;
   - **histórico do drizzle**: `não existe` (como no A1), ou `ultima` = `1797190700000` e `do_bloco1` = `8`, com `total` = o total anotado no A1 mais 8;
   - **histórico do supabase**: `não existe`, ou `do_bloco1` = `0`.

   Rode de novo também a consulta do dono das funções do A1. Esperado: de novo uma linha só, com `postgres` (agora com mais funções). Se aparecer outro dono, o Lovable criou funções com outro papel ao sincronizar; elas não nascem fechadas pela `0056`. Mande o resultado ao Claude antes da parte E.

   Se `do_bloco1` passar de 8 no drizzle, ou de 0 no supabase, o Lovable rodou as migrações de novo ao sincronizar. Isso sozinho não é problema. No teste local, rodar as oito de novo, em ordem, sobre o banco já migrado não mudou nada: o export ficou idêntico, e os dados também, inclusive o nível escolhido nos cargos e a linha do Master. O que decide é o passo 2.

2. Rode `bloco1-exportar-estado.sql` (sem limite de linhas, como no A2). As linhas `0-resumo` têm que bater com a tabela do B3. Baixe como `bloco1-estado-lovable-depois-da-sincronizacao.csv` e confira a contagem de linhas como no A2, passo 3 (para o banco com o bloco, os dois números dão `1313`).

3. **Se bateu:** siga para o passo 3 da parte D (acerto do CPF; depois, recarregar os aparelhos).

4. **Se não bateu**, não siga para a parte E:
   1. Veja o resultado do passo 1.
   2. **Se as sete "existe" vierem `false`** (o bloco sumiu): as travas do B1 passam. Rode `%TEMP%\bloco1-aplicar.sql` como no B2 e confira de novo os passos 1 e 2.
   3. **Se o bloco existe** (o caso normal), o `bloco1-aplicar.sql` é recusado pela trava 1 ("O Bloco 1 já existe..."), e isso é o esperado. Rode uma vez o `%TEMP%\bloco1-reaplicar.sql`, montado no B1: são as oito migrações de novo, em ordem, sem as travas, com a mesma conferência final.
      - Para copiar o arquivo: `Get-Content "$env:TEMP\bloco1-reaplicar.sql" -Raw -Encoding UTF8 | Set-Clipboard` no PowerShell.
      - Depois confira de novo o passo 2.
   4. **Se ainda não bater**, ou se der erro: vá para "Se der problema" (o código já está na `main`, então comece pelo passo 1 de lá) e chame o Claude.
   5. Se aparecer `current transaction is aborted`, rode `ROLLBACK;` antes de qualquer outra coisa.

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

`bloco1-voltar.sql` desfaz as migrações `0049` a `0056`:

- devolve a execução padrão das funções novas (a `0056` a tirou de PUBLIC, anon e authenticated). Como na `0056`, isso só acontece rodando como `postgres`; com outro papel, sai o `WARNING` "Privilégios padrão do postgres não devolvidos" e o resto da volta segue;
- tira as políticas (inclusive as de imagens no storage, da `0055`), os gatilhos, as funções, a visão, os índices e a restrição criados pelo bloco;
- apaga as tabelas `super_admins` e `limites_consulta`, a coluna `cargos.nivel` e o tipo `nivel_acesso`;
- devolve a definição antiga de `has_role`, `is_admin_or_manager`, `is_caixa`, `is_super_admin`, `handle_new_user`, `atualizar_meu_cadastro`, das funções do caixa, fiado, entregador, GPS e Traccar e de `registrar_auditoria`;
- recria as políticas (inclusive as antigas do storage) e os grants de antes;
- tira as oito linhas do histórico do drizzle.

Não apaga dados do negócio (vendas, clientes, caixa, entregas, fiado). Também não tira a chave `telefones` de `app_metadata` das contas (gravada pela `0052`, parte 7b): o app antigo não a lê, e numa nova aplicação as contas que já a têm ficam como estão. Perdem-se só a linha do Master em `super_admins` (o Master volta a ser reconhecido pelo CPF), as contagens de `limites_consulta` e o nível escolhido em cada cargo. As imagens enviadas com o bloco no ar (nas pastas `<deposito_id>/`) ficam no storage. Roda numa transação e pode ser rodado de novo.

Ordem:

1. **Se o código novo já está na `main`**, primeiro desfaça na `main` tudo o que veio com ele. O código novo chama funções que o script apaga.
   1. Liste os commits feitos na `main` depois do merge do passo D. Por exemplo, a regeneração dos tipos (passo D5) ou a retirada dos casts `TODO(Task 11)` (passo D6):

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

   3. Espere o Lovable publicar a reversão.

2. Abra `docs/superpowers/runbooks/bloco1-voltar.sql`, copie o arquivo inteiro, cole no SQL editor e rode.
   - Avisos `NOTICE ... does not exist, skipping` são normais.
   - **Se der `ERROR`** (por exemplo, `cannot drop function sou_equipe() because other objects depend on it`, quando algo criado pelo Lovable depende de uma função do bloco): rode `ROLLBACK;`, não aplique mais nada e chame o Claude. O script roda numa transação, então nada foi alterado.
   - Se aparecer `current transaction is aborted`, rode `ROLLBACK;` antes de qualquer outra coisa.
   - Se aparecer `WARNING ... profiles.deposito_id tem linhas sem valor`, é porque contas criadas enquanto o bloco estava no ar ficaram sem loja principal. A coluna continua aceitando vazio. Corrija no passo 4.

3. Rode `bloco1-exportar-estado.sql` (sem limite de linhas) e baixe como `bloco1-estado-lovable-depois-da-volta.csv`.
   1. Compare o resumo com a tabela do A2 e rode o comando de comparação do A2, passo 5, com `$remoto` apontando para o arquivo novo. Tem que dar "Igual ao local.".
   2. Compare também com a foto que o próprio Lovable deu antes do bloco (A2):

      ```powershell
      $antes = "$env:USERPROFILE\Downloads\bloco1-estado-lovable-antes.csv"
      $depois = "$env:USERPROFILE\Downloads\bloco1-estado-lovable-depois-da-volta.csv"
      $linha = { "$($_.secao) | $($_.objeto) | $($_.hash)" }
      $a = Import-Csv $antes -Encoding UTF8 | ForEach-Object $linha
      $b = Import-Csv $depois -Encoding UTF8 | ForEach-Object $linha
      $dif = Compare-Object $a $b -CaseSensitive
      if (-not $dif) { 'Igual ao Lovable de antes.' } else {
        $dif | ForEach-Object { if ($_.SideIndicator -eq '<=') { "só antes:  $($_.InputObject)" } else { "só depois: $($_.InputObject)" } }
      }
      ```

      Esperado: `Igual ao Lovable de antes.`. Se aparecer diferença, mande a saída ao Claude.

4. **Contas criadas enquanto o bloco estava no ar.** O cadastro novo não grava `user_roles`, e o app antigo depende dessa tabela. Depois da volta, essas contas ficam sem papel nenhum.
   1. Veja quem são:

      ```sql
      select p.id, p.nome, p.email, p.created_at, p.deposito_id,
             case
               when exists (select 1 from public.funcionarios f join public.cargos c on c.id = f.cargo_id
                             where f.user_id = p.id and f.ativo and lower(btrim(c.nome)) = 'diretor') then 'admin'
               when exists (select 1 from public.funcionarios f join public.cargos c on c.id = f.cargo_id
                             where f.user_id = p.id and f.ativo and lower(btrim(c.nome)) = 'gerente') then 'manager'
               when exists (select 1 from public.funcionarios f where f.user_id = p.id and f.ativo) then 'staff'
               else 'cliente'
             end as papel_que_vai_ganhar
      from public.profiles p
      where not exists (select 1 from public.user_roles ur where ur.user_id = p.id)
        and regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') <> '12553244738'
      order by p.created_at;
      ```

   2. Se a lista estiver certa, grave os papéis:

      ```sql
      insert into public.user_roles (user_id, role)
      select p.id,
             (case
               when exists (select 1 from public.funcionarios f join public.cargos c on c.id = f.cargo_id
                             where f.user_id = p.id and f.ativo and lower(btrim(c.nome)) = 'diretor') then 'admin'
               when exists (select 1 from public.funcionarios f join public.cargos c on c.id = f.cargo_id
                             where f.user_id = p.id and f.ativo and lower(btrim(c.nome)) = 'gerente') then 'manager'
               when exists (select 1 from public.funcionarios f where f.user_id = p.id and f.ativo) then 'staff'
               else 'cliente'
             end)::public.app_role
      from public.profiles p
      where not exists (select 1 from public.user_roles ur where ur.user_id = p.id)
        and regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') <> '12553244738'
      on conflict (user_id, role) do nothing
      returning user_id, role;
      ```

   3. Se houve o `WARNING` de `profiles.deposito_id`, dê a essas contas a loja ativa ou a primeira loja ligada a elas e devolva o `NOT NULL`:

      ```sql
      update public.profiles p
         set deposito_id = coalesce(p.deposito_ativo_id,
                                    (select ud.deposito_id from public.usuario_depositos ud
                                      where ud.user_id = p.id order by ud.deposito_id limit 1))
       where p.deposito_id is null
      returning p.id, p.nome, p.deposito_id;

      alter table public.profiles alter column deposito_id set not null;
      ```

      Se o `alter table` der erro, ainda sobrou conta sem loja nenhuma. Mande ao Claude a lista de `select id, nome, email from public.profiles where deposito_id is null;`.

   4. Rode o passo 3 de novo. Ele continua igual, porque estes comandos só mexem em dados, e a coluna volta ao `NOT NULL` de antes.

Teste feito no banco local em 14/12/2026. Os quatro primeiros itens foram refeitos depois da revisão final, com as oito migrações, e de novo depois das decisões D1 a D5 (`atualizar_meu_cadastro` mudou na `0052`, e a volta ganhou a guarda do passo 0); os dois últimos são da primeira rodada (as mudanças da revisão não mexem nesses comandos):

- **Banco completo, com o seed → volta:** o export ficou idêntico ao do banco só até a `0048` (arquivo inteiro igual, byte a byte). As contagens de vendas, itens, clientes, fiado, entregas, caixa, funcionários, cargos, perfis, produtos e arquivos do storage não mudaram.
- **Volta rodada duas vezes:** mesmo resultado.
- **Banco até a `0048` montado com fim de linha LF, como o do Lovable:**
  - deu o mesmo export do banco local;
  - a aplicação montada pelo B1 rodou sem erro e deu o mesmo export do banco completo;
  - uma segunda aplicação foi recusada pela trava 1;
  - a volta deixou o banco idêntico ao de antes, com o histórico do drizzle de volta à `0048`.
- **As oito rodadas de novo sobre o banco já migrado** (o arquivo `bloco1-reaplicar.sql` e também os oito arquivos puros, como o Lovable faria): sem erro, export idêntico e dados iguais, inclusive o nível alterado de um cargo, a linha do Master e as contagens de `limites_consulta`. O `bloco1-aplicar.sql` foi recusado pela trava 1.
- **Passo A5:** corrigiu uma conta sem acesso antes de aplicar (cargo Diretor, virou `admin` depois do bloco) e duas depois (ligando um cadastro existente e criando um novo).
- **Volta com contas criadas durante o bloco:** apareceu o `WARNING` de `profiles.deposito_id`. Os comandos do passo 4 deram os papéis e a loja, e o export voltou a ficar idêntico ao de antes.

## Ações que só você pode fazer

- **Trocar senhas.** Troque já a senha do Master e a da conta do Roberto. As duas aparecem fixas nas migrações antigas de `supabase/migrations/` (de junho de 2026), que estão no repositório.
- **Cadastro público.** Confira no Lovable (Users → configurações de autenticação) se o cadastro público por e-mail está ligado.
  - Desligue se o app não precisar. Hoje as contas são criadas pelo servidor (equipe e clientes).
  - Com o novo `handle_new_user` isso deixou de ser perigoso, mas é melhor saber (spec §12).
- **Chave de serviço.** Confirme que o ambiente do servidor no Lovable tem `SUPABASE_SERVICE_ROLE_KEY`. O login pelo celular (a chave da escolha de login é derivada dela) e as funções do servidor dependem dela.

## Regras que ficam para depois

- **Funções novas.** Toda função nova leva `REVOKE ALL ... FROM PUBLIC, anon, authenticated` e um `GRANT EXECUTE` explícito (a `service_role`, se for só do servidor), e entra na lista permitida de `tests/acessos.sql`. Desde a `0056`, a função que esquecer o `GRANT` nasce fechada para o navegador.
- **Tabelas novas.** Toda tabela operacional nova usa as políticas por nível. As duas regras estão no `AGENTS.md`.
- **Nunca reaplicar a `0052` sozinha** (ver B2).
- **Nunca rodar `drizzle-kit push` nem `generate`.** O `drizzle/schema.ts` está vazio, e o drizzle mandaria apagar tudo.

## Testes SQL que já falhavam antes do bloco

Estes testes falham no banco local desde antes da Task 10. Não são causados pelo bloco:

- `tests/cargos-defaults.sql` termina com "division by zero";
- `tests/entrega-avisos.sql` termina com "No finalized delivery and subscribed courier available to verify reminders".
