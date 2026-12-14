# Bloco 1 — Segurança e níveis de acesso: plano de execução

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer o banco e o servidor aplicarem um nível de acesso por loja (admin, gerente, equipe, entregador, cliente), com Master numa tabela própria, e fechar os furos levantados na revisão sem quebrar o uso atual.

**Architecture:**
- O nível sai de `cargos.nivel` (para quem tem cadastro de funcionário) ou do cadastro de cliente ligado ao usuário, sempre na loja ativa.
- As políticas do banco e as funções do servidor consultam uma única função de nível. `has_role` e `is_admin_or_manager` são redefinidas em cima dela, então quem já chama essas duas passa a respeitar o nível sem precisar ser reescrito.
- Tudo é provado num Supabase local (Docker) com uma matriz de acesso automatizada, antes de ir para o Lovable Cloud.

**Tech Stack:**
- Postgres/Supabase (RLS, funções `SECURITY DEFINER`, `realtime.send`) e Supabase CLI no Docker.
- TanStack Start: server functions com `requireSupabaseAuth` e `supabaseAdmin`.
- React 19, `bun test`.

**Spec:** `docs/superpowers/specs/2026-12-14-seguranca-acessos-design.md`

## Global Constraints

- **Branch:** `seguranca-acessos`. Nada vai para a `main` antes da Task 11 (a `main` sincroniza com o Lovable).
- **Migrações:**
  - Ficam em `drizzle/migrations/NNNN_<nome>.sql`, com entrada em `drizzle/migrations/meta/_journal.json`: próximo `idx`, `tag` igual ao nome do arquivo sem `.sql`, `when` em epoch ms crescente e o mesmo formato das entradas existentes.
  - Começam em `0049`. Antes do merge, renumere se o Lovable tiver criado `0049+` na `main`.
  - **Toda migração é idempotente:** `CREATE OR REPLACE`, `IF NOT EXISTS`, `DROP POLICY IF EXISTS` antes de `CREATE POLICY`, `ON CONFLICT DO NOTHING`.
  - Nunca editar migração antiga.
  - Nunca rodar `drizzle-kit push` nem `generate`: o `schema.ts` vazio mandaria apagar tudo.
- **Funções `SECURITY DEFINER`:** sempre com `SET search_path = public`, e nas políticas sempre chamadas como `(select public.fn())`.
- **Funções usadas dentro de políticas** continuam executáveis por `authenticated`, e por `anon` se alguma política `anon` as usa. Sem isso, a política quebra.
- **AGENTS.md:** não editar `supabase/config.toml`, que é do Lovable. O banco local usa a sua própria pasta em `scripts/db-local/`.
- **Pacotes:** o Bun é instalado como ferramenta global e o Supabase CLI roda com `npx supabase@2`, sem dependência nova no `package.json`. O guard de 24h do `bunfig.toml` continua como está.
- **Mensagens de erro ao usuário:** em português. Para permissão negada, use exatamente `Você não tem permissão para isso.`
- **Mapeamento de cargos padrão para nível:**
  - Diretor → `admin`;
  - Gerente → `gerente`;
  - Caixa, Atendente, Auxiliar de Serviços Gerais → `equipe`;
  - Entregador → `entregador`;
  - qualquer outro → `equipe`.
- **Commits:** em português, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Use `git add` por caminho, nunca `git add -A`.

## Review Focus

1. **Pessoa que é cliente numa loja e funcionária em outra:** ao trocar a loja ativa, o nível acompanha a loja (cliente numa, equipe na outra). Teste em `tests/acessos.sql`, Task 4.
2. **Entregador com entregas em duas lojas:** continua listando, aceitando e atualizando o GPS nas duas (decisão 0032). Teste na Task 5.
3. **Master sem cadastro de funcionário numa loja:** continua operando qualquer loja como admin. Teste na Task 2.
4. **Telas públicas sem login** (cardápio `/$slug`, `/pedidos/$slug`, `/rastrear/$token`): continuam carregando depois de revogar o acesso de `anon` às funções. Teste na Task 5 (lista de `anon`) e conferência manual na Task 10.
5. **Funcionário desativado** (`funcionarios.ativo = false`): perde o acesso de equipe na hora; se também tem cadastro de cliente, vira cliente. Teste na Task 2.

---

### Task 1: Banco local e base de testes

**Files:**
- Create: `scripts/db-local/supabase/config.toml` (`project_id = "entregas-local"`; demais valores padrão do CLI)
- Create: `scripts/db-local/reset.sh`
- Create: `scripts/db-local/test.sh`
- Create: `scripts/db-local/seed.sql`
- Create: `tests/acessos.sql`
- Modify: `.gitignore` (adicionar `scripts/db-local/supabase/migrations/` e `scripts/db-local/supabase/.temp/`)

**Interfaces:**
- Produces:
  - `bash scripts/db-local/reset.sh`: apaga e recria o banco local com todas as migrações e o seed.
  - `bash scripts/db-local/test.sh [arquivo.sql…]`: roda cada SQL de teste com `psql -v ON_ERROR_STOP=1` dentro de uma transação desfeita no final, e sai com código ≠ 0 na primeira asserção falha.
  - Pessoas fixas do seed (UUIDs abaixo) e o helper `pg_temp.como(persona text)` / `pg_temp.esperar(ok boolean, rotulo text)`, definidos no topo de cada arquivo de teste.

- [ ] **Step 1: Instalar o Bun e conferir as ferramentas.**
  - Rode `powershell -c "irm bun.sh/install.ps1 | iex"`.
  - Depois rode `bun --version`, `npx supabase@2 --version` e `docker info --format '{{.ServerVersion}}'`.
  - Esperado: três versões impressas.
