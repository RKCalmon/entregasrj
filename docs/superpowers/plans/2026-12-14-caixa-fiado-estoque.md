# Bloco 2 — Caixa, fiado e estoque: plano de execução

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer toda gravação de venda, caixa, fiado e estoque passar por funções do banco que conferem as regras numa transação só, com pagamento dividido, fechamento de caixa só em dinheiro e um resumo único usado pela tela, pelo impresso e por Relatórios.

**Architecture:**
- Cada operação (venda aberta, finalizar, cancelar, reabrir, corrigir, abrir/fechar caixa, sangria, pagamento de fiado, ajuste de estoque, cortesia) é uma função `SECURITY DEFINER` que trava as linhas envolvidas e grava um livro só de acréscimos: `venda_pagamentos`, `caixa_movimentos` (com `forma`, `na_rua` e `estorno_de`), `cliente_lancamentos` e `estoque_movimentos`. Correção é sempre lançamento novo que compensa o anterior.
- Funções internas compartilhadas (`venda_lancar`, `venda_estornar`, `estoque_mover`, `caixa_calcular`, `autorizacao_consumir`) ficam só com `service_role`; as funções chamadas pela tela usam essas internas.
- O resumo do caixa é calculado no banco (`caixa_resumo`) e congelado em `caixa_sessoes.resumo` no fechamento. No fim, a equipe passa a só ler as tabelas de dinheiro e estoque, e um gatilho protege `produtos.estoque_atual`.

**Tech Stack:**
- Postgres/Supabase (RLS, funções `SECURITY DEFINER`, `extensions.digest`), banco local em Docker (`scripts/db-local/`).
- TanStack Start (server functions com `requireSupabaseAuth` e `supabaseAdmin`), React 19, React Query, `bun test`.

**Spec:** `docs/superpowers/specs/2026-12-14-caixa-fiado-estoque-design.md` (inclui a seção "Decisões depois da checagem do desenho", que também vale).

## Global Constraints

- **Branch:** `caixa-fiado-estoque`, criado a partir de `seguranca-acessos` (Bloco 1, ainda não juntado). Nada vai para a `main` antes da Task 13, e o Bloco 2 só vai para o Lovable depois que o Bloco 1 estiver aplicado e juntado na `main`.
- **Código mexido em paralelo:** outro agente ainda faz commits pequenos em `seguranca-acessos` (inclusive em `VendaEditor.tsx` e `CortesiaEditor.tsx`). Os números de linha citados aqui são de 14/12/2026; confira pelo trecho, não pela linha.
- **Migrações:**
  - Em `drizzle/migrations/NNNN_<nome>.sql`, com entrada em `drizzle/migrations/meta/_journal.json` no mesmo formato das existentes. Os `when` do bloco começam em `1797191000000` e sobem de `100000` em `100000`.
  - Números `0057` a `0064` (próximo livre depois da `0056` na hora de escrever). **Renumere no começo da execução se o Bloco 1 tiver criado a `0057` ou outra depois dela.**
  - Toda migração é idempotente (`CREATE OR REPLACE`, `IF NOT EXISTS`, `DROP ... IF EXISTS` antes de criar, `ON CONFLICT DO NOTHING`, backfill que só pega linhas ainda não migradas).
  - Nunca editar migração antiga. Nunca rodar `drizzle-kit push` nem `generate`.
  - Quando uma função muda de assinatura, a migração faz `DROP FUNCTION IF EXISTS <assinatura antiga>` antes do `CREATE`.
- **Funções:**
  - `SECURITY DEFINER` com `SET search_path = public`.
  - Toda função nova ou recriada: `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated;` e depois `GRANT EXECUTE` explícito, só para quem chama: `authenticated` nas chamadas da tela da equipe; nenhum grant extra nas internas (o `service_role` já executa, pela 0056). Nunca rodar de novo o laço de revoke da 0052.
  - Funções chamadas pela tela conferem `public.sou_equipe()` e a loja ativa (`public.exigir_deposito_ativo(<loja da linha>)`) antes de qualquer gravação.
  - Toda função nova chamada pela tela entra em `_auth_ok` em `tests/acessos.sql`, na mesma task que a cria. Nenhuma entra em `_anon_ok`.
  - O cliente e o entregador não ganham função nova.
- **Dinheiro:** contas em centavos com arredondamento meio-para-cima. No SQL, `numeric(12,2)` e `round(x, 2)`. No TypeScript, inteiros em centavos com `Math.round`. A taxa de serviço é `round((subtotal − desconto) × 0,10, 2)`, só em mesa.
- **Taxa de entrega da equipe:** a taxa pela faixa é calculada no servidor (`calcularTaxaEntregaVenda`, mesma regra do R24) e gravada por função só de `service_role`. Se a geocodificação falha, a taxa padrão da loja só é sugerida em `taxa_entrega`, e `taxa_entrega_calculada` fica nula (sem comparação de desconto). O navegador nunca manda `taxa_entrega_calculada`.
- **Datas de relatório:** sempre no fuso `America/Sao_Paulo`, inclusive o "hoje" padrão.
- **Mensagens:** em português. Permissão negada usa exatamente `Você não tem permissão para isso.`. Textos fixados pelo spec, usados como estão: `Dividir por N pessoas`, `+ outra forma`, `estoque do sistema: N`, `O cliente vai ficar com R$ X de crédito`, `Ajustar estoque`, `na rua com o entregador`, `dinheiro de entrega de caixa anterior`, `estornos de vendas de outros caixas`.
- **Dinheiro na rua:** o predicado "dinheiro de entrega ainda na rua" existe uma vez só no SQL, em `venda_dinheiro_na_rua(venda)` (Task 4), e todo ponto do SQL o chama. Em TS, só se mostram totais calculados pelo banco; a única conta local é `calcularTotaisVenda`, que as outras telas chamam, sem copiar.
- **Tipos do Supabase:** `src/integrations/supabase/types.ts` é do Lovable e não é editado. RPC nova é chamada por um wrapper tipado, no padrão de `src/lib/equipe-resumo.ts`.
- **Pacotes:** nenhuma dependência nova. Antes de qualquer `bun`: `export PATH="$HOME/.bun/bin:$PATH"`. Depois de `bun run build`, rode `git checkout -- src/routeTree.gen.ts`.
- **Banco local:** `bash scripts/db-local/reset.sh` recria tudo; `bash scripts/db-local/test.sh tests/<arquivo>.sql` roda um arquivo. Não editar `supabase/config.toml`.
- **Commits:** em português, por caminho (`git add -- <caminhos>`, nunca `git add -A`), terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Comanda aberta antes do fechamento e finalizada depois:** a venda vai para o caixa aberto no momento de finalizar, e o caixa antigo não muda. Teste `finalizar: comanda do caixa anterior vai para o caixa atual`, Task 4.
2. **Clique duplo e duas abas:** dois "Abrir caixa", dois "Fechar", duas finalizações da mesma venda e o mesmo pagamento de fiado enviado duas vezes. Só uma vale, e a outra recebe mensagem clara. Casos em `scripts/db-local/concorrencia.sh`, Tasks 4, 6 e 8.
3. **Entrega em dinheiro marcada como entregue depois de um fechamento de emergência, sem caixa aberto:** o dinheiro entra no próximo caixa aberto como `dinheiro de entrega de caixa anterior`, uma vez só. Teste `entrega: recebida sem caixa aberto entra na abertura`, Task 6.
4. **Estorno em dinheiro maior que a gaveta, e estorno de entrega que ainda está na rua:** o primeiro é recusado com o valor; o segundo não tira dinheiro da gaveta. Testes `cancelar: dinheiro maior que a gaveta` e `cancelar: entrega na rua não tira da gaveta`, Task 9.
5. **Formulário de produto aberto há tempo (o estoque mudou por venda):** salvar o cadastro não volta o estoque para o número velho. Teste `estoque: salvar produto não mexe no estoque`, Task 10.

---

### Task 1: Inventário de quem grava e base de testes do bloco

**Files:**
- Create: `tests/caixa-fiado-estoque.sql`, `tests/caixa-fiado-estoque-gravacao-direta.sql`
- Create: `scripts/db-local/concorrencia.sh`

**Interfaces:**
- Produces:
  - Em `tests/caixa-fiado-estoque.sql`, os helpers copiados do topo de `tests/acessos.sql` (o `alter default privileges ... to public`, `pg_temp.pessoa`, `pg_temp.como`, `pg_temp.esperar`, `pg_temp.conta`, `pg_temp.afeta`, a tabela `_falhas` e o bloco FIM), mais:
    - `pg_temp.erro(comando text) RETURNS text`: roda o comando num bloco desfeito por exceção sentinela (`T0001`). Devolve `NULL` se não houve erro, senão `SQLERRM`.
    - `pg_temp.autorizar(operador text, responsavel text, tipo text, registro uuid, acao text, motivos text[]) RETURNS text`: `SECURITY DEFINER`. Grava em `caixa_autorizacoes` um token aleatório (hash `encode(extensions.digest(token,'sha256'),'hex')`, `versao = caixa_registro_versao(tipo, registro, loja)`) e devolve o token em texto. Só funciona depois da Task 2.
    - O arquivo `tests/caixa-fiado-estoque-gravacao-direta.sql` repete os mesmos helpers e dados e guarda só as asserções de gravação direta, que falham até a Task 11. O arquivo principal passa em toda task.
    - Dados do arquivo, criados como `postgres` e desfeitos no ROLLBACK, todos na L1:
      - Cerveja `…0000000000d3`, `preco_venda` 8,00, estoque 50;
      - Refri `…0000000000d4`, `preco_venda` 6,00 e `preco_loja` 7,00, estoque 3;
      - Porção `…0000000000d5`, `preco_venda` 35,00, estoque 20.
      - A sessão `…f1` do seed é fechada direto (`status='fechada'`, `fechado_em=now()`), para que cada seção abra o próprio caixa.
  - `bash scripts/db-local/concorrencia.sh [caso…]`. Para cada caso:
    1. grava dados com UUIDs fixos, apagando antes os restos de uma rodada anterior;
    2. roda a sessão A (`begin; <como persona>; select <função>; select pg_sleep(2); commit;`) em segundo plano;
    3. espera 0,5 s e roda a sessão B (`begin; <como persona>; select <função>; commit;`);
    4. confere o estado final com SQL e sai com código ≠ 0 se não bater.

    As sessões usam `docker exec -i supabase_db_entregas-local psql`, como o `test.sh`. A persona entra com `set local role authenticated` e `set local request.jwt.claims`. Os casos são acrescentados nas Tasks 4, 6 e 8. O primeiro é `abrir`: duas chamadas `abrir_caixa(100)` como caixa1 na L1; esperado 1 sessão aberta.

- [ ] **Step 1: Conferir o inventário abaixo contra o código.** Rode:
  - `grep -rnE -A4 "from\(['\"](vendas|venda_itens|caixa_sessoes|caixa_movimentos|cliente_lancamentos|estoque_movimentos|cortesias|cortesia_itens|produtos)['\"]\)" src | grep -E "\.(insert|update|delete|upsert)\("`
  - `grep -rnoE "\.rpc\(\s*\"[a-z_]+\"" src | sort -u`
  - `grep -lniE "(insert into|update|delete from) (public\.)?(vendas|venda_itens|caixa_sessoes|caixa_movimentos|cliente_lancamentos|estoque_movimentos|cortesias|cortesia_itens)\b" drizzle/migrations/*.sql supabase/migrations/*.sql`

  Esperado: cada resultado aparece numa linha da tabela. Um gravador novo (por exemplo, um commit do Bloco 1 depois de 14/12) entra na tabela e na task dona da área, antes de seguir.

  | Quem grava | Onde (14/12/2026) | O que grava | Task que muda |
  |---|---|---|---|
  | Tela da venda | `VendaEditor.tsx:129` `setCliente` | `vendas.cliente_id` | 3 (`venda_atualizar`) |
  | Tela da venda | `VendaEditor.tsx:150` `salvarPagamentoEntrega` | `vendas.forma_pagamento/valor_recebido` de entrega **já finalizada** | 5 (sai; troca de pagamento passa pelo "Voltar") |
  | Tela da venda | `VendaEditor.tsx:208,216` `ensureVendaId` | `vendas` insert e delete de desfazer | 3 (`venda_criar`, `venda_descartar_rascunho`) |
  | Tela da venda | `VendaEditor.tsx:238-254` `addItem`/`updQtd` | `venda_itens` insert/update/delete, com preço vindo da tela | 3 |
  | Tela da venda | `VendaEditor.tsx:107-124` `avaliacaoTaxa` | taxa pela faixa calculada **no navegador** e mandada na criação da venda de entrega | 3 (passa a ser calculada no servidor, como no R24) |
  | Tela da venda | `VendaEditor.tsx:266` | `rpc finalizar_venda` (forma única) | 4 e 5 |
  | Tela da venda | `VendaEditor.tsx:275-284` | `vendas.valor_recebido/taxa_servico` e `caixa_movimentos.valor` depois de finalizar | 5 (sai; `finalizar_venda` faz tudo) |
  | Tela da venda | `VendaEditor.tsx:299` | `rpc cancelar_venda` | 9 |
  | Tela da venda | `VendaEditor.tsx:328` `handleClose` | `vendas` delete do rascunho vazio | 3 |
  | Caixa | `caixa.tsx:182,198` | `rpc abrir_caixa`, `rpc fechar_caixa` (contado em branco = esperado) | 6 e 7 |
  | Caixa | `caixa.tsx:215` `registrarMov` | `caixa_movimentos` insert (sangria/suprimento) | 6 e 7 (`caixa_movimentar`) |
  | Fiado | `fiado.tsx:140` | `rpc registrar_pagamento_fiado` | 8 |
  | Produtos | `produtos.tsx:231,253,258` | `produtos.estoque_atual` no payload do formulário | 10 |
  | Produtos | `produtos.tsx:301` | `rpc produtos_importar` (grava `estoque_atual` sem movimento) | 10 |
  | Produtos | `produtos.tsx:316-318` | apagar ou inativar produto | sem mudança (cadastro) |
  | Cortesia | `CortesiaEditor.tsx:115-171` | `produtos.estoque_atual`, `cortesias`, `cortesia_itens`, `estoque_movimentos` | 10 |
  | Cortesia | `cortesias.tsx:118` | `cortesias` delete (o estoque não volta) | 10 |
  | Entregas | `entregas.tsx:119,348,371,400` | `entregas` (entregador, criação, status) | sem mudança na tela; o status `entregue` passa a disparar o gatilho da Task 6 |
  | Entregas | `entregas.tsx:359` | `rpc vincular_pedido_app` | 3 |
  | Aviso de aceite | `AceiteEntregaNotifier.tsx:32` | `entregas.aceite_visto` | sem mudança |
  | Servidor, sessão do usuário | `cash-corrections.functions.ts:60` | `rpc venda_reabrir_direto` | 9 |
  | Servidor, `supabaseAdmin` | `cash-corrections.functions.ts:47,72` | `caixa_autorizacoes` insert, `rpc caixa_corrigir_autorizado` | 2 e 9 |
  | Servidor, `supabaseAdmin` | `cadastro-identidade.server.ts:229-230` | ao excluir cliente: `vendas.cliente_id = null` e **apaga** `cliente_lancamentos` | 11 (só confere: a decisão D3 do Bloco 1 bloqueia a exclusão de cliente com histórico e inativa o cadastro) |
  | Servidor | `nfce.functions.ts:123,148` | só `nfce_notas`; lê `vendas.forma_pagamento` (`"misto"` cai no código `99`) | sem mudança |
  | Servidor | `tracking.functions.ts`, `entregas-equipe.server.ts` | só `entregas`/rastreio | sem mudança |
  | Banco, `SECURITY DEFINER` | `finalizar_venda`, `fechar_caixa`, `abrir_caixa`, `registrar_pagamento_fiado`, `cancelar_venda`, `venda_reabrir_direto` (últimas em `0052`) | venda, caixa, fiado, estoque | 4, 6, 8, 9 |
  | Banco, `SECURITY DEFINER` | `caixa_corrigir_autorizado` (`0022`) | apaga e reescreve `caixa_movimentos`, `cliente_lancamentos`, `venda_itens` | 9 |
  | Banco, **INVOKER** | `vincular_pedido_app` (`0052:258`) | `venda_itens`, `vendas`, `entregas` com a política da equipe | 3 (vira `SECURITY DEFINER`; sem isso quebra na Task 11) |
  | Banco, `SECURITY DEFINER` | `produtos_importar` (`0038`) | `produtos.estoque_atual` | 10 |
  | Banco, `SECURITY DEFINER` | `entregador_alterar_status` (`0052:374`) | `entregas.status = 'entregue'` | gatilho da Task 6 |
  | Gatilhos | `tg_auditoria`, `tg_mesmo_deposito`, `trg_vendas_numero_por_deposito`, `tg_catalogo_aviso`, `entregas_aceite`, `entrega_rastreio_estado`, `entregas_avisos_fila` | auditoria, checagem de loja, numeração e avisos | sem mudança; `venda_pagamentos` ganha os dois primeiros (Task 4) |
  | Gatilhos | `validar_autorizacao_fiado` (`0018`, em `vendas`) e `validar_autorizacao_debito_fiado` (`0019`, em `cliente_lancamentos`) | recusam débito para cliente sem `pode_comprar_fiado` | 8 (débito de estorno, com `estorno_de`, passa) |

  **Ciclo da venda de entrega hoje** (conferido; é a base da decisão 3 do spec):
  - A venda `tipo='entrega'` nasce no `VendaEditor`. A linha de `entregas` nasce junto: pelo `vincularEntrega` de `entregas.tsx`, ou por `vincular_pedido_app` no pedido do app.
  - "Finalizar e imprimir" finaliza a venda antes de sair. O entregador é ligado depois da finalização.
  - Status da entrega: `pendente`, `recebido`, `preparando`, `em_rota`, `entregue` e `cancelada`. A equipe muda direto (`entregas.tsx:400`), e o entregador muda com `entregador_alterar_status` (`em_rota`, `entregue`).
  - Hoje a tela do caixa e Relatórios já só contam a venda de entrega quando a entrega está `entregue` (`caixa.tsx:93-98`, `relatorios.tsx:65`).