- [ ] **Step 2: Escrever o `reset.sh`.**
  1. Recria `scripts/db-local/supabase/migrations/` copiando `supabase/migrations/*.sql` com o nome original.
  2. Copia cada `drizzle/migrations/NNNN_*.sql` como `20261020000NNN_<nome>.sql`, para que todas fiquem depois das antigas e na ordem `NNNN`.
  3. Roda `npx supabase@2 start --workdir scripts/db-local` e depois `npx supabase@2 db reset --workdir scripts/db-local`.
  4. Aplica o `seed.sql` com `psql` na URL que `supabase status -o env` informa.
- [ ] **Step 3: Rodar `bash scripts/db-local/reset.sh` até todas as migrações aplicarem.**
  - Se alguma migração antiga falhar num banco vazio (por exemplo, `UPDATE` em usuário que não existe, ou uma extensão), corrija **só no script**, com um pré-passo SQL documentado em comentário. Nunca altere a migração.
  - Esperado: `Finished supabase db reset` sem erro.
- [ ] **Step 4: Escrever o `seed.sql`.**
  - Duas lojas:
    - L1 `00000000-0000-0000-0000-0000000000a1`, slug `loja-um`;
    - L2 `00000000-0000-0000-0000-0000000000a2`, slug `loja-dois`.
  - Pessoas, com `auth.users` e `profiles` inseridos direto, senha `teste123` via `crypt`:

    | persona | UUID final | perfil |
    |---|---|---|
    | `master` | `…b0` | CPF `125.532.447-38` |
    | `admin1` | `…b1` | funcionário L1, cargo Diretor |
    | `gerente1` | `…b2` | funcionário L1, cargo Gerente |
    | `caixa1` | `…b3` | funcionário L1, cargo Caixa |
    | `entregador1` | `…b4` | funcionário L1 **e** L2, cargo Entregador nas duas |
    | `caixa2` | `…b5` | funcionário L2, cargo Caixa |
    | `clienteA` | `…c1` | cliente L1, com `portal_usuario_id` |
    | `clienteB` | `…c2` | cliente L1 |
    | `clienteAmbas` | `…c3` | cliente L1 e L2 |
    | `misto` | `…c4` | cliente L1, funcionário L2 cargo Atendente |
    | `exfunc` | `…c5` | funcionário L1 `ativo=false` e cliente L1 |

  - Vincule todos em `usuario_depositos` às suas lojas. Mantenha `user_roles` como o sistema antigo gravaria (Diretor/Gerente → `admin`/`manager`, clientes → `cliente`, demais → `staff`), para a matriz mostrar a mudança.
  - Dados mínimos por loja: um produto, uma venda finalizada de clienteA e uma de clienteB, um lançamento de fiado de cada, um `pedidos_app` de cada, uma entrega da venda de clienteA com `entregador1`, e uma linha de `pagamentos`.
- [ ] **Step 5: Escrever a matriz em `tests/acessos.sql`, ainda sem as regras novas.**
  - `pg_temp.como(p)` faz `set local role` (`anon` ou `authenticated`) e `set local request.jwt.claims` com `sub` e `role`. Também aceita a forma `como(p, loja)`, que antes faz `update profiles set deposito_ativo_id = loja` como `postgres`.
  - Para cada linha da tabela da seção 4 do spec, a matriz conta as linhas visíveis por pessoa e tenta inserir, alterar e apagar dentro de `savepoint`, comparando com o esperado. Exemplos obrigatórios:
    - `como('clienteA')`: `select count(*) from vendas` = 1 (só a dela); `update produtos set preco_venda = 0` afeta 0 linhas; `insert into caixa_movimentos` falha; `select count(*) from funcionarios` = 0; `select count(*) from cliente_lancamentos` = 1.
    - `como('caixa1')`: `select count(*) from pagamentos` = 0; `update cargos …` afeta 0; `select count(*) from vendas` = 2.
    - `como('gerente1')`: lê `pagamentos` (1) e `funcionarios`.
    - `como('anon')`: `select count(*) from clientes` = 0; `select count(*) from empresa_config` = 0.
    - `como('caixa2')`: não vê nada de L1.
- [ ] **Step 6: Rodar `bash scripts/db-local/test.sh tests/acessos.sql`.**
  - Esperado: **FALHA** já nas primeiras asserções de cliente (hoje o cliente vê as 2 vendas). Isso prova que a matriz pega o furo.
- [ ] **Step 7: Commit.** Mensagem: `Banco local no Docker e matriz de acesso (falhando no estado atual)`.

### Task 2: Níveis de acesso e Master

**Files:**
- Create: `drizzle/migrations/0049_niveis_acesso.sql`
- Modify: `drizzle/migrations/meta/_journal.json`
- Test: `tests/acessos.sql` (seção "níveis")

**Interfaces:**
- Produces (SQL):
  - Tipo `public.nivel_acesso` com os valores `'admin','gerente','equipe','entregador','cliente'`.
  - `cargos.nivel nivel_acesso NOT NULL DEFAULT 'equipe'` com `CHECK (nivel <> 'cliente')`.
  - Tabela `public.super_admins(user_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE, criado_em timestamptz NOT NULL DEFAULT now())`, com RLS ligada e sem políticas.
  - `public.nivel_usuario(_user_id uuid, _deposito_id uuid) RETURNS nivel_acesso`: o nível do cargo de um funcionário `ativo` daquela loja (por `user_id`) ou, se não houver, `'cliente'` quando existe `clientes` com `portal_usuario_id = _user_id` naquela loja. Fora isso, `NULL`.
  - `public.meu_nivel() RETURNS nivel_acesso`: `nivel_usuario(auth.uid(), deposito_ativo(auth.uid()))`, ou `'admin'` se `sou_master()`.
  - `public.sou_master() RETURNS boolean`, `public.sou_equipe() RETURNS boolean` (admin, gerente, equipe ou master), `public.sou_gerente() RETURNS boolean` (admin, gerente ou master).
  - Redefinidas por cima do nível na loja ativa do usuário, com as mesmas assinaturas:
    - `is_super_admin(uuid)`: consulta `super_admins`.
    - `has_role(uuid, app_role)`: `'admin'`→admin; `'manager'`→gerente; `'staff'`→equipe ou entregador; `'cliente'`→cliente.
    - `is_admin_or_manager(uuid)` e `is_caixa(uuid)`.
  - View `public.acessos_pendentes(user_id, deposito_id, motivo)`: vínculos sem nível, e `admin`/`manager` globais sem cadastro de funcionário na loja. Executa só com `service_role`.

- [ ] **Step 1: Escrever no `tests/acessos.sql` os testes da seção "níveis".**
  - `nivel_usuario` de cada pessoa por loja: admin1/L1 = `admin`; entregador1/L2 = `entregador`; misto/L1 = `cliente` e misto/L2 = `equipe`; exfunc/L1 = `cliente`; clienteB/L2 = `NULL`.
  - `como('master','L2')` → `meu_nivel()` = `admin`.
  - Depois de `update profiles set cpf='12553244738' where id = clienteA` como postgres, `sou_master()` para clienteA continua `false`.
  - Inserir uma loja nova pelo mesmo caminho do app (`criar_deposito`) cria os seis cargos com o nível do mapeamento.
- [ ] **Step 2: Rodar o teste.** Esperado: FALHA com `function public.nivel_usuario does not exist`.
- [ ] **Step 3: Implementar `0049_niveis_acesso.sql`.**
  1. Preencher `cargos.nivel` pelo mapeamento e atualizar `inicializar_cargos_deposito` para gravar o nível.
  2. Preencher `funcionarios.user_id` por CPF quando estiver vazio.
  3. Inserir em `super_admins` o usuário cujo `profiles.cpf` sem pontuação é `12553244738`. Remover o CPF fixo de `is_super_admin`.
  4. Criar as funções e a view da seção Interfaces.
  5. Criar índices `funcionarios(user_id, deposito_id)` e `clientes(portal_usuario_id, deposito_id)`.
  6. `GRANT EXECUTE` das funções de nível para `authenticated`.
- [ ] **Step 4: Rodar `reset.sh` e `test.sh tests/acessos.sql`.** Esperado: a seção "níveis" passa; as seções das próximas tasks ainda falham.
- [ ] **Step 5: Commit.** Mensagem: `Nível de acesso por loja a partir do cargo e Master por tabela`.

### Task 3: Perfil protegido

**Files:**
- Create: `drizzle/migrations/0050_perfil_protegido.sql`
- Modify: `drizzle/migrations/meta/_journal.json`
- Test: `tests/acessos.sql` (seção "perfil")

**Interfaces:**
- Consumes: `sou_master()` (Task 2).
- Produces: um gatilho `BEFORE UPDATE` em `profiles` que levanta `Você não tem permissão para isso.` quando `cpf`, `email` ou `must_change_password` mudam e `auth.role()` não é `service_role`. Também `REVOKE UPDATE ON profiles FROM authenticated` seguido de `GRANT UPDATE (nome, deposito_ativo_id) ON profiles TO authenticated`.

- [ ] **Step 1: Escrever os testes da seção "perfil".**
  - `como('clienteA')`:
    - `update profiles set cpf='12553244738' where id=auth.uid()` → erro;
    - `update profiles set deposito_ativo_id = L1 where id=auth.uid()` → ok;
    - `update profiles set nome='x' where id = clienteB` → 0 linhas.
  - `como('gerente1')`: `update profiles set nome='x' where id = caixa1` → 0 linhas, porque a política "Atualiza próprio profile" agora só permite o próprio perfil.
- [ ] **Step 2: Rodar o teste.** Esperado: FALHA (hoje a troca de CPF passa).
- [ ] **Step 3: Implementar `0050_perfil_protegido.sql`.**
  - Recriar a política de UPDATE de `profiles` com `USING (id = auth.uid())` e `WITH CHECK (id = auth.uid())`.
  - Criar o gatilho e trocar os grants por coluna, como em Interfaces.
  - Os caminhos do servidor que gravam esses campos já usam `supabaseAdmin` (`usuarios.functions.ts:296`, `depositos.functions.ts:97`, `cadastro-publico.functions.ts:178`).
- [ ] **Step 4: Rodar `reset.sh` e `test.sh tests/acessos.sql`.** Esperado: a seção "perfil" passa.
- [ ] **Step 5: Commit.** Mensagem: `Perfil: usuário só altera nome e loja ativa`.

### Task 4: Políticas por nível

**Files:**
- Create: `drizzle/migrations/0051_politicas_por_nivel.sql`
- Modify: `drizzle/migrations/meta/_journal.json`
- Test: `tests/acessos.sql` (seção "tabelas")