- [ ] **Step 2: Escrever `tests/caixa-fiado-estoque.sql`** só com os helpers e os dados (as seções entram nas tasks seguintes; sem asserção ainda). Escrever `tests/caixa-fiado-estoque-gravacao-direta.sql` com os mesmos helpers e dados e a seção `-- ===== SEÇÃO: gravação direta =====`:
  - `como('caixa1','L1')`: `pg_temp.afeta($$insert into public.caixa_movimentos (sessao_id, tipo, valor, deposito_id) values (<caixa aberto pelo arquivo na L1>, 'sangria', 1, '…a1')$$) = -1`.
  - `pg_temp.afeta($$update public.venda_itens set preco_unitario = 0$$) = -1`.
  - `pg_temp.afeta($$delete from public.cliente_lancamentos$$) = -1`.
  - `pg_temp.erro($$update public.produtos set estoque_atual = 0 where id = '…d3'$$) = 'Use Ajustar estoque.'`.
  - `pg_temp.afeta($$delete from public.cortesias$$) = -1`.
- [ ] **Step 3: Escrever `scripts/db-local/concorrencia.sh`** com o caso `abrir`.
- [ ] **Step 4: Rodar `bash scripts/db-local/reset.sh`, `bash scripts/db-local/test.sh tests/caixa-fiado-estoque.sql tests/caixa-fiado-estoque-gravacao-direta.sql` e `bash scripts/db-local/concorrencia.sh abrir`.**
  - Esperado: `tests/caixa-fiado-estoque.sql` passa (só helpers e dados). `tests/caixa-fiado-estoque-gravacao-direta.sql` **FALHA** nas cinco asserções (hoje a equipe grava tudo) e só passa na Task 11. Nas Tasks 2 a 10, rode só o arquivo principal.
  - O caso `abrir` **FALHA** com 2 sessões abertas, porque a sessão B não vê a sessão A ainda sem commit.
- [ ] **Step 5: Commit.** Mensagem: `Bloco 2: base de testes de caixa, fiado e estoque (falhando no estado atual)`.

### Task 2: Autorização do gerente para finalizar, cancelar e fechar

**Files:**
- Create: `drizzle/migrations/0057_autorizacao_gerente.sql`
- Create: `src/lib/autorizacao.shared.ts`, `src/lib/autorizacao.server.ts`, `src/components/AutorizacaoGerenteDialog.tsx`
- Modify: `drizzle/migrations/meta/_journal.json`, `src/lib/cash-corrections.functions.ts`, `tests/acessos.sql` (`_auth_ok` não muda: as funções novas são internas)
- Test: `tests/caixa-fiado-estoque.sql` (seção "autorização"), `tests/autorizacao.test.ts`

**Interfaces:**
- Produces (SQL):
  - `caixa_autorizacoes.motivos text[] NOT NULL DEFAULT '{}'`.
    - `CHECK (tipo IN ('venda','movimento','sessao'))`.
    - `CHECK (acao IN ('editar','excluir','reabrir','finalizar','cancelar','fechar'))`.
    - `CHECK (motivos <@ ARRAY['desconto_acima_limite','taxa_entrega_reduzida','fiado_acima_limite','cancelamento','fechamento_entrega_na_rua'])`.
  - `empresa_config.desconto_limite_pct numeric(5,2) NOT NULL DEFAULT 10 CHECK (desconto_limite_pct BETWEEN 0 AND 100)`.
  - `public.sou_responsavel(_user uuid, _deposito uuid) RETURNS boolean`: verdadeiro se `is_super_admin(_user)` ou se `nivel_usuario(_user, _deposito)` é `admin` ou `gerente`. Interna.
  - `public.caixa_responsaveis(_deposito_id uuid)`: mesma assinatura e retorno `(id, nome, cargo)`. Passa a listar quem é `sou_responsavel` na loja, em vez de comparar o nome do cargo com 'gestor', 'diretor' ou 'gerente' (regra do AGENTS.md).
  - `public.caixa_registro_versao(_tipo, _id, _deposito_id)`: para `_tipo='sessao'`, `md5(to_jsonb(caixa_sessoes)::text)` da sessão.
  - `public.autorizacao_consumir(_token text, _operador uuid, _deposito uuid, _tipo text, _registro uuid, _acao text, _motivos text[]) RETURNS uuid`. Interna. Faz, em ordem:
    1. `_motivos` vazio → devolve `NULL`.
    2. `sou_responsavel(_operador, _deposito)` → devolve `_operador` (gerente, diretor e Master não precisam de código).
    3. `_token` nulo → `Esta operação precisa de autorização do gerente: <rótulos separados por vírgula>.`
    4. Busca a linha pelo hash `FOR UPDATE`. Confere operador, loja, tipo, registro, ação, `_motivos <@ motivos`, `usado_em IS NULL`, `expira_em > now()`, `versao = caixa_registro_versao(...)` e `sou_responsavel(responsavel_id, _deposito)`. Qualquer falha: `Autorização inválida ou expirada. Solicite uma nova autorização.`
    5. Grava `usado_em`, insere em `auditoria` (`acao='autorizacao_gerente'`, `entidade=_tipo`, `registro_id=_registro`, `detalhes={acao, motivos, responsavel_id}`) e devolve o `responsavel_id`.
  - `caixa_corrigir_autorizado` é recriada só para trocar a conferência do responsável por `sou_responsavel`. O resto muda na Task 9.
- Produces (TS):
  - `autorizacao.shared.ts`:
    - `MOTIVOS_AUTORIZACAO` (os cinco valores acima, `as const`) e `type MotivoAutorizacao`.
    - `ROTULO_MOTIVO: Record<MotivoAutorizacao, string>`, com os textos 'Desconto acima do limite', 'Taxa de entrega reduzida', 'Fiado acima do limite', 'Cancelamento de venda finalizada' e 'Fechamento com entrega na rua'. São os mesmos rótulos usados na mensagem do SQL.
    - `autorizacaoOperacaoSchema`: `z.object({ kind: z.enum(["venda","sessao"]), id: z.string().uuid(), action: z.enum(["finalizar","cancelar","fechar"]), motivos: z.array(z.enum(MOTIVOS_AUTORIZACAO)).min(1) })`, com `superRefine` aceitando só `venda+finalizar`, `venda+cancelar` e `sessao+fechar`.
  - `autorizacao.server.ts`, extraído do `authorizeCashCorrection` atual sem mudar o comportamento:
    - `verificarSenhaResponsavel(responsavelId: string, senha: string): Promise<void>`;
    - `gravarAutorizacao(entrada: { operadorId: string; responsavelId: string; depositoId: string; tipo: "venda" | "movimento" | "sessao"; registroId: string; acao: string; motivos: MotivoAutorizacao[] }): Promise<string>`, que devolve o token.
  - `cash-corrections.functions.ts`: `authorizeCashCorrection` passa a usar os dois helpers. Nova `autorizarOperacao`: entrada `autorizacaoOperacaoSchema.extend({ responsavelId, senha })`, retorno `{ token: string }`. Confere que o responsável está em `caixa_responsaveis` da loja ativa.
  - `AutorizacaoGerenteDialog({ alvo, motivos, onAutorizado, onClose }: { alvo: { kind: "venda" | "sessao"; id: string; action: "finalizar" | "cancelar" | "fechar" }; motivos: MotivoAutorizacao[]; onAutorizado: (token: string) => void; onClose: () => void })`. Mostra os rótulos dos motivos, o select de responsável (`listCashApprovers`) e a senha, igual aos passos 1 e 2 do `CashCorrectionDialog`.

- [ ] **Step 1: Escrever os testes.**
  - `tests/autorizacao.test.ts`:
    - `autorizacaoOperacaoSchema.safeParse({kind:"sessao",id:<uuid>,action:"finalizar",motivos:["cancelamento"]}).success` → `false`;
    - com `motivos: []` → `false`;
    - `{kind:"venda",action:"cancelar",motivos:["cancelamento"]}` → `true`;
    - `Object.keys(ROTULO_MOTIVO).length` → `5`.
  - SQL, seção "autorização":
    - `como('caixa1','L1')`: `select id from caixa_responsaveis(L1)` contém admin1 e gerente1, e não contém caixa1.
    - Como postgres: `autorizacao_consumir(NULL, caixa1, L1, 'venda', <venda>, 'finalizar', '{desconto_acima_limite}')` → erro `like 'Esta operação precisa de autorização do gerente: Desconto acima do limite.'`.
    - O mesmo com `_operador = gerente1` → devolve gerente1.
    - Com o token de `pg_temp.autorizar('caixa1','gerente1','venda',<venda>,'finalizar','{desconto_acima_limite}')`: a primeira chamada devolve gerente1; a segunda dá erro `Autorização inválida ou expirada%`.
    - Token com motivo `{cancelamento}` usado para `{fiado_acima_limite}` → erro.
    - Token para outra venda → erro.
    - Token emitido e venda alterada depois (insert de item como postgres) → erro.
    - Depois do uso, existe uma linha em `auditoria` com `acao='autorizacao_gerente'`.
- [ ] **Step 2: Rodar `bun test tests/autorizacao.test.ts` e `test.sh tests/caixa-fiado-estoque.sql`.** Esperado: FALHA (módulo e função não existem).
- [ ] **Step 3: Implementar a `0057`, os helpers, `autorizarOperacao` e o diálogo.**
- [ ] **Step 4: Rodar `reset.sh`, `test.sh tests/caixa-fiado-estoque.sql tests/acessos.sql`, `bun test tests/autorizacao.test.ts tests/cash-correction-rules.test.ts` e `bunx tsc --noEmit`.** Esperado: a seção "autorização" passa; `acessos.sql` continua passando.
- [ ] **Step 5: Commit.** Mensagem: `Autorização do gerente por motivo, de uso único, para finalizar, cancelar e fechar`.

### Task 3: Venda aberta só por função, com preço decidido pelo banco

**Files:**
- Create: `drizzle/migrations/0058_venda_aberta.sql`, `src/lib/venda-rpc.ts`, `src/lib/venda-otimista.ts`, `src/lib/taxa-venda.functions.ts`, `src/lib/taxa-venda.server.ts`
- Modify: `drizzle/migrations/meta/_journal.json`, `src/components/VendaEditor.tsx` (`setCliente`, `ensureVendaId`, `addItem`, `updQtd`, `handleClose`, e o aviso de estoque na lista de itens), `src/routes/_authenticated/entregas.tsx` (só o `onVendaCreated`, se precisar do id da venda criada pela função), `tests/acessos.sql` (`_auth_ok`)
- Test: `tests/caixa-fiado-estoque.sql` (seção "venda aberta"), `tests/venda-otimista.test.ts`, `tests/taxa-venda.test.ts`