**Interfaces:**
- Consumes: `meu_nivel()`, `sou_equipe()`, `sou_gerente()`, `deposito_ativo(uuid)` (Task 2).
- Produces:
  - `public.equipe_resumo() RETURNS TABLE(id uuid, nome text, cargo_id uuid, cargo_nome text, nivel nivel_acesso, ativo boolean, user_id uuid)`: funcionários da loja ativa; só para `sou_equipe()`, senão devolve vazio.
  - `public.empresa_config_publica(_deposito_id uuid) RETURNS jsonb`. Chaves: `nome`, `logo_url`, os campos de endereço, os campos de taxa e faixas de entrega, `bloqueado`, `mensagem_bloqueio`. Os nomes reais vêm de `empresa_config` e do que `SystemBlockGate` e `portal.pedido.tsx` leem. Fica disponível para `anon` e `authenticated`.
  - `public.cliente_historico() RETURNS jsonb`: compras do cliente logado na loja ativa, com `numero`, `status`, `total`, `taxa_entrega`, `taxa_servico`, `desconto`, `forma_pagamento`, `finalizada_em`, `created_at`, `itens[{descricao, quantidade, preco_unitario, observacoes}]` e `entrega{status, entregador_primeiro_nome}`. Contém o mesmo que `portal.pedidos.tsx:153` lê hoje.
  - O gatilho `tg_catalogo_aviso`, `AFTER INSERT OR UPDATE OR DELETE` em `produtos`, `produto_tags`, `tags`, `categorias`, `subcategorias`, `empresa_config` e `caixa_sessoes`, que executa `realtime.send('{}'::jsonb, 'mudou', 'catalogo:' || deposito_id, false)`. O padrão é o mesmo de `rastreio_avisar_atualizacao` (0025:87), mas num canal público.

- [ ] **Step 1: Completar a seção "tabelas" do `tests/acessos.sql`** com toda a tabela da seção 4 do spec: cada grupo de tabelas × cada pessoa × select/insert/update/delete. Inclua:
  - Review Focus 1: o `misto` vê os dados da equipe em L2 e só os dele em L1.
  - Review Focus 5: o `exfunc` vê só os próprios dados em L1.
  - `equipe_resumo()` como caixa1 devolve os 5 funcionários de L1 (entregador1 conta); como clienteA, devolve 0.
  - `empresa_config_publica(L1)` como anon devolve o `nome`, e não tem a chave `cnpj`.
  - `cliente_historico()` como clienteA devolve 1 compra, com a descrição do produto e o primeiro nome do entregador.
- [ ] **Step 2: Rodar o teste.** Esperado: FALHA na seção "tabelas".
- [ ] **Step 3: Implementar `0051_politicas_por_nivel.sql`.**
  1. `DROP POLICY IF EXISTS` em todas as políticas atuais das tabelas da seção 4, inclusive `"Dep tenant all"`, as de 0017, a `anon` "empresa leitura dados públicos" e as de `pagamentos`, `tags` e do bucket `pagamentos`. Liste-as consultando `pg_policies` no banco local.
  2. Recriar as políticas:
     - **Operação:** `FOR ALL USING (deposito_id = (select deposito_ativo(auth.uid())) AND (select sou_equipe()))`.
     - **Gestão:** SELECT para `sou_equipe()` em `cargos` e `empresa_config`; escrita só com `sou_gerente()`. `funcionarios` com SELECT e escrita só para `sou_gerente()`; a equipe usa `equipe_resumo()`.
     - **Contas a pagar e auditoria:** `sou_gerente()`.
     - **Cliente:** SELECT nas próprias linhas, via `cliente_id IN (select id from clientes where portal_usuario_id = auth.uid() and deposito_id = deposito ativo)`. Em `cliente_enderecos`, também INSERT, UPDATE e DELETE nas próprias linhas.
     - `usuario_depositos` e `push_subscriptions`: só as próprias linhas.
  3. Criar as três funções e o gatilho.
- [ ] **Step 4: Rodar `reset.sh` e `test.sh` com todos os SQL de `tests/`.**
  - Esperado: `acessos.sql` passa nas seções "níveis", "perfil" e "tabelas".
  - Os SQL antigos (`isolamento-depositos.sql`, `fiado-autorizacao.sql`, etc.) passam ou falham só por depender de dados do banco real. Nesse caso, liste o motivo no commit; não os apague.
- [ ] **Step 5: Commit.** Mensagem: `Políticas por nível: cliente só vê o que é dele, gestão só para gerente`.

### Task 5: Permissões das funções do banco

**Files:**
- Create: `drizzle/migrations/0052_funcoes_permissoes.sql`
- Modify: `drizzle/migrations/meta/_journal.json`
- Test: `tests/acessos.sql` (seção "funções")

**Interfaces:**
- Consumes: Tasks 2 e 4.
- Produces:
  - **Execução de funções:**
    1. Revogar `EXECUTE` de `PUBLIC` e `anon` em todas as funções `SECURITY DEFINER` de `public`.
    2. Devolver a `anon` só o necessário:
       - `cardapio_publico`, `rastreio_publico`, `entregas_disponiveis`, `empresa_config_publica`;
       - os helpers usados em políticas `anon` remanescentes.
    3. Devolver a `authenticated` só o que o navegador chama: as funções de nível e as funções de `.rpc()` em arquivos de `src/` que não usam `supabaseAdmin`. O inventário atual tem `abrir_caixa`, `atualizar_meu_cadastro`, `caixa_responsaveis`, `cancelar_venda`, `cliente_telefone_cadastrado`, `definir_entregas_habilitadas`, `deposito_ativo`, `deposito_atual_usuario`, `empresa_config_email`, `entregador_*`, `fechar_caixa`, `finalizar_venda`, `gerar_codigo_produto`, `has_role`, `is_admin_or_manager`, `is_super_admin`, `produtos_importar`, `registrar_auditoria`, `registrar_pagamento_fiado`, `traccar_configurar`, `venda_reabrir_direto`, `vincular_pedido_app` e `cliente_historico`.
    4. Confira com `grep -rn '\.rpc(' src` e retire da lista o que só é chamado via `supabaseAdmin`. Ficam só com `service_role`, entre outros: `caixa_corrigir_autorizado`, `caixa_registro_versao`, `traccar_receber`, `entrega_aviso_consumir`, `entrega_avisos_tick`.
  - **Verificações dentro das funções:**
    - `exigir_deposito_ativo`: levanta `Você não tem permissão para isso.` se `auth.uid()` for nulo.
    - `registrar_auditoria`: com `auth.role() = 'authenticated'`, ignora `_user_id` e usa `auth.uid()`.
    - Revogar `INSERT` em `auditoria` de `authenticated`.
    - `finalizar_venda`, `fechar_caixa`, `abrir_caixa`, `registrar_pagamento_fiado`, `cancelar_venda` e `vincular_pedido_app`: exigem `sou_equipe()`.
    - Funções `entregador_*` e GPS (0025, 0032, 0034): exigem `nivel_usuario(auth.uid(), <deposito da entrega>) = 'entregador'`, e não mais "não ser cliente".
    - `atualizar_meu_cadastro`: exige `meu_nivel() = 'cliente'`.
  - **Cadastro de usuário:** `handle_new_user` deixa de ler `role` e `deposito_id` dos metadados e não grava `user_roles` nem `usuario_depositos`.

- [ ] **Step 1: Escrever os testes da seção "funções".**
  - `como('anon')`: `select finalizar_venda(...)` com UUID de venda real → erro de permissão; `select cardapio_publico('loja-um')` → ok.
  - `como('clienteA')`: `registrar_pagamento_fiado(...)` → erro; `insert into auditoria` → erro; `registrar_auditoria(... _user_id => gerente1 ...)` grava com `user_id = clienteA`.
  - `como('entregador1','L2')`: `entregador_minhas_entregas()` lista a entrega de L1 (Review Focus 2); `entregador_responder_entrega` na entrega de L1 → ok.
  - `como('caixa1')`: `entregador_responder_entrega` → erro.
  - `insert into auth.users` com `raw_user_meta_data = '{"role":"admin","deposito_id":"<L1>"}'` → `nivel_usuario(novo, L1)` é `NULL` e não existe linha em `user_roles` para ele.
- [ ] **Step 2: Rodar o teste.** Esperado: FALHA na seção "funções".
- [ ] **Step 3: Implementar `0052_funcoes_permissoes.sql`** conforme Interfaces.
- [ ] **Step 4: Rodar `reset.sh` e `test.sh` com todos os SQL de `tests/`.** Esperado: `acessos.sql` passa inteiro.
- [ ] **Step 5: Commit.** Mensagem: `Funções do banco: nada sensível sem login e conferência de nível`.

### Task 6: Funções do servidor conferem quem chama

**Files:**
- Create: `src/lib/acesso.shared.ts`
- Create: `src/lib/acesso.server.ts`
- Modify: `src/lib/usuarios.functions.ts`, `src/lib/cadastro-identidade.server.ts`, `src/lib/depositos.functions.ts`, `src/lib/cash-corrections.functions.ts`, `src/lib/tracking.functions.ts`, `src/lib/push.functions.ts`, `src/lib/traccar.functions.ts`, `src/lib/nfce.functions.ts`, `src/lib/cadastro-publico.functions.ts`, `src/lib/push-recipient.server.ts`
- Test: `tests/acesso.test.ts`

**Interfaces:**
- Produces, em `acesso.shared.ts`:
  - `type Nivel = "admin" | "gerente" | "equipe" | "entregador" | "cliente"`.
  - `nivelAtende(nivel: Nivel | null, exigido: "equipe" | "gerente", master: boolean): boolean`.
  - `podeResetarSenha(chamador: { nivel: Nivel | null; master: boolean }, alvo: { nivel: Nivel | null; master: boolean; mesmaLoja: boolean }): boolean`.
- Produces, em `acesso.server.ts`: `exigirNivel(supabase: SupabaseClient, exigido: "equipe" | "gerente"): Promise<{ userId: string; depositoId: string; nivel: Nivel | null; master: boolean }>`. Usa o client do usuário (`context.supabase`) com as RPCs `meu_nivel`, `sou_master` e `deposito_atual_usuario`. Quando não atende, lança `new Error("Você não tem permissão para isso.")`.
- Consumes: as RPCs das Tasks 2 e 5.

- [ ] **Step 1: Escrever `tests/acesso.test.ts`** (`bun:test`):
  - `nivelAtende("equipe","gerente",false)` → false.
  - `nivelAtende(null,"equipe",true)` → true.
  - `podeResetarSenha({nivel:"gerente",master:false},{nivel:"admin",master:false,mesmaLoja:true})` → false.
  - `podeResetarSenha({nivel:"gerente",master:false},{nivel:"equipe",master:false,mesmaLoja:false})` → false.
  - `podeResetarSenha({nivel:"admin",master:false},{nivel:"cliente",master:false,mesmaLoja:true})` → true.
  - `podeResetarSenha({nivel:"admin",master:false},{nivel:null,master:true,mesmaLoja:true})` → false.
  - `podeResetarSenha({nivel:null,master:true},{nivel:null,master:true,mesmaLoja:false})` → true.