**Interfaces:**
- Produces (SQL), todas com `sou_equipe()`, loja ativa e a venda travada `FOR UPDATE` com `status='aberta'` (senão `A venda já foi finalizada ou cancelada.`):
  - `vendas.taxa_entrega_calculada numeric(12,2)` e `vendas.taxa_calculada_em timestamptz`. Só o servidor grava as duas; **o navegador nunca manda a taxa calculada**.
  - `venda_gravar_taxa_calculada(_venda uuid, _taxa numeric, _calculada boolean DEFAULT true) RETURNS void`. **Só `service_role`** (sem grant para `authenticated`, fora de `_auth_ok`). Exige venda `aberta` de `tipo='entrega'` e `_taxa >= 0`. Com `_calculada = true`, grava `taxa_entrega_calculada = _taxa`; com `_calculada = false` (geocodificação falhou, taxa só sugerida), deixa `taxa_entrega_calculada` nula, sem comparação de desconto. Nos dois casos grava `taxa_calculada_em = now()` e, se `taxa_entrega` ainda é 0, também `taxa_entrega = _taxa`.
  - Gatilho `tg_entrega_endereco_mudou`, `AFTER INSERT OR UPDATE OF cep, logradouro, numero, complemento, bairro, cidade, uf ON entregas`, `SECURITY DEFINER`: se a venda está `aberta`, zera `taxa_entrega_calculada` e `taxa_calculada_em`. Endereço novo exige cálculo novo.
  - `venda_criar(_tipo text, _cliente_id uuid DEFAULT NULL, _mesa_numero int DEFAULT NULL, _taxa_entrega numeric DEFAULT 0) RETURNS uuid`.
    - `sessao_caixa_id` recebe o caixa aberto da loja, ou `NULL`; ele é refeito ao finalizar.
    - `vendedor_id = auth.uid()`. Taxas `< 0` → `Taxa de entrega inválida.`
  - `venda_item_adicionar(_venda uuid, _produto uuid, _modo_preco text DEFAULT 'deposito', _quantidade numeric DEFAULT 1) RETURNS uuid`.
    - O preço é `preco_loja` quando `_modo_preco='loja'` e `preco_loja > 0`; senão é `preco_venda`.
    - Soma na linha existente do mesmo produto e preço, ou cria uma linha nova. Devolve o id da linha.
    - Produto de outra loja ou inativo → `Produto não encontrado neste estabelecimento.`
  - `venda_item_quantidade(_item uuid, _quantidade numeric) RETURNS void`: `<= 0` apaga a linha.
  - `venda_item_remover(_item uuid) RETURNS void`.
  - `venda_atualizar(_venda uuid, _dados jsonb) RETURNS void`. Só aceita as chaves `cliente_id` e `observacoes`; outra chave → `Campo não permitido.`. O cliente precisa ser da loja.
  - `venda_descartar_rascunho(_venda uuid) RETURNS boolean`. Apaga só venda `aberta` sem itens (a entrega `pendente` cai junto pelo `ON DELETE CASCADE`). Venda com item → devolve `false` sem apagar.
  - `vincular_pedido_app(_pedido, _venda, _endereco)`: mesmo corpo e retorno, agora `SECURITY DEFINER`. No começo, `sou_equipe()` e a loja do pedido igual à loja ativa de quem chama (`exigir_deposito_ativo`); senão `Você não tem permissão para isso.` com SQLSTATE `42501`, porque o DEFINER perde a RLS que antes autorizava. Depois de inserir a entrega, grava `taxa_entrega_calculada = NULL` e `taxa_calculada_em = now()`: a taxa do pedido já foi calculada no servidor no Bloco 1 e não conta como desconto (decisão 7 do spec).
- Produces (TS):
  - `venda-rpc.ts`: `criarVenda(p: { tipo: "balcao" | "mesa" | "entrega"; clienteId?: string | null; mesaNumero?: number | null; taxaEntrega?: number }): Promise<string>`, `adicionarItem(vendaId: string, produtoId: string, modo: "deposito" | "loja"): Promise<string>`, `mudarQuantidade(itemId: string, quantidade: number): Promise<void>`, `removerItem(itemId: string): Promise<void>`, `atualizarVenda(vendaId: string, dados: { cliente_id?: string | null; observacoes?: string | null }): Promise<void>`, `descartarRascunho(vendaId: string): Promise<boolean>`. Cada uma lança `Error(error.message)`.
  - `taxa-venda.server.ts`: `taxaDaVendaEntrega(config: ConfigTaxaEndereco, endereco: EnderecoPedido, calcular?: CalculoDistancia): Promise<{ taxa: number; calculada: boolean }>`. Chama `taxaDoPedidoConvidado` de `pedido.server.ts` (R24): fora da área → `MSG_FORA_DA_AREA`; sem geocodificação → `{ taxa: taxa_entrega_padrao, calculada: false }` (sem a maior faixa como alternativa).
  - `taxa-venda.functions.ts`: `calcularTaxaEntregaVenda`, server function `POST` com `requireSupabaseAuth`, entrada `{ vendaId: string }` (uuid), retorno `{ taxa: number; calculada: boolean }`. Em ordem:
    1. `exigirNivel(context.supabase, "equipe", context.userId)`;
    2. com `supabaseAdmin`, lê a venda da loja ativa (`aberta`, `tipo='entrega'`; senão `Venda de entrega não encontrada neste estabelecimento.`), o endereço da `entregas` dela e o `empresa_config` (colunas de `ConfigTaxaEndereco`);
    3. `taxaDaVendaEntrega`;
    4. `supabaseAdmin.rpc("venda_gravar_taxa_calculada", { _venda, _taxa, _calculada })`.
  - `venda-otimista.ts`:
    - `precoDoItem(p: { preco_venda: number; preco_loja: number | null }, modo: "deposito" | "loja"): number`;
    - `adicionarItemOtimista(itens: ItemVenda[], produto: ProdutoVenda, modo: "deposito" | "loja"): ItemVenda[]`, onde `ItemVenda = { id: string; produto_id: string; quantidade: number; preco_unitario: number; produto?: { descricao: string; codigo: string | null; estoque_atual: number } }`;
    - `avisoEstoque(quantidadeNaVenda: number, estoqueSistema: number): string | null`.
  - O `VendaEditor` aplica o item no cache `["venda", id]` com `setQueryData` antes da chamada. Em erro, desfaz e mostra o `toast`. No `onSettled`, invalida a consulta. Um clique, resposta imediata.
  - **Taxa da entrega da equipe:**
    - a consulta `avaliacaoTaxa` do `VendaEditor` (cálculo no navegador) sai;
    - depois que a venda de entrega é criada e a entrega é gravada (`onVendaCreated`), e sempre que o endereço da venda muda, a tela chama `calcularTaxaEntregaVenda` e põe a taxa devolvida no campo "Taxa de entrega";
    - a equipe pode baixar a taxa no campo, e a diferença conta como desconto (Task 4);
    - o pedido do app (`draft.taxaConfirmada`) não chama.

- [ ] **Step 1: Escrever os testes.**
  - `tests/venda-otimista.test.ts`:
    - `precoDoItem({preco_venda:6,preco_loja:7},"loja")` → `7`; `precoDoItem({preco_venda:6,preco_loja:0},"loja")` → `6`;
    - adicionar o Refri duas vezes em `"deposito"` → uma linha com `quantidade: 2`;
    - depois adicionar em `"loja"` → duas linhas, a nova com `preco_unitario: 7`;
    - `avisoEstoque(4, 3)` → `"estoque do sistema: 3"`; `avisoEstoque(3, 3)` → `null`.
  - SQL, seção "venda aberta" (como caixa1 na L1, com o caixa aberto no arquivo):
    - `venda_criar('balcao')` devolve um id, com `sessao_caixa_id` = o caixa aberto.
    - `venda_item_adicionar(v, Refri, 'loja')` grava `preco_unitario = 7`; repetir soma em `quantidade = 2`.
    - Como postgres, `update produtos set preco_loja = 9` no Refri, e de novo como caixa1: o próximo `venda_item_adicionar(v, Refri, 'loja')` cria linha nova a `9`; a linha a `7` continua.
    - `venda_item_quantidade(item, 0)` apaga a linha.
    - `venda_atualizar(v, '{"total":0}')` → erro `Campo não permitido.`
    - `venda_item_adicionar` com o produto `…d2` (L2) → erro `Produto não encontrado neste estabelecimento.`
    - `como('caixa2','L2')`: `venda_item_adicionar(v_da_L1, …)` → erro.
    - `como('clienteA','L1')`: `venda_criar('balcao')` → `Você não tem permissão para isso.`
    - `venda_descartar_rascunho` de venda vazia → `true`, e a venda some; de venda com item → `false`.
    - `vincular_pedido_app` continua convertendo o `pedidos_app` do seed, e a venda fica com `taxa_calculada_em` preenchido e `taxa_entrega_calculada` nula. Antes, como postgres, grave `itens` com um item do produto `…d1`.
    - Como caixa1, `venda_gravar_taxa_calculada(v, 8)` → erro `permission denied for function venda_gravar_taxa_calculada` (SQLSTATE `42501`; a função não é de `authenticated`). Como postgres → grava 8 e `taxa_calculada_em`.
    - Como postgres, `venda_gravar_taxa_calculada(v2, 7, false)` numa venda nova → `taxa_entrega = 7`, `taxa_entrega_calculada` nula e `taxa_calculada_em` preenchido.
    - Como `clienteA` na L1, `vincular_pedido_app(...)` → `Você não tem permissão para isso.`, e nada é gravado.
    - Depois, `update entregas set logradouro = 'Rua Nova'` na entrega da venda → `taxa_entrega_calculada` e `taxa_calculada_em` voltam a `NULL`.
  - `tests/taxa-venda.test.ts`, com `calcular` falso e a config da loja `{ taxa_entrega_padrao: 7, faixa_1_km: 3, faixa_1_taxa: 5, ... }`:
    - distância 2 → `{ taxa: 5, calculada: true }`;
    - `calcular` devolvendo `null` (geocodificação falhou) → `{ taxa: 7, calculada: false }`;
    - `calcular` devolvendo `null` com `taxa_entrega_padrao: 0` → `{ taxa: 0, calculada: false }` (sem maior faixa);
    - distância acima da última faixa → lança `MSG_FORA_DA_AREA`.
- [ ] **Step 2: Rodar `bun test tests/venda-otimista.test.ts tests/taxa-venda.test.ts` e `test.sh tests/caixa-fiado-estoque.sql`.** Esperado: FALHA.
- [ ] **Step 3: Implementar a `0058`, os módulos TS e a troca das gravações do `VendaEditor`.**
  - Nenhum `supabase.from("vendas" | "venda_itens")` com insert, update ou delete sobra no `VendaEditor`.
  - O `ensureVendaId` não manda taxa calculada nenhuma. A taxa vem de `calcularTaxaEntregaVenda`, como em Interfaces.
  - A lista de itens mostra `avisoEstoque(i.quantidade, i.produto.estoque_atual)` abaixo do item, sem bloquear.
- [ ] **Step 4: Rodar `reset.sh`, `test.sh tests/caixa-fiado-estoque.sql tests/acessos.sql`, `bun test` e `bunx tsc --noEmit`.** Esperado: PASS nas seções até aqui.
- [ ] **Step 5: Commit.** Mensagem: `Venda aberta por função: criar, itens com preço do banco, cliente e rascunho`.

### Task 4: Pagamento dividido e finalizar numa transação só

**Files:**
- Create: `drizzle/migrations/0059_pagamento_dividido.sql`
- Modify: `drizzle/migrations/meta/_journal.json`, `src/lib/realtime-sync.ts` (`REALTIME_TABLES` ganha `"venda_pagamentos"`), `tests/realtime-sync.test.ts` (se ele fixa a lista), `tests/acessos.sql` (`_auth_ok`), `scripts/db-local/concorrencia.sh` (caso `finalizar`), `scripts/db-local/reset.sh` (aplica o `seed-bloco2.sql` só se `to_regproc('public.bloco2_migrar_pagamentos')` existe)
- Create: `scripts/db-local/seed-bloco2.sql`
- Test: `tests/caixa-fiado-estoque.sql` (seção "finalizar")