- [ ] **Step 2: Rodar `bun test tests/acesso.test.ts`.** Esperado: FALHA (módulo não existe).
- [ ] **Step 3: Implementar `acesso.shared.ts` e `acesso.server.ts`.**
- [ ] **Step 4: Rodar `bun test tests/acesso.test.ts`.** Esperado: PASS.
- [ ] **Step 5: Aplicar `exigirNivel` e o escopo de loja nas funções do servidor.**
  - **Gerente, alvo só na loja ativa:** `editarCadastroSistema`, `criarUsuarioAuth`, `resetarSenhaUsuario` (busca do alvo restrita a `funcionarios`/`clientes` da loja ativa, mais `podeResetarSenha`) e `excluirUsuarioCompleto`. Substituir `assertAdminOrManager` por `exigirNivel`.
  - **Master:** `criarDeposito`, `editarDeposito`, `excluirDeposito` e `alterarStatusDeposito`. `criarDeposito` grava a pessoa indicada como funcionária com o cargo Diretor da loja nova.
  - **Equipe:** `listCashApprovers`, `authorizeCashCorrection`, `reabrirVendaDireto`, `applyCashCorrection`, `listarEntregasEquipe`, `listarEntregasEmRotaEquipe`, `prepararDestinoRastreio`, `notificarStatusEntrega`, `notificarEntregador`, `emitirNfce` e `cancelarNfce`.
  - **Entregador da entrega:** `estadoTraccar`, `configurarTraccar` e `sincronizarTraccarEntrega`, via `nivel_usuario`.
  - **Sem `exigirNivel` (já checam o próprio usuário):** `listarMinhasEntregas`, `alterarStatusEntregador`, `atualizarGpsEntrega`, `responderEntregaEntregador`, `listarAceitesPendentesEntregador` e `verPedidoEntregador`. Só troque checagens de `user_roles` por `nivel_usuario`.
  - **`editarCadastroEConta`:** retirar a busca da conta pelo e-mail derivado do CPF quando o alvo não pertence à loja ativa.
  - **`sincronizarDepositosCliente`:** ao ligar a pessoa a outras lojas, garante o cadastro de cliente com `portal_usuario_id`. Nunca cria vínculo de funcionário.
  - **`cadastrarClientePublico`, `criarUsuarioAuth` e `criarDeposito`:** gravam explicitamente `usuario_depositos` e o cadastro (cliente ou funcionário), já que o `handle_new_user` não faz mais isso. Param de gravar `user_roles`.
  - **`push-recipient.server.ts`:** trocar a checagem do papel `cliente` por `nivel_usuario(user, deposito) = 'cliente'`.
- [ ] **Step 6: Conferir os testes, o tipo e o build.**
  - Rode `bun test`; os 176 testes atuais continuam passando, mais os novos.
  - Rode `bunx tsc --noEmit` e `bun run build`.
  - Esperado: sem erro novo. Erros antigos de tipo, se houver, são listados e não corrigidos.
- [ ] **Step 7: Commit.** Mensagem: `Funções do servidor conferem nível e loja de quem chama`.

### Task 7: Buscas públicas com menos dados e limite de tentativas

**Files:**
- Create: `drizzle/migrations/0053_limite_consultas.sql`
- Modify: `drizzle/migrations/meta/_journal.json`, `src/lib/pedido-convidado.functions.ts`, `src/lib/auth-login.functions.ts`, `src/lib/auth-login.shared.ts`, `src/routes/auth.tsx`, `src/routes/portal.pedido.tsx` (só o trecho de identificação do visitante)
- Test: `tests/acesso.test.ts`, `tests/auth-login.test.ts`, `tests/acessos.sql` (seção "limite")

**Interfaces:**
- Produces:
  - **SQL:**
    - Tabela `public.limites_consulta(chave text, janela timestamptz, contagem int NOT NULL DEFAULT 0, PRIMARY KEY (chave, janela))`, com RLS ligada e sem políticas.
    - `public.consumir_limite(_chave text, _max int, _janela_seg int) RETURNS boolean`, só para `service_role`. Incrementa a janela corrente e devolve `contagem <= _max`.
  - **Em `acesso.shared.ts`:**
    - `primeiroNome(nome: string): string`.
    - `resumirEndereco(e: { logradouro?: string | null; bairro?: string | null }): string`, no formato `"<logradouro> · <bairro>"`, sem número nem complemento.
  - **Em `auth-login.functions.ts`:**
    - `resolverLoginIdentificador` passa a devolver `{ candidatos: { token: string; loja: string; nome: string }[] }`. O `nome` é o primeiro nome; não há CPF nem e-mail.
    - O `token` é um HMAC-SHA256 de `userId|exp`, assinado no servidor com uma chave derivada de `SUPABASE_SERVICE_ROLE_KEY` e com validade de 10 minutos.
    - Nova `entrarComCandidato({ token: string; senha: string }) → { access_token: string; refresh_token: string }`. Valida o token, busca o e-mail de acesso pelo admin, faz `signInWithPassword` num client anônimo do servidor e devolve a sessão. O navegador chama `supabase.auth.setSession`.
  - **`identificarCelularPedido`:** devolve `{ nome: primeiroNome, enderecos: { id: string; resumo: string }[] }`. O `enviarPedidoConvidado` passa a aceitar `enderecoId`: o endereço salvo é completado no servidor, conferindo que pertence ao cliente daquele celular naquela loja. O endereço novo continua indo completo.
  - **Limites:** 10 consultas por minuto por IP e 5 por minuto por celular, nas duas buscas e em `entrarComCandidato`. Acima do limite, a mensagem é `Muitas tentativas. Aguarde um minuto e tente de novo.`