**Interfaces:**
- Produces (SQL):
  - Tabela `venda_pagamentos`:
    - colunas: `id uuid PK DEFAULT gen_random_uuid()`, `venda_id uuid NOT NULL REFERENCES vendas ON DELETE CASCADE`, `deposito_id uuid NOT NULL REFERENCES depositos ON DELETE CASCADE`, `forma text NOT NULL CHECK (forma IN ('dinheiro','pix','debito','credito','fiado'))`, `valor numeric(12,2) NOT NULL CHECK (valor > 0)`, `valor_recebido numeric(12,2) CHECK (valor_recebido IS NULL OR (forma='dinheiro' AND valor_recebido >= valor))`, `created_at timestamptz NOT NULL DEFAULT now()`, `created_by uuid`, `estornado_em timestamptz`, `estorno_motivo text`;
    - índice em `(venda_id)`;
    - gatilhos `tg_mesmo_deposito('venda_id','vendas')` e `tg_auditoria`;
    - RLS com uma política `"Equipe lê a loja ativa"` FOR SELECT (o mesmo `USING` da 0051);
    - `REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT SELECT ... TO authenticated; GRANT ALL ... TO service_role`;
    - entra na publicação `supabase_realtime`, no padrão da 0027.
  - `caixa_movimentos` ganha:
    - `forma text CHECK (forma IN ('dinheiro','pix','debito','credito','sem_forma'))`;
    - `na_rua boolean NOT NULL DEFAULT false`;
    - `venda_pagamento_id uuid REFERENCES venda_pagamentos ON DELETE SET NULL`;
    - `estorno_de uuid REFERENCES caixa_movimentos(id)`;
    - e o CHECK de `tipo` passa a `('entrada','saida','sangria','suprimento','venda','estorno','entrega_recebida')`.
  - `estoque_movimentos` ganha:
    - `motivo text CHECK (motivo IN ('venda','cancelamento','reabertura','correcao','cortesia','desperdicio','ajuste_contagem','ajuste_perda','ajuste_quebra','ajuste_outro','importacao','estoque_inicial'))`;
    - `cortesia_id uuid REFERENCES cortesias ON DELETE SET NULL`;
    - backfill de `motivo` pela `descricao` atual ('Venda finalizada' → venda; 'Cancelamento%' → cancelamento; 'Reabertura%' → reabertura; 'Correção%' → correcao; 'Cortesia' → cortesia; 'Desperdício' → desperdicio; o resto → ajuste_outro).
  - Tabela `_bloco2_antes(tabela text, id uuid, coluna text, valor numeric, PRIMARY KEY (tabela, id, coluna))`, com RLS ligada, sem políticas e sem grant para `anon`/`authenticated`. Guarda o valor de antes de cada backfill de número, para o script de volta.
  - Formato de `_pagamentos`, igual em `venda_conferir_finalizacao`, `finalizar_venda` e na correção: `[{"forma": "dinheiro", "valor": 31, "recebido": 50}, {"forma": "pix", "valor": 20}]`. `recebido` é opcional e só vale para dinheiro.
  - **Backfill** em `public.bloco2_migrar_pagamentos() RETURNS jsonb`: interna, idempotente, devolve as contagens. A `0059` a chama no fim, e `scripts/db-local/seed-bloco2.sql` (novo; as Tasks 6 e 8 acrescentam as suas chamadas) a chama num bloco `DO` com `to_regproc('public.bloco2_migrar_pagamentos') IS NOT NULL`, porque o seed entra depois das migrações. O `seed.sql` base não muda. São dados de teste; o runbook lista os valores antes:
    1. Vendas com `taxa_servico > 0` e status `finalizada` ou `cancelada`: grava `total` em `_bloco2_antes` e faz `total = total + taxa_servico`. Daqui em diante, `total` inclui a taxa de serviço.
    2. Para cada venda `finalizada` sem linha em `venda_pagamentos`: uma linha com `forma = forma_pagamento`, `valor = total` e `valor_recebido` = `valor_recebido` da venda quando é dinheiro e `>= total`. Uma forma fora das cinco faz a migração parar com `Forma de pagamento desconhecida: <valor>`.
    3. `caixa_movimentos.forma`:
       - tipo `venda` → a forma da venda;
       - `entrada` ligada a `cliente_lancamento_id` → a `forma_pagamento` do lançamento, ou `sem_forma`;
       - os outros tipos → `dinheiro`.
       - `na_rua = true` nos `venda` em dinheiro cuja venda tem `venda_dinheiro_na_rua(venda)` verdadeiro.
       - `venda_pagamento_id` liga ao pagamento da venda.
  - Internas:
    - `venda_dinheiro_na_rua(_venda uuid) RETURNS boolean`: o único predicado de "dinheiro de entrega na rua". Verdadeiro quando a venda é `tipo='entrega'` e a entrega dela existe com status diferente de `entregue`. Quem olha a forma (dinheiro) e o estorno é o chamador, por parte. `venda_lancar`, o backfill, `venda_estornar` (Task 9) e `caixa_calcular` (Task 6) a chamam.
    - `cliente_saldo_fiado(_cliente uuid) RETURNS numeric`: débitos − créditos de `cliente_lancamentos`.
    - `estoque_mover(_produto uuid, _delta numeric, _motivo text, _descricao text, _operador uuid, _venda uuid DEFAULT NULL, _cortesia uuid DEFAULT NULL) RETURNS void`:
      - faz `set_config('app.estoque_por_funcao','1',true)`, `UPDATE produtos SET estoque_atual = estoque_atual + _delta` e `set_config(...,'0',true)`;
      - grava o movimento (`tipo` = `entrada` se delta > 0, senão `saida`; `quantidade = abs(_delta)`);
      - delta 0 não faz nada.
    - `venda_calcular(_venda uuid, _pagamentos jsonb, _desconto numeric, _taxa_entrega numeric, _cobrar_servico boolean, _operador uuid) RETURNS jsonb`. Recusa com estas mensagens:
      - `Venda sem itens.`
      - `O desconto não pode ser negativo.`
      - `O desconto precisa ser menor que o subtotal.`
      - `Taxa de entrega inválida.`
      - `Forma de pagamento inválida.`
      - `Valor de pagamento inválido.`
      - `Valor recebido só vale para dinheiro e não pode ser menor que a parte.`
      - `Fiado exige cliente autorizado.`

      O que ela calcula:
      - **Taxa de serviço** (só mesa): `round((subtotal − desconto) × 0,10, 2)` se `_cobrar_servico`.
      - **Total:** `subtotal − desconto + taxa_entrega + taxa_servico`; `<= 0` → `Venda com valor zerado.`
      - **Redução da taxa:** `greatest(taxa_entrega_calculada − _taxa_entrega, 0)`, só quando `taxa_entrega_calculada` não é nula.
      - **Desconto efetivo:** desconto + redução da taxa.
      - **Limite:** `round(subtotal × desconto_limite_pct / 100, 2)`.
      - **Motivos:**
        - se o desconto efetivo passa do limite e o operador não é `sou_responsavel`: `desconto_acima_limite` (se desconto > 0) e `taxa_entrega_reduzida` (se a redução > 0);
        - se `limite_fiado > 0` e `saldo + parte fiado > limite_fiado`: `fiado_acima_limite`.

      Devolve as chaves `subtotal`, `desconto`, `taxa_entrega`, `taxa_servico`, `total`, `pago`, `falta`, `troco` (soma de `valor_recebido − valor` das partes em dinheiro), `limite_desconto`, `desconto_efetivo`, `motivos` (text[]), `fiado` (`{saldo, limite, depois}`, ou `null` sem parte fiado) e `avisos_estoque` (`[{produto_id, descricao, pedido, estoque}]`, só quando o pedido passa do estoque).
    - `venda_lancar(_venda uuid, _operador uuid, _sessao uuid, _pagamentos jsonb) RETURNS void`:
      - grava uma linha de `venda_pagamentos` por parte;
      - para cada parte que não é fiado, grava um `caixa_movimentos` `tipo='venda'` com `forma`, `valor`, `venda_pagamento_id` e `na_rua` (verdadeiro se é dinheiro e `venda_dinheiro_na_rua(venda)`);
      - a parte fiado vira um `cliente_lancamentos` `debito` com `venda_id`;
      - baixa o estoque com `estoque_mover(..., 'venda', ...)`, produtos em ordem de id.
  - Públicas:
    - `venda_conferir_finalizacao(_venda_id uuid, _pagamentos jsonb, _desconto numeric DEFAULT 0, _taxa_entrega numeric DEFAULT 0, _cobrar_servico boolean DEFAULT false) RETURNS jsonb`. Equipe e loja ativa; só leitura. É o `venda_calcular` sem recusar soma diferente do total (a diferença vem em `falta`).
    - `finalizar_venda(_venda_id uuid, _pagamentos jsonb, _desconto numeric DEFAULT 0, _taxa_entrega numeric DEFAULT 0, _cobrar_servico boolean DEFAULT false, _autorizacao text DEFAULT NULL) RETURNS jsonb`, com o retorno `{venda_id, total, troco}`. Antes, `DROP FUNCTION IF EXISTS public.finalizar_venda(uuid, text, numeric, numeric)`. Em ordem:
      1. trava a venda; `status <> 'aberta'` → `Venda já finalizada ou cancelada.`;
      2. busca o caixa aberto; sem caixa → `Abra o caixa antes de finalizar a venda.`;
      3. venda `tipo='entrega'` com `taxa_calculada_em` nulo → `Calcule a taxa de entrega do endereço antes de finalizar.`;
      4. chama `venda_calcular`; soma diferente do total → `A soma dos pagamentos (R$ X) não bate com o total (R$ Y).`;
      5. `autorizacao_consumir(_autorizacao, auth.uid(), loja, 'venda', venda, 'finalizar', motivos)`: **um código só cobre todos os motivos da venda**;
      6. atualiza a venda: `status='finalizada'`, `sessao_caixa_id` = caixa aberto, `subtotal`, `desconto`, `taxa_entrega`, `taxa_servico`, `total`, `forma_pagamento` (a forma, quando todas as partes têm a mesma, ou `'misto'`), `valor_recebido` (soma dos recebidos em dinheiro, ou `NULL`), `finalizada_em=now()`;
      7. chama `venda_lancar`.
- Consumes: `autorizacao_consumir`, `sou_responsavel` (Task 2); `venda_criar`, `venda_item_adicionar` (Task 3).

- [ ] **Step 1: Escrever os testes da seção "finalizar"** (como caixa1 na L1, caixa aberto com abertura 100):
  - Toda venda de entrega criada nos testes deste arquivo (aqui e nas Tasks 6 e 9) chama, como postgres, `venda_gravar_taxa_calculada(v, <taxa>)` antes de finalizar.
  - **Balcão dividido:** 2 Cerveja + 1 Porção (51,00), pagamentos `[{"forma":"pix","valor":20},{"forma":"dinheiro","valor":31,"recebido":50}]`:
    - retorno `total = 51.00`, `troco = 19.00`;
    - `forma_pagamento = 'misto'`, `valor_recebido = 50`;
    - 2 linhas em `venda_pagamentos` e 2 `caixa_movimentos` `venda` (pix 20, dinheiro 31);
    - estoque da Cerveja 48, com 1 `estoque_movimentos` `motivo='venda'`.
  - **Mesa com 10%:** `tipo='mesa'`, 3 Cerveja + 1 Porção + 1 Refri (65,00), `_cobrar_servico = true`:
    - `taxa_servico = 6.50`, `total = 71.50`;
    - pagamentos `23.83`, `23.83`, `23.84` aceitos.
  - **Arredondamento:** subtotal 33,35 com serviço → `taxa_servico = 3.34`. Crie, como postgres, um produto de 33,35 na L1.
  - **Soma errada:** soma 71,49 → erro `A soma dos pagamentos (R$ 71,49) não bate com o total (R$ 71,50).`
  - **Desconto:** −1 → `O desconto não pode ser negativo.`; igual ao subtotal → `O desconto precisa ser menor que o subtotal.`
  - **Limite de desconto:** desconto 6 num subtotal de 51 (limite 5,10):
    - como caixa1, `venda_conferir_finalizacao` devolve `motivos = '{desconto_acima_limite}'`, e `finalizar_venda` sem código → erro `Esta operação precisa de autorização do gerente: Desconto acima do limite.`;
    - com `pg_temp.autorizar('caixa1','gerente1','venda',v,'finalizar','{desconto_acima_limite}')` → passa;
    - como gerente1, sem código → passa.
  - **Taxa reduzida:** venda de entrega com `venda_gravar_taxa_calculada(v, 8)` (como postgres), finalizada com taxa 2 e desconto 0, subtotal 51 → `motivos = '{taxa_entrega_reduzida}'`. A venda vinda do pedido do app (`taxa_entrega_calculada` nula) → sem motivo. O mesmo para uma venda com `venda_gravar_taxa_calculada(v, 7, false)` finalizada com taxa 2.
  - **Taxa não calculada:** venda de entrega da equipe sem `venda_gravar_taxa_calculada` → `Calcule a taxa de entrega do endereço antes de finalizar.`
  - **Fiado:**
    - clienteA (limite 50, saldo 10 do seed): parte fiado 43 → `motivos` contém `fiado_acima_limite` e `fiado.depois = 53`;
    - com o código → um `cliente_lancamentos` `debito` 43 com `venda_id`;
    - fiado para clienteB depois de `update clientes set pode_comprar_fiado=false` → `Fiado exige cliente autorizado.`;
    - `limite_fiado = 0` → sem motivo, qualquer valor.
  - **Fiado com taxa de serviço:** mesa no fiado com 10% → o débito é o `total`, já com a taxa.
  - **Sem caixa:** fechar a sessão como postgres e finalizar → `Abra o caixa antes de finalizar a venda.`
  - **`finalizar: comanda do caixa anterior vai para o caixa atual`** (Review Focus 1):
    1. mesa criada no caixa S1;
    2. como postgres, S1 é fechada e S2 é aberta;
    3. finalizar → `sessao_caixa_id = S2`, e S1 não tem nenhum `caixa_movimentos` novo.
  - **Entrega na rua:** venda de entrega com entrega `pendente`, paga em dinheiro → o movimento tem `na_rua = true`.
  - **Dados antigos:** a venda `…a11` do seed ganhou 1 `venda_pagamentos` fiado de valor 10.
  - Finalizar de novo a mesma venda → `Venda já finalizada ou cancelada.`
- [ ] **Step 2: Acrescentar o caso `finalizar` ao `concorrencia.sh`.** A sessão A e a sessão B finalizam a mesma venda (1 Cerveja, pix 8). Esperado: 1 linha em `venda_pagamentos`, estoque baixado uma vez só e a sessão B com `Venda já finalizada ou cancelada.`
- [ ] **Step 3: Rodar o teste e o caso.** Esperado: FALHA (a função nova não existe).
- [ ] **Step 4: Implementar a `0059`.** As colunas novas entram antes das funções. Na ordem: backfill (com `venda_dinheiro_na_rua` criada antes), internas, públicas, grants e `_auth_ok` (`venda_conferir_finalizacao`; `finalizar_venda` já está na lista).
- [ ] **Step 5: Rodar `reset.sh`, `test.sh tests/caixa-fiado-estoque.sql tests/acessos.sql` e `concorrencia.sh finalizar`.** Esperado: PASS. O `VendaEditor` ainda chama a assinatura antiga e quebra ao finalizar; isso se resolve na Task 5. Anote no commit.
- [ ] **Step 6: Commit.** Mensagem: `Pagamento dividido: finalizar grava pagamentos, caixa, fiado e estoque numa transação`.

### Task 5: Tela de pagamento dividido

**Files:**
- Create: `src/lib/venda-totais.shared.ts`, `src/components/PagamentoDividido.tsx`
- Modify: `src/lib/venda-rpc.ts` (`conferirFinalizacao`, `finalizarVenda`), `src/components/VendaEditor.tsx` (`finalizar`, a área de pagamento; sai `salvarPagamentoEntrega` e o `canEditPagamento` de venda finalizada), `src/components/ReciboDialog.tsx` (lista de pagamentos e total já com serviço), `src/routes/_authenticated/comandas.tsx:263`, `src/components/TotalizacaoVendasDialog.tsx`, `src/lib/meus-pedidos.ts` (só se a conta soma `total + taxa_servico`)
- Test: `tests/venda-totais.test.ts`, `tests/meus-pedidos.test.ts` (só se `meus-pedidos.ts` mudar)

**Interfaces:**
- Consumes: `venda_conferir_finalizacao`, `finalizar_venda` (Task 4); `AutorizacaoGerenteDialog` (Task 2).
- Produces:
  - `venda-totais.shared.ts`:
    - `type FormaPagamento = "dinheiro" | "pix" | "debito" | "credito" | "fiado"`;
    - `type ParteDePagamento = { forma: FormaPagamento; valor: number; recebido?: number | null }`;
    - `calcularTotaisVenda(e: { subtotal: number; desconto: number; taxaEntrega: number; cobrarServico: boolean; tipo: "balcao" | "mesa" | "entrega" }): { subtotal: number; desconto: number; taxaEntrega: number; taxaServico: number; total: number }`: a única conta de total em TS, em centavos, igual à do banco; serve só de pré-visualização, e a tela mostra os totais que `conferirFinalizacao` e `finalizarVenda` devolvem;
    - `dividirEmPartes(total: number, n: number): number[]`: partes iguais, com a diferença de centavos na última;
    - `adicionarForma(partes: ParteDePagamento[], forma: FormaPagamento, total: number): ParteDePagamento[]`: se falta valor, a nova parte recebe o que falta; senão, divide a última parte ao meio, com o centavo a mais na nova;
    - `resumoPagamentos(partes: ParteDePagamento[], total: number): { pago: number; falta: number; troco: number }`;
    - `partesParaRpc(partes: ParteDePagamento[]): Array<{ forma: FormaPagamento; valor: number; recebido?: number }>`.
  - `venda-rpc.ts`:
    - `conferirFinalizacao(vendaId: string, p: { pagamentos: ParteDePagamento[]; desconto: number; taxaEntrega: number; cobrarServico: boolean }): Promise<ConferenciaFinalizacao>`, onde `ConferenciaFinalizacao` tipa as chaves de `venda_conferir_finalizacao`;
    - `finalizarVenda(vendaId: string, p: { ...as mesmas; autorizacao?: string | null }): Promise<{ venda_id: string; total: number; troco: number }>`.
  - `PagamentoDividido({ total, partes, onChange, fiadoPermitido, disabled }: { total: number; partes: ParteDePagamento[]; onChange: (p: ParteDePagamento[]) => void; fiadoPermitido: boolean; disabled: boolean })`. Mostra:
    - uma linha por parte, com forma, valor e, no dinheiro, "Recebido" e "Troco";
    - o botão `+ outra forma`;
    - o botão `Dividir por N pessoas`, que pede N e preenche N partes (a forma de cada uma pode ser trocada depois);
    - "Falta R$ X" enquanto `falta > 0`.
  - **Fluxo de `finalizar()` no `VendaEditor`:**
    1. `conferirFinalizacao`;
    2. só com `fiado.limite > 0` e `fiado.depois > fiado.limite` (limite 0 é sem limite), mostra o aviso de limite antes;
    3. com `motivos` não vazio, abre `AutorizacaoGerenteDialog` com `alvo = {kind:"venda", id, action:"finalizar"}` e os motivos;
    4. `finalizarVenda` com o token.

    Nenhuma gravação depois da RPC.