- [ ] **Step 1: Escrever os testes.**
  - `primeiroNome("Déborah Calmon")` → `"Déborah"`.
  - `resumirEndereco({logradouro:"Rua A, 12", bairro:"Centro"})` → `"Rua A · Centro"`. O número sai mesmo quando vem junto do logradouro.
  - No `auth-login.test.ts`, ajuste o teste atual para o candidato mapeado não ter as chaves `cpf` nem `email`.
  - No SQL: `consumir_limite('x',2,60)` três vezes → `true, true, false`.
- [ ] **Step 2: Rodar `bun test` e `test.sh`.** Esperado: FALHA nos testes novos.
- [ ] **Step 3: Implementar** a migração, os helpers, as duas buscas, `entrarComCandidato` e os ajustes em `auth.tsx` e na identificação de `portal.pedido.tsx`.
- [ ] **Step 4: Rodar `bun test`, `test.sh` e `bun run build`.** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Buscas por celular sem dados pessoais e com limite de tentativas`.

### Task 8: Pedido do cliente logado pelo servidor e histórico

**Files:**
- Create: `src/lib/pedido.server.ts`
- Modify: `src/lib/pedido-convidado.functions.ts`, `src/routes/portal.pedido.tsx` (função de envio, por volta da linha 541), `src/routes/_authenticated/portal.pedidos.tsx`
- Test: `tests/pedido-servidor.test.ts`

**Interfaces:**
- Produces:
  - `pedido.server.ts`: `gravarPedidoValidado(admin, entrada: { depositoId: string; solicitante: { tipo: "cliente"; clienteId: string } | { tipo: "visitante"; clienteId: string } | { tipo: "funcionario"; funcionarioId: string }; itens: ItemPedido[]; endereco: EnderecoPedido; formaPagamento: string; trocoPara: number | null; taxaEntrega: number }): Promise<{ pedidoId: string }>`.
    - Contém as conferências que hoje estão em `enviarPedidoConvidado`: loja, `pode_pedir_app`, disponibilidade, preço de cada item, adicionais e taxa entre as faixas.
    - Grava `pedidos_app` e a `notificacoes` `novo_pedido_app`, com a mesma mensagem de `portal.pedido.tsx:551-555`.
    - `ItemPedido` e `EnderecoPedido` são os tipos que `enviarPedidoConvidado` já usa, movidos para cá.
  - `enviarPedidoConvidado` passa a chamar `gravarPedidoValidado`, sem mudar a assinatura.
  - Nova `enviarPedidoCliente`, com `requireSupabaseAuth`. Recebe `{ itens, enderecoId | endereco, formaPagamento, trocoPara, taxaEntrega }` e resolve o solicitante pela loja ativa:
    - nível `cliente` → o cadastro de cliente dele;
    - funcionário ativo → `funcionario`, com o endereço do cadastro da equipe, como em `portal.pedido.tsx:325`.
    - sem nível → `Você não tem permissão para isso.`
- Consumes: `cliente_historico()` (Task 4).

- [ ] **Step 1: Escrever `tests/pedido-servidor.test.ts`.**
  - Isole a conferência pura em uma função exportada `conferirItensPedido(itens, produtos)`, em `pedido.server.ts` ou num `pedido.shared.ts` se precisar.
  - Item com preço diferente dos dois preços do produto → erro `preço mudou, revise o carrinho`.
  - Item `gelada` com o preço `natural` continua aceito; o spec deixa isso para o Bloco 3.
  - Taxa fora das faixas configuradas, e diferente de 0 quando há faixas → erro.
- [ ] **Step 2: Rodar `bun test tests/pedido-servidor.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar.**
  - Criar `gravarPedidoValidado` e `enviarPedidoCliente`.
  - Trocar os dois `supabase.from(...).insert` de `portal.pedido.tsx` pela chamada a `enviarPedidoCliente`.
  - Trocar a leitura de `portal.pedidos.tsx:153` por `supabase.rpc("cliente_historico")`, mantendo a tela igual.
- [ ] **Step 4: Rodar `bun test` e `bun run build`.** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Pedido do cliente logado conferido no servidor; histórico por função`.

### Task 9: App usa o nível

**Files:**
- Modify: `src/hooks/useAuth.tsx`, `src/components/AppSidebar.tsx`, `src/routes/_authenticated/route.tsx`, `src/components/SystemBlockGate.tsx`, `src/hooks/useSystemBlocked.tsx`, `src/routes/_authenticated/{auditoria,cargos,clientes,configuracoes,equipe,produtos,selecionar-deposito,trocar-senha,pagamentos,entregas}.tsx`, `src/components/{MinhasEntregasConteudo,ReciboDialog}.tsx`, `src/hooks/useEntregadoresOnline.ts`, `src/routes/portal.pedido.tsx` (assinaturas de tempo real), `src/hooks/useRealtimeRefresh.ts`
- Test: `tests/acesso.test.ts` (menu)

**Interfaces:**
- Consumes: `meu_nivel`, `sou_master`, `equipe_resumo`, `empresa_config_publica` e o canal `catalogo:<deposito_id>` (Tasks 2 e 4).
- Produces:
  - `useAuth()` passa a devolver também `nivel: Nivel | null`.
  - `isMaster` vem de `sou_master()`.
  - `isAdminOrManager` = `nivelAtende(nivel, "gerente", isMaster)`.
  - `isCaixa` e `canRegister` = `nivelAtende(nivel, "equipe", isMaster)`.
  - `isEntregador` = `nivel === "entregador"`.
  - Saem a comparação por CPF e a leitura de `user_roles`.
  - `acesso.shared.ts`: `itensDeMenuPermitidos(nivel: Nivel | null, master: boolean): Set<string>`, com as chaves das rotas.

- [ ] **Step 1: Teste do menu.**
  - `itensDeMenuPermitidos("equipe", false)` não contém `equipe`, `cargos`, `configuracoes`, `pagamentos` nem `auditoria`, e contém `relatorios`, `caixa` e `pdv`.
  - `itensDeMenuPermitidos("gerente", false)` contém `pagamentos`.
- [ ] **Step 2: Rodar `bun test tests/acesso.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar.**
  - `useAuth` e o menu com `itensDeMenuPermitidos`.
  - Proteger as rotas de gestão em `route.tsx`, redirecionando para `/`. `isCliente` passa a ser `nivel === "cliente"`.
  - Campo "Nível de acesso" na tela Cargos: um select com Admin, Gerente, Equipe e Entregador, gravando em `cargos.nivel`.
  - Trocar as leituras de `funcionarios` feitas pela equipe (`entregas.tsx:100`, o join de `ReciboDialog.tsx:69` e `useEntregadoresOnline`) por `equipe_resumo()`. O nome do entregador no recibo vem de `equipe_resumo` pelo `entregador_id`.
  - `SystemBlockGate`, `useSystemBlocked` e as leituras de `empresa_config` feitas por cliente ou visitante passam a usar `empresa_config_publica`.
  - Em `portal.pedido.tsx` e nas telas públicas, `useRealtimeRefresh` escuta o canal `catalogo:<deposito_id>` (evento `mudou`) em vez de `postgres_changes` das tabelas do catálogo.
  - Ao sair (`AppSidebar.tsx:93` e `portal.tsx:60`), apagar a linha de `push_subscriptions` do endpoint deste aparelho antes do `signOut`.