- [ ] **Step 1: Escrever `tests/venda-totais.test.ts`.**
  - `calcularTotaisVenda({subtotal:65,desconto:0,taxaEntrega:0,cobrarServico:true,tipo:"mesa"})` → `{taxaServico:6.5,total:71.5}`.
  - O mesmo com `tipo:"balcao"` → `taxaServico:0`.
  - `calcularTotaisVenda({subtotal:33.35,desconto:0,taxaEntrega:0,cobrarServico:true,tipo:"mesa"}).taxaServico` → `3.34`.
  - `calcularTotaisVenda({subtotal:100,desconto:10,taxaEntrega:0,cobrarServico:true,tipo:"mesa"}).taxaServico` → `9`.
  - `dividirEmPartes(71.5, 3)` → `[23.83, 23.83, 23.84]`; `dividirEmPartes(10, 4)` → `[2.5, 2.5, 2.5, 2.5]`.
  - `adicionarForma([], "pix", 51)` → `[{forma:"pix",valor:51}]`.
  - `adicionarForma([{forma:"pix",valor:20}], "dinheiro", 51)` → a segunda parte vale `31`.
  - `adicionarForma([{forma:"pix",valor:51}], "dinheiro", 51)` → `[{pix,25.5},{dinheiro,25.5}]`.
  - `resumoPagamentos([{forma:"pix",valor:20},{forma:"dinheiro",valor:31,recebido:50}], 51)` → `{pago:51,falta:0,troco:19}`.
  - Antes, rode `grep -n taxa_servico src/lib/meus-pedidos.ts`. Só se a conta soma `taxa_servico` ao `total`, acrescente em `meus-pedidos.test.ts` um caso que falha hoje: `totalExibidoPedido` com `total: 71.5, taxa_servico: 6.5` → `71.5` (a taxa já está no total), e mude o arquivo. Se não soma, nem o teste nem o arquivo mudam.
- [ ] **Step 2: Rodar `bun test tests/venda-totais.test.ts tests/meus-pedidos.test.ts`.** Esperado: FALHA só nos casos novos (o módulo `venda-totais.shared.ts` não existe; e o caso de `meus-pedidos`, se foi acrescentado). Nenhum teste que já passa conta como falha esperada.
- [ ] **Step 3: Implementar.**
  - Criar os módulos e o componente.
  - No `VendaEditor`: tirar o select de forma única, o `salvarPagamentoEntrega` e o bloco das linhas 275-284. A taxa de serviço passa a ir como `_cobrar_servico`. O checkbox de 10% continua, só em mesa, para a equipe desmarcar se o cliente recusar.
  - O pagamento de uma entrega já finalizada não se edita mais. Para trocar, use o "Voltar" do recibo, que só funciona enquanto a entrega não foi concluída.
  - `ReciboDialog`: a linha "Pagamento" vira uma linha por parte de `venda_pagamentos` não estornada, com o troco na parte em dinheiro. O total impresso é `vendas.total`.
  - `comandas.tsx:263` e `TotalizacaoVendasDialog`: param de somar `taxa_servico` ao `total`.
- [ ] **Step 4: Rodar `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS, sem erro novo.
- [ ] **Step 5: Commit.** Mensagem: `Tela de pagamento dividido, com dividir por pessoas e autorização do gerente`.

### Task 6: Caixa no banco: abrir, fechar, resumo, sangria e entregas na rua

**Files:**
- Create: `drizzle/migrations/0060_caixa_fechamento.sql`
- Modify: `drizzle/migrations/meta/_journal.json`, `tests/acessos.sql` (`_auth_ok`), `scripts/db-local/concorrencia.sh` (casos `abrir` passando e `fechar`), `scripts/db-local/seed-bloco2.sql` (chamada de `bloco2_migrar_caixas`)
- Test: `tests/caixa-fiado-estoque.sql` (seções "caixa", "resumo" e "entrega")

**Interfaces:**
- Produces (SQL):
  - `CREATE UNIQUE INDEX caixa_sessoes_uma_aberta ON caixa_sessoes (deposito_id) WHERE status = 'aberta'`. Antes, se já houver duas sessões abertas na mesma loja, a migração para com `Há mais de um caixa aberto na loja <id>: feche um antes de aplicar.`
  - Colunas novas:
    - `caixa_sessoes.resumo jsonb`;
    - `vendas.cancelada_em timestamptz` e `vendas.cancelada_sessao_id uuid REFERENCES caixa_sessoes` (gravadas na Task 9 e lidas pelo resumo).
  - `abrir_caixa(_valor_abertura numeric, _observacoes text DEFAULT NULL, _deposito_id uuid DEFAULT NULL) RETURNS uuid`. Mesma assinatura. Em ordem:
    1. valor `NULL` ou `< 0` → `Valor de abertura inválido.`;
    2. trava a linha de `depositos` `FOR UPDATE`;
    3. confere se já há sessão aberta; `unique_violation` também é traduzido para `Já existe caixa aberto neste estabelecimento.`;
    4. no fim, chama `caixa_lancar_entregas_recebidas(nova sessão)`.
  - `caixa_lancar_entregas_recebidas(_sessao uuid) RETURNS int`. Interna. Para cada venda `finalizada` da loja que:
    - tem `caixa_movimentos` `venda` com `na_rua`,
    - tem a entrega `entregue`,
    - e ainda não tem nenhum `entrega_recebida`,

    grava em `_sessao` um `entrega_recebida` em dinheiro com `valor` = soma das partes em dinheiro não estornadas e `venda_id`. Devolve quantas gravou.
  - Gatilho `tg_entrega_dinheiro_recebido`, `AFTER UPDATE OF status ON entregas`, `SECURITY DEFINER`. Quando o status muda para `entregue`:
    - se a venda é `finalizada` e tem dinheiro na rua: chama `caixa_lancar_entregas_recebidas` no caixa aberto da loja, se houver um;
    - sem caixa aberto, nada; a próxima abertura recolhe.
  - Gatilho `tg_entrega_entregue_fixa`, `BEFORE UPDATE OF status ON entregas`. Se a entrega sai de `entregue` e já existe `entrega_recebida` da venda → `A entrega já foi concluída e o dinheiro já entrou no caixa.` **Exceção única:** a saída `entregue` → `cancelada` passa quando `current_setting('app.venda_desfazendo', true) = '1'`. Só `cancelar_venda` e `caixa_corrigir_autorizado` ligam esse marcador, com `set_config('app.venda_desfazendo','1',true)` (vale só na transação) antes de mexer na entrega e `'0'` logo depois (Task 9). Nenhum outro caminho da equipe tira uma entrega de `entregue`.
  - `caixa_calcular(_sessao uuid) RETURNS jsonb`. Interna, sempre ao vivo. Chaves:

    ```text
    sessao_id, status, aberto_em, fechado_em, numero_dia, abertura,
    dinheiro: { vendas, entregas_caixa_anterior, suprimentos, fiado_recebido, entradas_outras, sangrias, saidas, estornos },
    esperado_gaveta, contado, diferenca,
    na_rua: { total, entregas: [{ venda_id, numero, entregador, valor, status }] },
    por_forma: { dinheiro, pix, debito, credito, fiado },
    estornos: { dinheiro, pix, debito, credito, de_outros_caixas },
    fiado_recebido: { dinheiro, pix, debito, credito },
    taxa_servico, taxa_entrega, qtd_vendas, qtd_cancelamentos, qtd_cortesias,
    comandas_abertas: [{ venda_id, numero, mesa_numero, total }]
    ```

    As contas (M = `caixa_movimentos` da sessão S; "sinal" de um movimento original = +1 para `venda`, `entrada`, `suprimento` e `entrega_recebida`, e −1 para `sangria` e `saida`):
    - `dinheiro.vendas` = Σ M em dinheiro com `tipo='venda' AND NOT na_rua`, mais Σ `entrega_recebida` de vendas cujo `sessao_caixa_id = S`;
    - `dinheiro.entregas_caixa_anterior` = Σ `entrega_recebida` em S de vendas de outra sessão;
    - `suprimentos`, `sangrias` e `saidas` = Σ do tipo;
    - `dinheiro.fiado_recebido` = Σ `entrada` em dinheiro com `cliente_lancamento_id`;
    - `entradas_outras` = Σ `entrada` em dinheiro sem lançamento;
    - `dinheiro.estornos` = Σ (sinal do original × valor) dos `estorno` em dinheiro de S com `NOT na_rua`;
    - `esperado_gaveta` = abertura + vendas + entregas_caixa_anterior + suprimentos + fiado_recebido + entradas_outras − sangrias − saidas − estornos;
    - `por_forma.<f>` = Σ `venda` de S na forma f, menos os `estorno` em S cujo original é de S; o `fiado` é Σ das partes fiado não estornadas das vendas de S;
    - `estornos.de_outros_caixas` = Σ dos `estorno` em S cujo original é de outra sessão;
    - `na_rua.entregas`: vendas `finalizada` de S com `venda_dinheiro_na_rua(venda)` verdadeiro e partes em dinheiro não estornadas. O `entregador` é `funcionarios.nome`;
    - `qtd_vendas`: vendas `finalizada` com `sessao_caixa_id = S`;
    - `qtd_cancelamentos`: vendas com `cancelada_sessao_id = S`;
    - `qtd_cortesias`: `cortesias` com `sessao_caixa_id = S`;
    - `comandas_abertas`: vendas `aberta` da loja, `balcao` ou `mesa`, com pelo menos um item;
    - `sem_forma` não entra em conta nenhuma.
  - `caixa_resumo(_sessao_id uuid) RETURNS jsonb`. Equipe e loja ativa. Sessão aberta → `caixa_calcular`; fechada → `caixa_sessoes.resumo`.
  - `fechar_caixa(_sessao_id uuid, _valor_fechamento numeric, _observacoes text DEFAULT NULL, _autorizacao text DEFAULT NULL) RETURNS jsonb`, que devolve o resumo congelado. Antes, `DROP FUNCTION IF EXISTS public.fechar_caixa(uuid, numeric, text)`. Em ordem:
    1. trava a sessão; já fechada → `Este caixa já está fechado.`;
    2. contado `NULL` ou `< 0` → `Informe o valor contado na gaveta.`;
    3. apaga os rascunhos `aberta` sem item da loja;
    4. comanda aberta → `Há comandas abertas: #<numero> (mesa <n>), …. Finalize ou cancele antes de fechar.`;
    5. `na_rua.total > 0` → `autorizacao_consumir(_autorizacao, auth.uid(), loja, 'sessao', S, 'fechar', '{fechamento_entrega_na_rua}')`;
    6. grava `status`, `fechado_em`, `fechado_por`, `valor_fechamento`, `valor_esperado = esperado_gaveta`, `numero_dia` (regra atual), `observacoes` e `resumo` = `caixa_calcular` já com `contado` e `diferenca`.
  - `caixa_movimentar(_tipo text, _valor numeric, _motivo text) RETURNS uuid`. Equipe, caixa aberto da loja ativa. Recusas:
    - `_tipo` fora de `sangria`/`suprimento` → `Movimento inválido.`;
    - valor `<= 0` → `Valor inválido.`;
    - motivo com menos de 3 caracteres → `Informe o motivo.`;
    - sem caixa → `Abra o caixa antes de registrar o movimento.`;
    - sangria maior que `esperado_gaveta` → `A sangria passa do dinheiro esperado na gaveta (R$ X).`

    Grava com `forma='dinheiro'`, `descricao=_motivo` e `created_by=auth.uid()`.
  - `relatorio_vendas_periodo(_de date, _ate date) RETURNS jsonb`. Equipe, loja ativa. Vendas `finalizada` com `finalizada_em` entre `(_de)::timestamp AT TIME ZONE 'America/Sao_Paulo'` e `(_ate + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`; as de entrega só se a entrega está `entregue`. Chaves: `qtd`, `total`, `ticket`, `taxa_servico`, `por_tipo{balcao,mesa,entrega}` e `por_forma{dinheiro,pix,debito,credito,fiado}` (partes não estornadas).
  - **Backfill** em `public.bloco2_migrar_caixas() RETURNS jsonb`: interna, idempotente. A `0060` a chama no fim, e o `seed-bloco2.sql` também, num bloco `DO` com `to_regproc('public.bloco2_migrar_caixas') IS NOT NULL`. Sessões `fechada` sem `resumo` recebem `resumo` e `valor_esperado` de `caixa_calcular` (com `contado = valor_fechamento`). O `valor_esperado` antigo vai antes para `_bloco2_antes`.
- Consumes: `autorizacao_consumir` (Task 2); `venda_pagamentos`, `caixa_movimentos.forma/na_rua` (Task 4).

- [ ] **Step 1: Escrever os testes.**
  - **Seção "caixa":**
    - abrir com 100 → ok; abrir de novo → `Já existe caixa aberto neste estabelecimento.`; abrir com −1 → erro.
    - `caixa_movimentar('sangria', 1000, 'banco')` → `A sangria passa do dinheiro esperado na gaveta (R$ 100,00).`; `('sangria', 50, 'ab')` → `Informe o motivo.`; `('suprimento', 10, 'troco extra')` → ok.
    - Mesa com 1 item aberta → fechar → `Há comandas abertas: #<n> (mesa 5)…`.
    - Rascunho `balcao` sem item some ao fechar.
    - `fechar_caixa(S, NULL)` → `Informe o valor contado na gaveta.`
    - Fechar duas vezes → a segunda dá `Este caixa já está fechado.`
  - **Seção "resumo"** (o dia da Task 12 em SQL):
    - abertura 100;
    - balcão pix 20 + dinheiro 31 (recebido 50);
    - mesa 71,50 dividida em dinheiro 23,83 (recebido 30), pix 23,83 e débito 23,84;
    - entrega 2 Refri + taxa 5 = 17,00 em dinheiro, depois marcada `entregue`;
    - fiado 43 de clienteA (com código);
    - pagamento de fiado em dinheiro 30, gravado como postgres direto em `cliente_lancamentos` + `caixa_movimentos` com `forma`, porque a função nova é da Task 8;
    - sangria 50;
    - estorno do balcão: grave como postgres os dois `estorno` (pix 20 e dinheiro 31, `estorno_de` apontando para os originais) e marque a venda `cancelada` com `cancelada_sessao_id = S`, porque a função é da Task 9.

    Esperado:

    ```sql
    r->>'esperado_gaveta' = '120.83'
    r->'dinheiro'->>'vendas' = '71.83'      -- 31 + 23.83 + 17
    r->'dinheiro'->>'estornos' = '31.00'
    r->'por_forma'->>'dinheiro' = '40.83'
    r->'por_forma'->>'pix' = '23.83'
    r->'por_forma'->>'debito' = '23.84'
    r->'por_forma'->>'fiado' = '43.00'
    r->>'taxa_servico' = '6.50'
    r->>'taxa_entrega' = '5.00'
    r->>'qtd_vendas' = '3'
    r->>'qtd_cancelamentos' = '1'
    ```

    `fechar_caixa(S, 120.00)` devolve `diferenca = -0.83`, e `caixa_sessoes.valor_esperado = 120.83`. `caixa_resumo(S)` depois do fechamento é igual ao retorno do `fechar_caixa`.
  - **Seção "entrega":**
    - Entrega em dinheiro ainda `em_rota` → `na_rua.total = 17.00`, com o nome do entregador1, e `esperado_gaveta` sem os 17.
    - `fechar_caixa` sem código → `Esta operação precisa de autorização do gerente: Fechamento com entrega na rua.`; com código → fecha, e o `resumo` congelado tem `na_rua.total = 17.00`.
    - **`entrega: recebida sem caixa aberto entra na abertura`** (Review Focus 3):
      1. com a loja sem caixa aberto, `update entregas set status='entregue'`;
      2. nenhum `entrega_recebida` gravado;
      3. `abrir_caixa(0)` grava um `entrega_recebida` de 17,00;
      4. `caixa_resumo` do novo caixa tem `dinheiro.entregas_caixa_anterior = 17.00`;
      5. o `resumo` do caixa fechado não mudou;
      6. abrir e fechar de novo não grava um segundo.
    - Entregue com caixa aberto → `entrega_recebida` no caixa aberto, na hora.
    - `update entregas set status='em_rota'` depois disso → `A entrega já foi concluída e o dinheiro já entrou no caixa.`; o mesmo para `update entregas set status='cancelada'` direto, porque o marcador `app.venda_desfazendo` não está ligado.
  - `relatorio_vendas_periodo(hoje SP, hoje SP)` com os dados da seção "resumo" → `total = 131.50`, `por_forma.dinheiro = 40.83`.
  - Como postgres, uma sessão `fechada` sem `resumo` → `bloco2_migrar_caixas()` grava `resumo` e `valor_esperado`; rodar de novo não muda nada.
- [ ] **Step 2: Acrescentar o caso `fechar` ao `concorrencia.sh`.** A sessão A e a sessão B fecham o mesmo caixa. Esperado: B com `Este caixa já está fechado.`, e `fechado_em` gravado uma vez.
- [ ] **Step 3: Rodar `test.sh tests/caixa-fiado-estoque.sql` e `concorrencia.sh abrir fechar`.** Esperado: FALHA.
- [ ] **Step 4: Implementar a `0060`** e pôr `caixa_resumo`, `caixa_movimentar` e `relatorio_vendas_periodo` em `_auth_ok`.
- [ ] **Step 5: Rodar `reset.sh`, `test.sh tests/caixa-fiado-estoque.sql tests/acessos.sql` e `concorrencia.sh abrir finalizar fechar`.** Esperado: PASS.
- [ ] **Step 6: Commit.** Mensagem: `Caixa no banco: um aberto por loja, resumo só com dinheiro na gaveta e entregas na rua`.

### Task 7: Telas do caixa, impresso e Relatórios com o resumo do banco

**Files:**
- Create: `src/lib/caixa-resumo.ts`, `src/lib/data-sp.ts`
- Modify: `src/lib/caixaReport.ts`, `src/routes/_authenticated/caixa.tsx`, `src/components/FechamentoCaixaDialog.tsx`, `src/components/EntregasPendentesDialog.tsx`, `src/routes/_authenticated/relatorios.tsx`, `src/lib/venda-rpc.ts` (ou um `caixa-rpc` vizinho: `abrirCaixa`, `fecharCaixa`, `movimentarCaixa`)
- Test: `tests/caixa-report.test.ts` (reescrito), `tests/data-sp.test.ts`

**Interfaces:**
- Consumes: `caixa_resumo`, `fechar_caixa`, `caixa_movimentar`, `relatorio_vendas_periodo` (Task 6); `AutorizacaoGerenteDialog` (Task 2).
- Produces:
  - `caixa-resumo.ts`: `type CaixaResumo` com as chaves de `caixa_calcular` (números como `number`), e `buscarCaixaResumo(sessaoId: string): Promise<CaixaResumo>`, que converte os textos numéricos com `Number`.
  - `caixaReport.ts`:
    - `buildCaixaReportLines(r: CaixaResumo, meta: { empresa: ThermalEmpresa | null; abertoPorNome?: string | null; fechadoPorNome?: string | null }): string[]`;
    - `fetchCaixaReport(sessaoId: string): Promise<{ resumo: CaixaResumo; meta: ... }>`;
    - `calcTotais` sai, porque o banco calcula.
    - O impresso tem, em ordem: vendas por forma, `estornos de vendas de outros caixas` (só se houver), taxas, fiado recebido por forma, a seção de dinheiro (abertura, vendas em dinheiro, `dinheiro de entrega de caixa anterior` se houver, suprimentos, fiado em dinheiro, sangrias, saídas, estornos), `SALDO ESPERADO EM CAIXA`, `na rua com o entregador` (se houver), contado e diferença, e quantidade de vendas, cancelamentos e cortesias.
  - `data-sp.ts`: `hojeSaoPaulo(agora?: Date): string` e `inicioDoMesSaoPaulo(agora?: Date): string`, ambos `YYYY-MM-DD` via `Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" })`.
  - `caixa.tsx`:
    - o resumo vem de `buscarCaixaResumo`, com a consulta invalidada pelos mesmos eventos de tempo real de hoje;
    - o cálculo local (linhas 154-174) e o `imprimirResumo` local saem; o impresso usa `buildCaixaReportLines`;
    - sangria e suprimento passam por `caixa_movimentar`, com motivo obrigatório;
    - o "Valor contado" é obrigatório, e o botão Fechar fica desabilitado vazio;
    - antes de fechar, a tela mostra `comandas_abertas` e `na_rua.entregas` (entregador e valor);
    - com dinheiro na rua, o botão vira "Fechar com autorização do gerente" e abre `AutorizacaoGerenteDialog` com `{kind:"sessao", action:"fechar"}` e `["fechamento_entrega_na_rua"]`.
  - `relatorios.tsx`:
    - `de`/`ate` começam com `inicioDoMesSaoPaulo()`/`hojeSaoPaulo()`;
    - os limites do período vão como datas para `relatorio_vendas_periodo`, e a aba Vendas usa o retorno dessa função;
    - a aba Caixas lê `valor_esperado`, `valor_fechamento` e `resumo->diferenca` das sessões;
    - as listas de detalhe (ranking, comandas, entregas) filtram pelo mesmo intervalo, em `America/Sao_Paulo`.

- [ ] **Step 1: Escrever os testes.**
  - `data-sp.test.ts`: `hojeSaoPaulo(new Date("2026-12-15T01:30:00Z"))` → `"2026-12-14"`; `inicioDoMesSaoPaulo(new Date("2027-01-01T02:00:00Z"))` → `"2026-12-01"`.
  - `caixa-report.test.ts`, com um `CaixaResumo` fixo igual ao da seção "resumo" da Task 6:
    - as linhas contêm `row("SALDO ESPERADO EM CAIXA:", money(120.83))`, `row("Valor contado:", money(120))` e uma linha "Diferença:" com `-R$ 0,83`;
    - não contêm "na rua com o entregador" quando `na_rua.total = 0`;
    - com `na_rua.total = 17` contêm `na rua com o entregador` e `17,00`;
    - com `dinheiro.entregas_caixa_anterior = 17` contêm `dinheiro de entrega de caixa anterior`.
- [ ] **Step 2: Rodar `bun test tests/data-sp.test.ts tests/caixa-report.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Caixa, impresso e Relatórios mostram o resumo calculado no banco, com datas de São Paulo`.

### Task 8: Fiado: pagamento com forma, caixa aberto e chave única

**Files:**
- Create: `drizzle/migrations/0061_fiado.sql`
- Modify: `drizzle/migrations/meta/_journal.json`, `src/routes/_authenticated/fiado.tsx`, `src/lib/fiado.shared.ts`, `tests/acessos.sql` (a assinatura nova de `registrar_pagamento_fiado` continua na lista pelo nome), `scripts/db-local/concorrencia.sh` (caso `fiado`), `scripts/db-local/seed-bloco2.sql` (chamada de `bloco2_migrar_fiado`)
- Create: `src/lib/fiado-rpc.ts`
- Test: `tests/caixa-fiado-estoque.sql` (seção "fiado"), `tests/fiado-autorizacao.test.ts`, `tests/fiado-autorizacao.sql` (existente; só roda)

**Interfaces:**
- Produces (SQL):
  - `cliente_lancamentos` ganha:
    - `chave uuid`, com `CREATE UNIQUE INDEX ... ON cliente_lancamentos (deposito_id, chave) WHERE chave IS NOT NULL`;
    - `estorno_de uuid REFERENCES cliente_lancamentos(id)`;
    - `CHECK (forma_pagamento IS NULL OR forma_pagamento IN ('dinheiro','pix','debito','credito','fiado','sem_forma'))`.
  - Backfill em `public.bloco2_migrar_fiado() RETURNS jsonb` (interna, idempotente, chamada no fim da `0061` e no `seed-bloco2.sql`, num bloco `DO` com `to_regproc('public.bloco2_migrar_fiado') IS NOT NULL`): crédito sem `venda_id` e sem forma → `forma_pagamento = 'sem_forma'`, e o `caixa_movimentos` ligado (`cliente_lancamento_id`) → `forma = 'sem_forma'`. Esses valores não entram em fechamento nenhum.
  - `validar_autorizacao_debito_fiado()` recriada: débito com `estorno_de IS NOT NULL` passa sem conferir `pode_comprar_fiado`. O débito que compensa um crédito não é compra nova, e o histórico fica intacto mesmo com o fiado revogado.
  - `registrar_pagamento_fiado(_cliente_id uuid, _valor numeric, _forma_pagamento text, _chave uuid, _descricao text DEFAULT NULL) RETURNS jsonb`, com o retorno `{lancamento_id, saldo_depois, repetido}`. Antes, `DROP FUNCTION IF EXISTS public.registrar_pagamento_fiado(uuid, numeric, text, text)`. Em ordem:
    1. equipe e loja do cliente;
    2. `_chave` nula → `Chave do pagamento ausente.`;
    3. chave já usada na loja → devolve o lançamento existente com `repetido = true`, sem gravar nada;
    4. forma fora de dinheiro, pix, débito e crédito → `Informe a forma de pagamento.`;
    5. valor `<= 0` → `Valor inválido.`;
    6. sem caixa aberto → `Abra o caixa antes de receber o fiado.`;
    7. grava o crédito com `chave` e o `caixa_movimentos` `entrada` com `forma` e `cliente_lancamento_id`.

    Pagar mais do que deve é aceito: o saldo fica negativo, ou seja, crédito do cliente. A conferência de chave repetida usa `INSERT ... ON CONFLICT (deposito_id, chave) WHERE chave IS NOT NULL DO NOTHING` e depois lê a linha, para que duas chamadas ao mesmo tempo gravem uma vez só.
- Produces (TS), em `fiado.shared.ts`: `mensagemCredito(saldoDevedor: number, valorPago: number): string | null`, que devolve `"O cliente vai ficar com R$ X de crédito"` (X formatado em pt-BR) quando `valorPago > saldoDevedor`, senão `null`.
- `fiado-rpc.ts`: wrapper tipado e estreito de `registrar_pagamento_fiado`, no padrão de `src/lib/equipe-resumo.ts`, com um comentário `TODO: remover quando o Lovable regerar types.ts`. `registrarPagamentoFiado(p: { clienteId: string; valor: number; forma: "dinheiro" | "pix" | "debito" | "credito"; chave: string; descricao?: string }): Promise<{ lancamento_id: string; saldo_depois: number; repetido: boolean }>`, que lança `Error(error.message)`. Sem ele o `tsc` falha com a assinatura nova, porque `types.ts` não é editado.
- `fiado.tsx` (chama `registrarPagamentoFiado`, nunca `supabase.rpc` direto):
  - o formulário de pagamento exige a forma (sem "fiado");
  - a `chave` é `crypto.randomUUID()`, gerada quando o formulário abre e trocada só depois de sucesso;
  - o botão fica desabilitado durante o envio;
  - com `mensagemCredito` não nula, pede confirmação com esse texto.

- [ ] **Step 1: Escrever os testes.**
  - `fiado-autorizacao.test.ts` (ou um `fiado.test.ts` novo): `mensagemCredito(23, 30)` → `"O cliente vai ficar com R$ 7,00 de crédito"`; `mensagemCredito(23, 23)` → `null`.
  - SQL, seção "fiado":
    - pagar 30 em dinheiro com a chave K → `repetido = false`, `saldo_depois` = saldo − 30, e um `entrada` com `forma='dinheiro'` no caixa;
    - de novo com K → `repetido = true`, sem lançamento nem movimento novo;
    - sem forma → `Informe a forma de pagamento.`; forma `fiado` → o mesmo erro;
    - sem caixa aberto → `Abra o caixa antes de receber o fiado.`;
    - pagar 100 com saldo 53 → aceito, `saldo_depois = -47`;
    - em pix, o `caixa_resumo` mostra `fiado_recebido.pix` e não muda `esperado_gaveta`;
    - com `pode_comprar_fiado = false`, um débito com `estorno_de` passa e um débito sem `estorno_de` continua recusado;
    - o lançamento antigo do seed sem forma ficou `sem_forma`.
- [ ] **Step 2: Acrescentar o caso `fiado` ao `concorrencia.sh`.** A sessão A e a sessão B mandam a mesma chave. Esperado: 1 lançamento, 1 movimento, e B devolve `repetido = true`.
- [ ] **Step 3: Rodar `bun test`, `test.sh tests/caixa-fiado-estoque.sql` e `concorrencia.sh fiado`.** Esperado: FALHA.
- [ ] **Step 4: Implementar a `0061`, `mensagemCredito` e a tela.** O limite de fiado é aplicado no `finalizar_venda` (Task 4); o pagamento não tem limite.
- [ ] **Step 5: Rodar `reset.sh`, `test.sh tests/caixa-fiado-estoque.sql tests/acessos.sql tests/fiado-autorizacao.sql`, `concorrencia.sh` (todos os casos), `bun test` e `bunx tsc --noEmit`.** Esperado: PASS.
- [ ] **Step 6: Commit.** Mensagem: `Fiado: pagamento com forma, caixa aberto e chave única contra clique duplo`.

### Task 9: Cancelar, reabrir e corrigir desfazem tudo junto

**Files:**
- Create: `drizzle/migrations/0062_desfazer_venda.sql`
- Modify: `drizzle/migrations/meta/_journal.json`, `src/lib/cash-correction-rules.ts`, `src/components/CashCorrectionDialog.tsx`, `src/components/VendaEditor.tsx` (`cancelar`), `src/components/ReciboDialog.tsx` (botão "Cancelar venda"), `src/lib/venda-rpc.ts` (`cancelarVenda`), `scripts/db-local/concorrencia.sh` (caso `cancelar`)
- Test: `tests/caixa-fiado-estoque.sql` (seções "cancelar", "reabrir" e "correção"), `tests/cash-correction-rules.test.ts`, `tests/reabrir-venda-direto.sql` e `tests/reabrir-venda.sql` (ajustados ao livro com estorno)