- [ ] **Step 4: Rodar `bun test`, `bunx tsc --noEmit` e `bun run build`.** Esperado: PASS, sem erro novo.
- [ ] **Step 5: Commit.** Mensagem: `App usa nível de acesso e Master do banco; menu por nível`.

### Task 10: Teste de uso real no banco local

**Files:**
- Create: `.env.local` (ignorado pelo git; aponta `VITE_SUPABASE_URL`/`SUPABASE_URL` e as chaves para o banco local, conforme `supabase status`)
- Create: `docs/superpowers/runbooks/2026-12-14-bloco1-teste-de-uso.md`

- [ ] **Step 1: Subir o app no banco local.** Rode `bun run dev` com o `.env.local` e abra no Browser pane.
- [ ] **Step 2: Percorrer o roteiro e anotar ok ou falha por item no runbook.**
  - **caixa1:** abrir caixa, venda no balcão com 2 itens, comanda com 10%, venda no fiado para clienteA, sangria, fechar.
  - **gerente1:** criar uma entrega com entregador1, resetar a senha de caixa1, tentar resetar a de caixa2 (deve negar), mudar o nível de um cargo.
  - **entregador1:** aceitar, iniciar e entregar, nas lojas L1 e L2.
  - **Visitante em `/pedidos/loja-um`:** identificar pelo celular (só o primeiro nome e o endereço resumido), enviar o pedido.
  - **clienteA logado:** fazer pedido, ver o histórico com o nome do entregador, ver o fiado.
  - **master:** trocar para L2 e abrir o caixa.
  - **Público:** cardápio `/loja-um` e `/rastrear/<token>` carregam sem login.
- [ ] **Step 3: Corrigir as falhas** com teste antes (na matriz ou no `bun test`), cada uma no commit da sua área. Repetir o roteiro até tudo dar ok.
- [ ] **Step 4: Commit do runbook preenchido.** Mensagem: `Roteiro de uso real do bloco 1 no banco local`.

### Task 11: Preparar a aplicação no Lovable (executar só com OK do Ryan)

**Files:**
- Create: `docs/superpowers/runbooks/2026-12-14-bloco1-aplicar-lovable.md`
- Create: `docs/superpowers/runbooks/bloco1-exportar-estado.sql`
- Create: `docs/superpowers/runbooks/bloco1-voltar.sql`
- Modify: `AGENTS.md`

- [ ] **Step 1: `bloco1-exportar-estado.sql`.** Consultas de leitura para colar no SQL editor do Lovable Cloud: `pg_policies`, `information_schema.role_table_grants` e `routine_privileges` do schema `public`, `pg_get_functiondef` das funções `SECURITY DEFINER` e `version()`.
- [ ] **Step 2: `bloco1-voltar.sql`.** Recria as políticas, os grants e as definições de função de antes do bloco, extraídos do banco local antes da 0049. Para gerar, rode o `exportar-estado` no banco local sem as migrações 0049+ e converta o resultado em DDL.
- [ ] **Step 3: Runbook passo a passo.**
  1. Rodar o `exportar-estado` no Lovable e comparar com o local. Divergência → parar e avisar.
  2. Aplicar `0049`…`0053` numa transação pelo SQL editor.
  3. Repetir o roteiro da Task 10 em entregasrj.lovable.app.
  4. Juntar o branch na `main`.
  5. Em caso de problema, rodar `bloco1-voltar.sql`.
- [ ] **Step 4: Atualizar o AGENTS.md.** Adicionar uma decisão:
  - toda tabela operacional nova usa políticas por nível (`sou_equipe()`/`sou_gerente()` mais `deposito_ativo`) e linhas próprias para o cliente, nunca uma política só pela loja;
  - o Master é `super_admins`;
  - o nível vem de `cargos.nivel`.
- [ ] **Step 5: Commit.** Mensagem: `Runbook de aplicação no Lovable, script de volta e regra no AGENTS.md`.
- [ ] **Step 6: Parar e pedir ao Ryan o OK** para aplicar no banco do Lovable e juntar na `main`. Isso muda o banco compartilhado com o pai dele.