**Interfaces:**
- Produces (SQL):
  - `venda_estornar(_venda uuid, _sessao_destino uuid, _operador uuid, _motivo_estoque text, _descricao text) RETURNS void`. Interna. Para cada `venda_pagamentos` não estornado da venda:
    - marca `estornado_em` e `estorno_motivo = _descricao`;
    - **parte que não é fiado:** grava em `_sessao_destino` um `caixa_movimentos` `estorno` com a mesma `forma` e o mesmo `valor`, `estorno_de` = o movimento original e `venda_id`. `na_rua` = `venda_dinheiro_na_rua(venda)` (Task 4) para a parte em dinheiro. Uma parte em dinheiro com `na_rua = false` maior que o `esperado_gaveta` do destino → `O caixa não tem dinheiro suficiente para devolver R$ X.`;
    - **parte fiado:** grava um `cliente_lancamentos` `credito` com o valor, `venda_id`, `forma_pagamento='fiado'` e a descrição. Se o cliente já tinha pago a dívida, ele fica com crédito.

    Depois, devolve o estoque com `estoque_mover(+qtd, _motivo_estoque, ...)` de cada item, em ordem de produto. Nada é apagado.
  - `cancelar_venda(_venda_id uuid, _motivo text DEFAULT NULL, _autorizacao text DEFAULT NULL) RETURNS uuid`. Antes, `DROP FUNCTION IF EXISTS public.cancelar_venda(uuid)`. Trava a venda.
    - **`aberta`:** equipe, sem autorização. `status='cancelada'`, `cancelada_em=now()`, a entrega vai para `cancelada`. Antes de mexer na entrega, liga `app.venda_desfazendo` (Task 6) e desliga depois; assim também passa a entrega já `entregue`.
    - **`finalizada`:**
      1. motivo com menos de 3 caracteres → `Informe o motivo do cancelamento.`;
      2. NFC-e ativa → a mesma mensagem do `venda_reabrir_direto`;
      3. sem caixa aberto → `Abra o caixa para cancelar uma venda finalizada.`;
      4. `autorizacao_consumir(..., 'venda', v, 'cancelar', '{cancelamento}')`;
      5. `venda_estornar(v, caixa aberto, auth.uid(), 'cancelamento', 'Cancelamento da venda #n: <motivo>')`;
      6. `status='cancelada'`, `cancelada_em`, `cancelada_sessao_id` = caixa aberto, entrega `cancelada` (com o marcador `app.venda_desfazendo` ligado, inclusive se a entrega já estava `entregue`);
      7. `caixa_auditoria` com `acao='cancelar'`, `antes` e `depois`.
    - **`cancelada`:** devolve o id sem fazer nada (age uma vez só).
  - `venda_reabrir_direto(_venda uuid)`: mesma assinatura e as mesmas conferências e mensagens. Os laços de estoque e fiado e o `DELETE FROM caixa_movimentos` dão lugar a `venda_estornar(v, v.sessao_caixa_id, user_id, 'reabertura', 'Reabertura da venda #n (botão Voltar)')`. Continua gravando `caixa_auditoria`.
  - `caixa_corrigir_autorizado(_token_hash, _operador_id, _deposito_id, _dados, _motivo)`: mesma assinatura e as mesmas conferências.
    - **O marcador `app.venda_desfazendo`** é ligado nas ações `excluir` e `reabrir` de venda antes de mexer na entrega, e desligado logo depois.
    - **Venda `excluir`:** `venda_estornar` (motivo de estoque `correcao`, destino = caixa da venda, que precisa estar aberto como hoje), `status='cancelada'`, `cancelada_sessao_id`, entrega `cancelada`.
    - **Venda `reabrir`:** `venda_estornar` (motivo `reabertura`) e `status='aberta'`.
    - **Venda `editar`:**
      - `_dados` tem `itens`, `cliente_id`, `pagamentos` (o formato de `finalizar_venda`), `desconto`, `taxa_entrega`, `servico` e `observacoes`; saem `forma_pagamento` e `valor_recebido`;
      - faz `venda_estornar` (motivo `correcao`) e troca os itens (o preço unitário editado pelo gerente continua valendo, só aqui);
      - recalcula com `venda_calcular` (os motivos são ignorados, porque o gerente já autorizou), confere a soma dos pagamentos e chama `venda_lancar`.
    - **Movimento `excluir`:** grava um `estorno` com `estorno_de` = o movimento. Se o movimento está ligado a um recebimento de fiado, grava também um `debito` com `estorno_de` = o crédito.
    - **Movimento `editar`:** o mesmo estorno, mais um movimento novo com o tipo e o valor novos (e um crédito novo, se o original era recebimento de fiado). Nenhum `UPDATE` ou `DELETE` em `caixa_movimentos` ou `cliente_lancamentos`.
- Produces (TS):
  - `cash-correction-rules.ts`: `saleCorrectionSchema` troca `forma_pagamento` e `valor_recebido` por `pagamentos: z.array(z.object({ forma: z.enum(["dinheiro","pix","debito","credito","fiado"]), valor: z.number().finite().positive(), recebido: z.number().finite().positive().optional() })).min(1)`. Fiado sem `cliente_id` → `Selecione o cliente para a venda no fiado.`
  - `correctionTotals(sale)` → `{ subtotal, desconto, taxaServico, total }` chamando `calcularTotaisVenda` (Task 5), sem copiar a conta; sai o `pagar`. O que vale na correção é o total do banco (`venda_calcular`).
  - `CashCorrectionDialog` usa `PagamentoDividido` (Task 5).
  - `venda-rpc.ts`: `cancelarVenda(vendaId: string, p: { motivo?: string; autorizacao?: string | null }): Promise<void>`.
  - `ReciboDialog`: botão "Cancelar venda" para venda `finalizada`. Pede o motivo; se quem opera não é gerente, abre `AutorizacaoGerenteDialog` com `{kind:"venda", action:"cancelar"}` e `["cancelamento"]`.
  - `VendaEditor.cancelar()` (venda aberta) chama `cancelarVenda` sem motivo.

- [ ] **Step 1: Escrever os testes.**
  - `cash-correction-rules.test.ts`:
    - `correctionTotals({itens:[{quantidade:1,preco_unitario:65}],desconto:0,taxa_entrega:0,servico:true,...}).total` → `71.5`;
    - `saleCorrectionSchema` recusa `pagamentos: []` e aceita duas partes.
  - SQL, seção "cancelar":
    - **Comanda aberta** cancelada por caixa1 sem autorização → `status='cancelada'`, sem movimento.
    - **Balcão pix 20 + dinheiro 31:**
      - como caixa1, sem código → `Esta operação precisa de autorização do gerente: Cancelamento de venda finalizada.`;
      - como gerente1 com motivo → 2 `estorno`, os 2 `venda_pagamentos` com `estornado_em`, estoque devolvido com `motivo='cancelamento'` e `esperado_gaveta` 31 menor;
      - chamar de novo → sem novos lançamentos.
    - **`cancelar: dinheiro maior que a gaveta`:** depois de sangria até a gaveta ficar com 10, cancelar uma venda de 31 em dinheiro → `O caixa não tem dinheiro suficiente para devolver R$ 31,00.`
    - **`cancelar: entrega na rua não tira da gaveta`:** entrega em dinheiro `em_rota` cancelada → o `estorno` tem `na_rua = true`, e o `esperado_gaveta` não muda.
    - **`cancelar: venda de entrega já entregue`:** entrega em dinheiro `entregue` com `entrega_recebida` no caixa, cancelada por gerente1 → a venda fica `cancelada`, a entrega fica `cancelada`, o `estorno` tem `na_rua = false` e o `esperado_gaveta` cai o valor da venda. Depois, como caixa1, `update entregas set status='cancelada'` direto numa entrega `entregue` → `A entrega já foi concluída e o dinheiro já entrou no caixa.`
    - **Venda de caixa já fechado**, cancelada com outro caixa aberto:
      - o estorno vai para o caixa aberto;
      - o `resumo` do fechado não muda;
      - o resumo do aberto tem `estornos.de_outros_caixas` = valor da venda.
    - Sem caixa aberto → `Abra o caixa para cancelar uma venda finalizada.`
    - **Fiado com cliente revogado:** venda fiado 43, depois `pode_comprar_fiado = false`, e cancelar → um `credito` 43; saldo volta.
  - Seção "reabrir":
    - venda com pix 20 + dinheiro 31 → `venda_reabrir_direto`: status `aberta`, 2 `estorno`, e nenhum `caixa_movimentos` apagado (a contagem antes e depois só cresce);
    - finalizar de novo com dinheiro 51 → `por_forma.dinheiro` do resumo = 51, e `por_forma.pix` = 0.
  - Seção "correção":
    - excluir um suprimento de 10 por correção autorizada → um `estorno` e `esperado_gaveta` 10 menor, com o suprimento ainda no banco;
    - editar um recebimento de fiado de 30 para 25 → saldo do cliente +5 e nenhum `UPDATE` (o `valor` da linha original continua 30);
    - editar uma venda para dois pagamentos → `venda_pagamentos` com 2 linhas ativas.
  - Ajuste `tests/reabrir-venda-direto.sql` e `tests/reabrir-venda.sql`: onde conferem que o movimento `venda` sumiu, passam a conferir o `estorno` compensando.
- [ ] **Step 2: Acrescentar o caso `cancelar` ao `concorrencia.sh`.** gerente1 cancela a mesma venda finalizada nas duas sessões. Esperado: um conjunto de estornos só.
- [ ] **Step 3: Rodar `bun test tests/cash-correction-rules.test.ts`, `test.sh tests/caixa-fiado-estoque.sql` e `concorrencia.sh cancelar`.** Esperado: FALHA.
- [ ] **Step 4: Implementar a `0062` e as telas.**
- [ ] **Step 5: Rodar `reset.sh`, `test.sh` (todos os `tests/*.sql`, menos `tests/caixa-fiado-estoque-gravacao-direta.sql`, que só passa na Task 11), `concorrencia.sh`, `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS. Um SQL antigo que falhava antes do bloco continua listado no runbook do Bloco 1 e não conta.
- [ ] **Step 6: Commit.** Mensagem: `Cancelar, reabrir e corrigir lançam estornos: estoque, caixa, fiado e pagamentos juntos`.

### Task 10: Estoque com histórico completo e cortesias por função

**Files:**
- Create: `drizzle/migrations/0063_estoque.sql`, `src/components/AjustarEstoqueDialog.tsx`
- Modify: `drizzle/migrations/meta/_journal.json`, `src/routes/_authenticated/produtos.tsx` (payload e formulário), `src/components/CortesiaEditor.tsx` (`salvar`), `src/routes/_authenticated/cortesias.tsx:118`, `src/lib/venda-rpc.ts` (`ajustarEstoque`, `salvarCortesia`, `excluirCortesia`), `tests/acessos.sql` (`_auth_ok`)
- Test: `tests/caixa-fiado-estoque.sql` (seções "estoque" e "cortesia"), `tests/produtos-planilha.test.ts` (se fixa o retorno da importação)

**Interfaces:**
- Consumes: `estoque_mover` (Task 4).
- Produces (SQL):
  - Gatilho `tg_produtos_estoque_protegido`, `BEFORE UPDATE OF estoque_atual ON produtos`. `NEW.estoque_atual IS DISTINCT FROM OLD.estoque_atual`, com `current_setting('app.estoque_por_funcao', true)` diferente de `'1'` e `auth.role()` diferente de `service_role` → `Use Ajustar estoque.` (a mesma mensagem que a Task 1 espera)
  - Gatilho `tg_produtos_estoque_inicial`, `AFTER INSERT ON produtos`, `SECURITY DEFINER`. Com `estoque_atual <> 0`, grava `estoque_movimentos` `entrada` (ou `saida`, se negativo) com `motivo='estoque_inicial'`.
  - `estoque_ajustar(_produto uuid, _nova_quantidade numeric, _motivo text, _observacao text DEFAULT NULL) RETURNS numeric`, que devolve o delta.
    - Equipe e loja ativa; trava o produto.
    - `_motivo` fora de `contagem`, `perda`, `quebra` e `outro` → `Motivo inválido.`; `outro` sem observação → `Descreva o motivo.`
    - Grava `estoque_mover(nova − atual, 'ajuste_' || _motivo, coalesce(_observacao, rótulo), auth.uid())`.
  - `cortesia_salvar(_id uuid, _tipo text, _cliente_id uuid, _justificativa text, _itens jsonb) RETURNS uuid`. `_id` nulo cria; `_itens` é `[{produto_id, quantidade}]`.
    - Recusas: `_tipo` fora de `cortesia`/`desperdicio` → `Tipo inválido.`; justificativa vazia → `Justificativa é obrigatória.`; sem itens → `Adicione ao menos um produto.`
    - O custo vem de `produtos.preco_custo`. `sessao_caixa_id` = caixa aberto ou `NULL`.
    - Na edição, devolve o estoque dos itens antigos (`estoque_mover(+q, tipo, ..., _cortesia)`) e baixa os novos, numa transação.
    - Grava `total_custo`.
  - `cortesia_excluir(_id uuid) RETURNS void`. Devolve o estoque dos itens com o motivo do tipo da cortesia e descrição `Exclusão de <tipo>`, e depois apaga a cortesia (os itens caem pelo `ON DELETE CASCADE`; os movimentos ficam, com `cortesia_id = NULL`).
  - `produtos_importar(_deposito_id, _itens)`: mesma assinatura e retorno. A atualização de `estoque_atual` passa por `estoque_mover(nova − atual, 'importacao', 'Importação da planilha', auth.uid())`. O produto novo entra com o estoque e ganha o movimento `estoque_inicial` pelo gatilho.
- Produces (TS):
  - `AjustarEstoqueDialog({ produto, onClose, onSaved }: { produto: { id: string; descricao: string; estoque_atual: number; unidade: string }; onClose: () => void; onSaved?: () => void })`. Pede a nova quantidade e o motivo (Contagem, Perda, Quebra, Outro); "Outro" exige descrição.
  - `produtos.tsx`:
    - `estoque_atual` sai do payload da edição;
    - na edição, o campo vira texto só de leitura com o botão `Ajustar estoque`;
    - na criação, o campo se chama "Estoque inicial";
    - a lista de produtos ganha o botão `Ajustar estoque`.
  - `CortesiaEditor.salvar()` vira uma chamada a `salvarCortesia`; `cortesias.tsx:118` vira `excluirCortesia`.

- [ ] **Step 1: Escrever os testes.**
  - Seção "estoque":
    - como caixa1, `update produtos set estoque_atual = 0 where id = Cerveja` → `pg_temp.erro(...) = 'Use Ajustar estoque.'`;
    - **`estoque: salvar produto não mexe no estoque`** (Review Focus 5): `update produtos set preco_venda = 9, descricao = 'Cerveja' where id = Cerveja` → ok, e o estoque não muda;
    - `estoque_ajustar(Cerveja, 44, 'contagem')` com estoque 45 → devolve `-1`, e o movimento tem `motivo='ajuste_contagem'` e `created_by = caixa1`;
    - `estoque_ajustar(..., 'outro')` sem observação → `Descreva o motivo.`;
    - insert de produto com `estoque_atual = 12` → 1 movimento `estoque_inicial` de 12;
    - `produtos_importar` mudando o estoque da Cerveja de 44 para 40 → movimento `importacao` de 4;
    - para cada produto do arquivo, a soma assinada dos movimentos desde o começo do arquivo bate com a mudança de `estoque_atual`.
  - Seção "cortesia":
    - `cortesia_salvar(NULL, 'cortesia', clienteB, 'aniversário', '[{"produto_id":"<Cerveja>","quantidade":1}]')` → estoque −1, 1 movimento `motivo='cortesia'` com `cortesia_id`, e `total_custo` = custo da Cerveja;
    - editar para 2 → estoque −2 no total, com 1 devolução e 1 baixa nova;
    - `cortesia_excluir` → estoque de volta ao inicial, cortesia apagada e movimentos guardados;
    - `cortesia_salvar` com justificativa vazia → `Justificativa é obrigatória.`
- [ ] **Step 2: Rodar `test.sh tests/caixa-fiado-estoque.sql`.** Esperado: FALHA.
- [ ] **Step 3: Implementar a `0063`, o diálogo e as telas.** Ponha `estoque_ajustar`, `cortesia_salvar` e `cortesia_excluir` em `_auth_ok`.
- [ ] **Step 4: Rodar `reset.sh`, `test.sh` (todos, menos `tests/caixa-fiado-estoque-gravacao-direta.sql`, que só passa na Task 11), `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Estoque só muda por função e sempre deixa movimento; cortesias numa transação`.

### Task 11: A equipe só lê as tabelas de dinheiro e estoque

**Files:**
- Create: `drizzle/migrations/0064_somente_leitura.sql`
- Modify: `drizzle/migrations/meta/_journal.json`, `tests/acessos.sql` (os "controles positivos" que hoje inserem `caixa_movimentos` como equipe, por volta das linhas 146 e 267, e a lista "Nenhuma política velha sobra"); `src/lib/cadastro-identidade.server.ts` só se a decisão D3 do Bloco 1 ainda não estiver no branch
- Test: `tests/caixa-fiado-estoque-gravacao-direta.sql` (da Task 1), `tests/acessos.sql`, `tests/cadastro-identidade.test.ts`

**Interfaces:**
- Produces (SQL):
  - Tabelas: `vendas`, `venda_itens`, `venda_pagamentos`, `caixa_sessoes`, `caixa_movimentos`, `cliente_lancamentos`, `estoque_movimentos`, `cortesias` e `cortesia_itens`. Em cada uma:
    - `DROP POLICY IF EXISTS "Equipe opera a loja ativa"`;
    - `DROP POLICY IF EXISTS "Equipe lê a loja ativa"` (a Task 4 já a criou em `venda_pagamentos`; sem o DROP a migração falha ou duplica);
    - `CREATE POLICY "Equipe lê a loja ativa" FOR SELECT TO authenticated USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe()))`;
    - `REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ... FROM PUBLIC, anon, authenticated`.
  - As políticas "Cliente lê as próprias linhas" de `vendas` e `cliente_lancamentos` (0051) continuam.
  - `produtos` continua com a política de operação do Bloco 1; `estoque_atual` é protegido pelo gatilho da Task 10.
- Produces (TS):
  - **Excluir cliente com histórico:** a decisão D3 do Bloco 1 (rodada de decisões em `seguranca-acessos`, em `excluirUsuarioCompleto` e `cadastro-identidade.server.ts`) bloqueia a exclusão de cliente com vendas ou fiado e inativa o cadastro. No começo da execução, confira no branch:
    - `cadastro-identidade.server.ts` não tem mais `update` de `vendas.cliente_id` nem `delete` de `cliente_lancamentos`;
    - existe teste do D3 em `tests/cadastro-identidade.test.ts`.
  - Se estiver lá, esta task só confere (Step 1) e não muda o servidor. Se não estiver, **pare e avise**: a mudança é do Bloco 1, e não deve ser duplicada aqui.

- [ ] **Step 1: Atualizar os testes.**
  - Em `tests/acessos.sql`:
    - os inserts de `caixa_movimentos`/`venda_itens` como equipe passam a esperar `-1`;
    - acrescentar, para caixa1 na L1, `afeta` = `-1` em insert, update e delete de cada uma das nove tabelas;
    - a mesma persona continua lendo: `conta('vendas') > 0` e `conta('venda_pagamentos') = 1` (o pagamento que o backfill do seed grava na venda `…a11`, da L1; confira no seed);
    - `como('clienteA')`: `conta('vendas')` continua 1, `conta('cliente_lancamentos')` continua 1 e `conta('venda_pagamentos') = 0`;
    - `como('anon')`: `conta('venda_pagamentos') = 0`;
    - toda política dessas nove tabelas é `SELECT` (`select count(*) from pg_policies where tablename in (...) and cmd <> 'SELECT'` = 0), e cada tabela tem exatamente uma política `"Equipe lê a loja ativa"` (`count(*) = 1` por tabela).
  - Rode `grep -nE "from\('(vendas|cliente_lancamentos)'\)\.(update|delete)" src/lib/cadastro-identidade.server.ts`. Esperado: nenhuma linha. E `bun test tests/cadastro-identidade.test.ts` passa com o teste do D3.
- [ ] **Step 2: Rodar `test.sh tests/acessos.sql tests/caixa-fiado-estoque-gravacao-direta.sql`.** Esperado: FALHA (a equipe ainda grava).
- [ ] **Step 3: Implementar a `0064`.**
- [ ] **Step 4: Rodar `reset.sh`, `test.sh` (todos), `concorrencia.sh`, `bun test` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).**
  - Esperado: PASS, com `tests/caixa-fiado-estoque-gravacao-direta.sql` (Task 1) passando agora.
  - Depois rode `grep -rnE -A4 "from\(\"(vendas|venda_itens|venda_pagamentos|caixa_sessoes|caixa_movimentos|cliente_lancamentos|estoque_movimentos|cortesias|cortesia_itens)\"\)" src | grep -E "\.(insert|update|delete|upsert)\("`. Esperado: nenhuma linha.
- [ ] **Step 5: Commit.** Mensagem: `Equipe só lê vendas, caixa, fiado, estoque e cortesias; grava só pelas funções`.

### Task 12: Teste de uso real no banco local

**Files:**
- Create: `scripts/db-local/roteiro-bloco2.sql`, `docs/superpowers/runbooks/2026-12-14-bloco2-teste-de-uso.md`
- Modify: `.env.local` (ignorado pelo git; igual ao do Bloco 1)

**Interfaces:**
- `roteiro-bloco2.sql`, aplicado depois do `reset.sh` com `docker exec -i supabase_db_entregas-local psql -U postgres -d postgres < scripts/db-local/roteiro-bloco2.sql`:
  - fecha a sessão `…f1` do seed por `fechar_caixa` como admin1, com o contado igual ao esperado;
  - cria Cerveja (8,00, estoque 50), Refri (6,00, estoque 3) e Porção (35,00, estoque 20) na L1, com tag de preço depósito;
  - grava `limite_fiado = 50` na clienteA.

- [ ] **Step 1: Subir o app no banco local.** `bun run dev` com o `.env.local`, aberto no Browser pane.
- [ ] **Step 2: Percorrer o dia de loja e anotar ok ou falha em cada item do runbook:**
  1. caixa1 abre o caixa com 100,00.
  2. **Balcão:** 2 Cerveja + 1 Porção = 51,00, pago em pix 20,00 e dinheiro 31,00 com recebido 50,00 (troco 19,00). Conferir que lançar o item responde na hora.
  3. **Comanda mesa 5:** 3 Cerveja + 1 Porção + 1 Refri = 65,00, com 10% = 6,50, total 71,50, e `Dividir por N pessoas` = 3 → 23,83 + 23,83 + 23,84, em dinheiro (recebido 30,00), pix e débito.
  4. **Entrega:** 2 Refri + taxa 5,00 = 17,00, em dinheiro (recebido 20,00), com entregador1. Depois, numa venda nova, 1 Refri mostra `estoque do sistema: 0` sem bloquear; descarte essa venda.
  5. **Fiado:** clienteA, 1 Porção + 1 Cerveja = 43,00. A tela avisa que passa do limite (saldo 10 + 43 = 53 > 50) e pede o gerente; gerente1 autoriza.
  6. **Pagamento de fiado:** clienteA paga 30,00 em dinheiro, com clique duplo no botão. Só um lançamento; saldo 23,00.
  7. **Sangria** de 50,00, motivo "depósito no banco".
  8. **Cortesia:** 1 Cerveja para clienteB.
  9. **Cancelar** a venda do balcão (passo 2) como caixa1, com o código de gerente1.
  10. **Ajustar estoque:** Cerveja contada em 44 (motivo Contagem).
  11. **Fechar com a entrega na rua:** bloqueia e lista a entrega com entregador1 e R$ 17,00. entregador1 marca entregue pelo portal; o fechamento libera.
  12. **Fechar** com contado 120,00.
- [ ] **Step 3: Conferir que os números batem nas três telas**, e anotar no runbook:

  | Número | Tela do caixa | Impresso | Relatórios |
  |---|---|---|---|
  | Esperado na gaveta | 120,83 | 120,83 | aba Caixas: 120,83 |
  | Contado / diferença | 120,00 / −0,83 | igual | igual |
  | Dinheiro / pix / débito / fiado | 40,83 / 23,83 / 23,84 / 43,00 | igual | aba Vendas do dia: igual, total 131,50 |
  | Taxa de serviço / entrega | 6,50 / 5,00 | igual | taxa de serviço 6,50 |
  | Vendas / cancelamentos / cortesias | 3 / 1 / 1 | igual | 3 vendas |
  | Estoque Cerveja / Refri / Porção | 44 / 0 / 18 | — | aba Estoque: igual |

  O histórico de movimentos da Cerveja mostra venda, cancelamento, cortesia e ajuste. Refaça também o "Voltar" de uma venda dividida e confira que o caixa volta ao número de antes.
- [ ] **Step 4: Corrigir cada falha com teste antes** (no SQL ou no `bun test`), no commit da área. Repetir o roteiro até tudo dar ok.
- [ ] **Step 5: Commit do script e do runbook preenchido.** Mensagem: `Roteiro de uso real do bloco 2 no banco local`.

### Task 13: Preparar a aplicação no Lovable (executar só com OK do Ryan)

**Files:**
- Create: `docs/superpowers/runbooks/2026-12-14-bloco2-aplicar-lovable.md`, `docs/superpowers/runbooks/bloco2-estado-local-antes.csv`, `docs/superpowers/runbooks/bloco2-voltar.sql`, `docs/superpowers/runbooks/bloco2-conferir-dados.sql`
- Modify: `AGENTS.md`

- [ ] **Step 1: Exportar o "antes".**
  - Recrie o banco local só até a última migração do Bloco 1. Remova temporariamente da pasta copiada pelo `reset.sh` as migrações do bloco 2, sem apagá-las do repositório. Sem as funções `bloco2_migrar_*`, o `reset.sh` não aplica o `seed-bloco2.sql`, e o seed base roda sem erro.
  - Rode `docs/superpowers/runbooks/bloco1-exportar-estado.sql` (genérico; é reaproveitado sem mudança) e salve o resultado em `bloco2-estado-local-antes.csv`.
  - Recrie o banco completo e rode o export de novo, para a comparação do Step 3.
- [ ] **Step 2: Escrever `bloco2-conferir-dados.sql`**, só leitura, para o SQL editor do Lovable:
  - `select forma_pagamento, count(*) from vendas where status='finalizada' group by 1`. **Pare** se aparecer valor fora de dinheiro, pix, débito, crédito e fiado.
  - `select deposito_id, count(*) from caixa_sessoes where status='aberta' group by 1 having count(*) > 1`. **Pare** se vier alguma linha.
  - Contagem de vendas com `taxa_servico > 0`, de créditos de fiado sem forma e de caixas fechados (o que o backfill vai mexer).
  - Vendas `aberta` com item, para fechar ou cancelar antes da janela.
- [ ] **Step 3: Escrever `bloco2-voltar.sql`**, gerado pela diferença entre os dois exports, como o `bloco1-voltar.sql`, e mais:
  - devolve os números de `_bloco2_antes` (`vendas.total`, `caixa_sessoes.valor_esperado`);
  - recria `finalizar_venda(uuid,text,numeric,numeric)`, `fechar_caixa(uuid,numeric,text)`, `cancelar_venda(uuid)` e `registrar_pagamento_fiado(uuid,numeric,text,text)` com a definição de antes, e os grants;
  - apaga as funções (inclusive `bloco2_migrar_*`), gatilhos, colunas, índices e as tabelas `venda_pagamentos` e `_bloco2_antes` do bloco, e tira do histórico do drizzle as linhas da `0057` a `0064`.
  - Vendas pagas em partes depois do bloco ficam com `forma_pagamento='misto'`. O cabeçalho do script diz isso.
  - Teste o script no banco local completo: rode-o, depois rode de novo o export e compare com `bloco2-estado-local-antes.csv`. Esperado: sem diferença fora as linhas de dados.
- [ ] **Step 4: Escrever o runbook**, no formato do `2026-12-14-bloco1-aplicar-lovable.md`:
  - **0:** conferir se a `main` mudou e se o Bloco 1 está aplicado e juntado (senão, **pare**); renumerar se preciso; ficar no branch.
  - **A:** `bloco2-conferir-dados.sql`; export e comparação com o local.
  - **B:** combinar a janela; fechar os caixas abertos; aplicar `0057`…`0064` numa transação pelo SQL editor, com as travas de "ainda não aplicado" e o registro no histórico do drizzle; conferir.
  - **C:** juntar na `main`.
  - **D:** repetir o roteiro da Task 12 em entregasrj.lovable.app.
  - **Se der problema:** reverter o merge e rodar `bloco2-voltar.sql`.
- [ ] **Step 5: Acrescentar ao `AGENTS.md`** uma decisão, em inglês como as outras: dinheiro e estoque (`vendas`, `venda_itens`, `venda_pagamentos`, `caixa_*`, `cliente_lancamentos`, `estoque_movimentos`, `cortesias`, `cortesia_itens` e `produtos.estoque_atual`) são gravados só por funções do banco que conferem as regras numa transação; a equipe só lê essas tabelas; correção é um lançamento novo que compensa o anterior, nunca update ou delete; tela nenhuma grava direto nelas.
- [ ] **Step 6: Commit.** Mensagem: `Bloco 2: runbook do Lovable, conferência de dados, script de volta e regra no AGENTS.md`.
- [ ] **Step 7: Parar e pedir ao Ryan o OK** para aplicar no banco do Lovable e juntar na `main`. Isso muda o banco compartilhado com o pai dele.
