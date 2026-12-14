# Bloco 3: estrutura do pedido (plano de execução)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ter um motor único de grupos de opções por loja (Monte sua massa, pizza meio a meio, combos), observação por item, caixa/engradado e comanda da cozinha. O preço e as regras são decididos só no banco, e as escolhas ficam num retrato no item da venda, que sobrevive ao ciclo do Bloco 2.

**Architecture:**
- Cinco tabelas novas por loja: `opcao_grupos`, `opcoes`, `opcao_precos`, `produto_opcao_grupos` e `produto_embalagens`. O gerente edita direto, pela RLS; a equipe só lê.
- Uma função SQL só, `item_preco_calcular`, confere as escolhas e devolve o preço unitário (base + acréscimos, regra de sabores da loja), o retrato `jsonb` e as unidades de estoque. Quem a chama: `venda_item_adicionar` (Bloco 2, recriada), o servidor no pedido do app (`supabaseAdmin`) e a correção autorizada.
- O retrato fica em `venda_itens.escolhas` e em `pedidos_app.itens`, e o acréscimo fica dentro do `preco_unitario`. A baixa e a devolução de estoque saem do retrato, por `venda_baixas_estoque`, que `venda_lancar` e `venda_estornar` (Bloco 2) passam a usar.
- No TypeScript, `opcoes.shared.ts` faz só a prévia e o texto das escolhas. Uma folha de escolhas compartilhada serve ao cliente e à equipe, e a comanda da cozinha usa os estilos térmicos de sempre.

**Tech Stack:**
- Postgres/Supabase (RLS, funções, `jsonb`) no banco local em Docker (`scripts/db-local/`).
- TanStack Start (server functions com `requireSupabaseAuth` e `supabaseAdmin`), React 19, React Query, zod, `bun test`.

**Spec:** `docs/superpowers/specs/2026-12-14-bloco3-pedido-design.md`. Vale junto com o plano do Bloco 2 (`docs/superpowers/plans/2026-12-14-caixa-fiado-estoque.md`), cujas funções este plano consome.

## Global Constraints

- **Ponto de partida:** o branch nasce do resultado do Bloco 2 já juntado na `main`. Antes disso, nada deste plano é executado. Os números de linha são de 14/12/2026; confira pelo trecho.
- **Migrações:**
  - Em `drizzle/migrations/NNNN_<nome>.sql`, com entrada em `drizzle/migrations/meta/_journal.json`. Os `when` começam acima do maior que já está no journal e sobem de `100000` em `100000`.
  - Os números vão de `0066` a `0071`. O Bloco 2 vai até a `0064` e o Bloco 4 reservou a `0065`. **Renumere no começo se algum desses números já existir.**
  - `scripts/db-local/supabase/migrations/` é gerada pelo `reset.sh`; não se edita à mão.
  - Toda migração é idempotente (`CREATE OR REPLACE`, `IF NOT EXISTS`, `DROP ... IF EXISTS`). Nunca editar migração antiga. Nunca rodar `drizzle-kit push` nem `generate`.
  - Quando uma função muda de assinatura: `DROP FUNCTION IF EXISTS <assinatura antiga>` antes do `CREATE`.
- **Funções:**
  - As chamadas pela tela são `SECURITY DEFINER` com `SET search_path = public` e conferem `sou_equipe()` e `exigir_deposito_ativo(<loja da linha>)`.
  - As internas (`item_preco_calcular`, `catalogo_opcoes`, `venda_baixas_estoque`) são `SECURITY INVOKER`, sem grant extra (o `service_role` já executa, pela 0056).
  - Toda função nova ou recriada: `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated;` e depois `GRANT EXECUTE` só para quem chama. As chamadas pela tela entram em `_auth_ok` de `tests/acessos.sql` na mesma task; nenhuma entra em `_anon_ok`, porque `cardapio_publico` já está lá. Nunca rodar de novo o laço de revoke da 0052.
- **Tabelas novas:**
  - `ENABLE ROW LEVEL SECURITY`;
  - `"Equipe lê a loja ativa"` FOR SELECT e `"Gerente edita a loja ativa"` FOR INSERT/UPDATE/DELETE (`sou_gerente()` + `deposito_ativo`), no padrão da 0051;
  - gatilhos `tg_auditoria`, `tg_mesmo_deposito` e `tg_catalogo_aviso`;
  - publicação `supabase_realtime`, com entrada em `REALTIME_TABLES`;
  - `REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated; GRANT ALL ... TO service_role`.
- **Dinheiro:** centavos com arredondamento meio-para-cima. No SQL, `numeric(12,2)` e `round(x, 2)`; no TS, inteiros em centavos com `Math.round`. O acréscimo entra no `preco_unitario`; o `subtotal` gerado de `venda_itens` não muda.
- **Preço:** o navegador nunca decide preço. O que a tela mostra é prévia (`previaPreco`), e o que vale é o que o banco devolve.
- **Mensagens:** em português, exatamente como estão no spec, seção 2: `<Grupo>: escolha 1.`, `<Grupo>: escolha pelo menos N.`, `<Grupo>: escolha até N.`, `<Grupo>: não pode repetir <Opção>.`, `<Opção> não está disponível.`, `<Grupo> não vale para esta escolha.`, `Embalagem não encontrada para este produto.`, `Observação muito longa (máximo 140 letras).`, `Preço do item inválido.`, `Escolha as opções de <Produto>.`, `Avise a cozinha`, `Enviar para a cozinha`, `Reimprimir comanda`. Permissão negada: `Você não tem permissão para isso.`
- **Tipos do Supabase:** `src/integrations/supabase/types.ts` é do Lovable e não é editado. RPC e tabela nova têm wrapper tipado, no padrão de `src/lib/venda-rpc.ts` (Bloco 2).
- **Impressão:** comanda e cupom pelo iframe oculto na mesma aba, depois que a tela pintou. Usam os estilos térmicos compartilhados (`thermalPrint.ts`, `ThermalIdentity.tsx`).
- **Pacotes:** nenhuma dependência nova. Antes de qualquer `bun`: `export PATH="$HOME/.bun/bin:$PATH"`. Depois de `bun run build`, rode `git checkout -- src/routeTree.gen.ts`.
- **Banco local:** `bash scripts/db-local/reset.sh` recria tudo; `bash scripts/db-local/test.sh tests/<arquivo>.sql` roda um arquivo; `bash scripts/db-local/concorrencia.sh [caso…]` roda os casos de concorrência (Bloco 2). Não editar `supabase/config.toml`.
- **Commits:** em português, por caminho (`git add -- <caminhos>`, nunca `git add -A`), terminando com a linha `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Preço forjado:** um pedido do app com preço, acréscimo ou escolha forjados é recusado ou recalculado; nunca é gravado com o preço do navegador. Teste `app: preço forjado`, Task 6.
2. **Ciclo do Bloco 2:** massa + pizza + engradado passam por finalizar, Voltar, finalizar, correção e cancelamento. O retrato fica igual e o estoque volta ao inicial. Teste `ciclo: retrato e estoque`, Task 4.
3. **Juntar linhas:** a mesma escolha junta; uma escolha ou observação diferente separa; uma linha já enviada à cozinha não junta. Testes `linhas: juntar e separar` (Task 4) e `cozinha: só o que falta` (Task 9).
4. **Regras de borda:** um grupo condicional desligado não cobra o mínimo; o arredondamento da média de sabores (37,425 → 37,43); o máximo conta as quantidades. Seção "preço" e `tests/opcoes.test.ts`, Task 3.
5. **Compatibilidade:** o carrinho antigo no `localStorage`, o pedido antigo sem `escolhas` e o "(sem gelo)" continuam funcionando. Testes `carrinho: formato antigo` (Task 7) e `app: pedido antigo` (Task 6).

---

### Task 1: Inventário, conferência do Bloco 2 e base de testes

**Files:**
- Create: `tests/pedido-opcoes.sql`
- Modify: nenhum código

**Interfaces:**
- Consumes (Bloco 2; a conferência abaixo para a execução se algum faltar): `venda_criar`, `venda_item_adicionar(uuid, uuid, text, numeric)`, `venda_item_quantidade`, `venda_item_remover`, `finalizar_venda(uuid, jsonb, numeric, numeric, boolean, text)`, `venda_lancar`, `venda_estornar`, `estoque_mover`, `venda_calcular`, `venda_reabrir_direto`, `cancelar_venda(uuid, text, text)`, `caixa_corrigir_autorizado`, `vincular_pedido_app` (`SECURITY DEFINER`), `venda_gravar_taxa_calculada`; os helpers de teste `pg_temp.como`, `pg_temp.erro`, `pg_temp.conta`, `pg_temp.afeta`, `pg_temp.autorizar` de `tests/caixa-fiado-estoque.sql`.
- Produces: `tests/pedido-opcoes.sql`, com:
  - os helpers copiados do topo de `tests/caixa-fiado-estoque.sql`, a tabela `_falhas` e o bloco FIM;
  - uma sessão de caixa aberta na L1, criada no arquivo;
  - a seção `-- ===== SEÇÃO: bloco 2 presente =====`. Para cada função acima, `to_regprocedure('<assinatura>') IS NOT NULL`, e `prosecdef` verdadeiro em `vincular_pedido_app`.

- [ ] **Step 1: Conferir o inventário contra o código.** Rode:
  - `grep -rnE "venda_itens|pedidos_app|itens:venda_itens|\.itens\b" src --include=*.ts --include=*.tsx -l | sort`
  - `grep -lnE "venda_itens|pedidos_app" drizzle/migrations/006*.sql drizzle/migrations/005*.sql`

  Esperado: cada arquivo aparece numa linha da tabela abaixo. Um leitor novo entra na tabela e na task dona, antes de seguir.

  | Quem lê ou grava itens | Arquivo | Task |
  |---|---|---|
  | Carrinho do cliente | `carrinho-pedido.ts`, `cardapio.ts`, `$slug.tsx`, `portal.pedido.tsx`, `pedidos.$slug.tsx` | 8 |
  | Catálogo do cliente | `portal-publico.functions.ts`, `cardapio.functions.ts`, `pedido-convidado.functions.ts`/`.server.ts`, `cardapio_publico` | 7 |
  | Conferência e gravação do pedido | `pedido.shared.ts`, `pedido.server.ts` (`conferirItensPedido`, `gravarPedidoValidado`), `pedido.functions.ts` | 7 |
  | Pedido vira venda | `vincular_pedido_app`, `entregas.tsx` | 7 |
  | Tela da venda | `VendaEditor.tsx`, `venda-rpc.ts`, `venda-otimista.ts`, `pdv.tsx`, `comandas.tsx` | 8 |
  | Somas (só conferir que não mudam) | `venda-totais.shared.ts`, `caixa.tsx`, `ComandasPendentesDialog.tsx`, `TotalizacaoVendasDialog.tsx`, `caixa_resumo` | 5 (só teste) |
  | Mostrar itens | `ReciboDialog.tsx`, `thermalPrint.ts`, `receiptPdf.ts`, `receipt-whatsapp.shared.ts`, `PedidosAppPendentes.tsx`, `pedidos-app-pendentes.ts`, `NovoPedidoAppNotifier.tsx`, `EntregadorNotifier.tsx`, `portal.entregas.tsx`, `portal.pedidos.tsx`, `meus-pedidos.ts`, `cliente_historico`, `tracking.functions.ts`, `nfce.functions.ts` | 9 |
  | Correção autorizada | `cash-correction-rules.ts`, `CashCorrectionDialog.tsx`, `caixa_corrigir_autorizado` | 5 |
- [ ] **Step 2: Medir o cardápio público.** No banco local, `select length(cardapio_publico('<slug do seed>')::text)`. Anote o número no commit, para comparar na Task 6.
- [ ] **Step 3: Escrever `tests/pedido-opcoes.sql`** com os helpers, o caixa aberto e a seção "bloco 2 presente".
- [ ] **Step 4: Rodar `bash scripts/db-local/reset.sh` e `bash scripts/db-local/test.sh tests/pedido-opcoes.sql`.** Esperado: PASS. Se falhar, o Bloco 2 não está completo no branch: **pare e avise**.
- [ ] **Step 5: Commit.** Mensagem: `Bloco 3: inventário dos leitores de itens e base de testes`.

### Task 2: Tabelas de opções e embalagens, colunas novas e dados de teste

**Files:**
- Create: `drizzle/migrations/0066_opcoes_estrutura.sql`, `scripts/db-local/seed-bloco3.sql`
- Modify: `drizzle/migrations/meta/_journal.json`, `scripts/db-local/reset.sh` (aplica o `seed-bloco3.sql` depois do `seed-bloco2.sql`, só se `to_regclass('public.opcao_grupos')` existe), `src/lib/realtime-sync.ts` (`REALTIME_TABLES`), `tests/realtime-sync.test.ts` (se fixa a lista), `tests/acessos.sql`
- Test: `tests/pedido-opcoes.sql` (seção "estrutura"), `tests/acessos.sql`

**Interfaces:**
- Produces (SQL): as tabelas e colunas da seção 1 do spec, com estes nomes e regras:
  - `opcao_grupos`:
    - `id`, `deposito_id`, `nome`, `instrucao`, `tipo` (`comum`/`sabores`), `minimo`, `maximo`, `permite_repetir`, `ativo`, `created_at`, `updated_at`;
    - `CHECK (maximo >= 1 AND maximo >= minimo)` e `CHECK (tipo <> 'sabores' OR NOT permite_repetir)`.
  - `opcoes`: `id`, `deposito_id`, `grupo_id`, `nome`, `ordem`, `ativo`, `acrescimo`, `produto_id`.
  - `opcao_precos(opcao_id, quando_opcao_id, acrescimo, deposito_id)`:
    - gatilho `tg_opcao_precos_conferir`. As `quando_opcao_id` de uma opção são de um grupo só, e não do grupo da própria opção; senão `O preço só pode depender de um grupo, diferente do da opção.`
  - `produto_opcao_grupos(produto_id, grupo_id, ordem, depende_opcao_id, deposito_id)`, com o gatilho `tg_produto_opcao_grupos_conferir`:
    - `depende_opcao_id` precisa ser de outro grupo ligado ao mesmo produto, senão `A condição precisa ser uma opção de outro grupo deste produto.`;
    - no máximo um grupo `sabores` por produto, senão `O produto já tem um grupo de sabores.`
  - `produto_embalagens`: `id`, `deposito_id`, `produto_id`, `nome`, `unidades` (≥ 2), `preco` (> 0), `preco_loja`, `ativo`, `ordem`.
  - `venda_itens`: `escolhas jsonb`, `embalagem_id`, `unidades_estoque numeric(12,3) NOT NULL DEFAULT 1`, `cozinha_qtd numeric NOT NULL DEFAULT 0`.
  - `empresa_config`: `regra_sabores` (padrão `maior`) e `comanda_cozinha` (padrão `false`).
  - `categorias.imprime_cozinha` (padrão `false`).
  - RLS, gatilhos, grants e realtime como em Global Constraints.
- Produces (dados): `scripts/db-local/seed-bloco3.sql`. Os mesmos dados também ficam no `tests/pedido-opcoes.sql`, criados como `postgres` e desfeitos no ROLLBACK, todos na L1, com UUIDs fixos de prefixo `…b3`:
  - **Monte sua massa** (`…b30000000001`, `preco_venda` 29,90, categoria Massas com `imprime_cozinha`):
    - Massa: mínimo 1, máximo 1. Espaguete, Fetuccine, Nhoque, Fusilli, Penne.
    - Acompanhamentos: mínimo 0, máximo 6, sem repetir. Os 14 sem acréscimo e mais Camarão 7,00, Tiras de carne 7,00 e Frango desfiado 3,00.
    - Molho: mínimo 1, máximo 1. Branco, Bolonhesa, Quatro queijos, Sugo.
    - Parmesão: mínimo 1, máximo 1. Sim, Não.
  - **Pizza** (`…b30000000002`, `preco_venda` 0; categoria Pizzas com `imprime_cozinha`):
    - Tamanho: Pequena, Média, Grande.
    - Sabores (`sabores`, máximo 2), com `opcao_precos` por tamanho:
      - Camarão com catupiry: 48,90 / 54,90 / 62,90;
      - Presunto: 34,90 / 40,90 / 46,90;
      - Teste A: 40,95 na Grande;
      - Teste B: 33,90 na Grande.
    - Borda (máximo 1): Catupiry, a 8,90 / 11,90 / 14,90.
  - **Hambúrguer** (`…b30000000003`, 27,90):
    - "Transformar em trio?": máximo 1, Sim +13,00.
    - "Sabor do refri": mínimo 1, máximo 1, `depende_opcao_id` = Sim do trio. Coca-Cola lata, ligada ao produto Coca lata (`…b30000000004`, 6,00, estoque 20).
  - **Brahma 600 ml** (`…b30000000005`, 7,99, estoque 48), com a embalagem "Engradado 24" (`…b30000000006`, 24 unidades, 179,90).
  - `empresa_config.comanda_cozinha = true` na L1.

- [ ] **Step 1: Escrever os testes.**
  - Seção "estrutura":
    - `insert` de `opcao_grupos` com `minimo 3, maximo 2` → erro de CHECK;
    - um segundo grupo `sabores` na Pizza → `O produto já tem um grupo de sabores.`;
    - `depende_opcao_id` com uma opção de grupo não ligado → a mensagem de condição;
    - `opcao_precos` da Borda dependendo de opções de dois grupos → a mensagem de preço;
    - uma opção da L1 ligada a um grupo da L2 → recusada por `tg_mesmo_deposito`.
  - Em `tests/acessos.sql`:
    - `como('caixa1','L1')`: `conta('opcao_grupos') > 0`, e `afeta(insert em opcao_grupos) = -1`;
    - `como('gerente1','L1')`: o insert passa;
    - `como('caixa2','L2')`: `conta` dos grupos da L1 = 0;
    - `como('clienteA')` e `como('anon')`: `conta` = 0 nas cinco tabelas.
- [ ] **Step 2: Rodar `test.sh tests/pedido-opcoes.sql tests/acessos.sql`.** Esperado: FALHA (tabelas não existem).
- [ ] **Step 3: Implementar a `0066`, o `seed-bloco3.sql` e o passo do `reset.sh`.**
- [ ] **Step 4: Rodar `reset.sh`, `test.sh tests/pedido-opcoes.sql tests/acessos.sql tests/caixa-fiado-estoque.sql`, `bun test tests/realtime-sync.test.ts` e `bunx tsc --noEmit`.** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Opções do cardápio e embalagens: tabelas por loja, RLS de gerente e dados de teste da Mazoli`.

### Task 3: Preço e regras no banco (`item_preco_calcular`) e a mesma conta na prévia em TS

**Files:**
- Create: `drizzle/migrations/0067_opcoes_preco.sql`, `src/lib/opcoes.shared.ts`
- Modify: `drizzle/migrations/meta/_journal.json`
- Test: `tests/pedido-opcoes.sql` (seção "preço"), `tests/opcoes.test.ts`

**Interfaces:**
- Produces (SQL, internas, `SECURITY INVOKER`, `STABLE`):
  - `item_preco_calcular(_deposito uuid, _produto uuid, _modo_preco text, _escolhas jsonb DEFAULT NULL, _embalagem uuid DEFAULT NULL) RETURNS jsonb`. Devolve `{ "preco_unitario": numeric, "unidades_estoque": numeric, "escolhas": <retrato ou null> }`.
    - **Entrada `_escolhas`:** `[{ "opcao_id": uuid, "quantidade": int ≥ 1 (padrão 1) }]`. Outra forma → `Escolhas inválidas.`
    - **Produto** de outra loja ou inativo → `Produto não encontrado neste estabelecimento.` (a mesma mensagem do Bloco 2).
    - **Conta e conferências:** exatamente as da seção 2 do spec, na ordem: opções válidas, grupos condicionais, repetição, máximo, mínimo, embalagem e preço > 0.
    - **Retrato:** o formato `v: 1` do spec, com grupos em `produto_opcao_grupos.ordem` e opções em `opcoes.ordem, nome`. `regra_sabores` só aparece quando há grupo `sabores`. Sem grupo e sem embalagem → `escolhas = null`.
    - **`unidades_estoque`:** as unidades da embalagem, ou 1.
  - `catalogo_opcoes(_deposito uuid) RETURNS jsonb`. Devolve:
    - `{ "regra_sabores", "grupos": [{id, nome, instrucao, tipo, minimo, maximo, permite_repetir, opcoes: [{id, nome, acrescimo, ordem, precos: [{quando_opcao_id, acrescimo}]}]}], "vinculos": [{produto_id, grupo_id, ordem, depende_opcao_id}], "embalagens": [{id, produto_id, nome, unidades, preco, preco_loja}] }`;
    - só grupos, opções e embalagens ativos.
  - Sem grant para `authenticated` nem `anon`. Ficam fora de `_auth_ok`.
- Produces (TS), em `opcoes.shared.ts`:
  - **Tipos:** `CatalogoOpcoes` (o formato de `catalogo_opcoes`), `GrupoOpcoes`, `Opcao`, `VinculoGrupo`, `Embalagem`, `EscolhaEnviada = { opcao_id: string; quantidade: number }`, `RetratoEscolhas` (o formato `v: 1`) e `RegraSabores = "maior" | "media"`.
  - `gruposDoProduto(catalogo: CatalogoOpcoes, produtoId: string, escolhas: EscolhaEnviada[]): GrupoOpcoes[]`: só os grupos ligados e ativos pela condição, na ordem.
  - `conferirEscolhas(catalogo, produtoId, escolhas): string | null`: a primeira mensagem de recusa, com os mesmos textos do SQL, ou `null`.
  - `previaPreco(p: { precoBase: number; catalogo: CatalogoOpcoes; produtoId: string; escolhas: EscolhaEnviada[] }): number`: a mesma conta da seção 2, em centavos.
  - `precoBase(produto: { preco_venda: number; preco_loja: number | null }, modo: "deposito" | "loja", embalagem?: Embalagem | null): number`.
  - `precoAPartirDe(catalogo, produto): number`: o menor preço possível; serve para o "a partir de" da pizza.
  - `chaveEscolhas(escolhas: EscolhaEnviada[]): string`: ids ordenados com a quantidade (`"id1x1|id2x1"`), ou `""`.
  - `chaveLinha(p: { produtoId: string; modo: string; embalagemId?: string | null; escolhas?: EscolhaEnviada[]; observacao?: string | null }): string`.
  - `linhasDasEscolhas(retrato: RetratoEscolhas | null, observacao?: string | null): string[]`:
    - grupo comum: `"<Grupo>: <Opção>"`, e `"+ <Opção>"` quando há acréscimo;
    - sabores: `"1/2 A / 1/2 B"` (`"1/3"` com 3);
    - embalagem: `"<nome> (<unidades> un)"`;
    - observação: `"OBS: <texto>"`.
    - Sem nenhum valor em reais.
  - `descricaoFiscal(descricao: string, retrato: RetratoEscolhas | null, max = 120): string`: a descrição, a embalagem e as escolhas separadas por `, `, cortadas em `max` com `…`.

- [ ] **Step 1: Escrever os testes da seção "preço"** (como postgres, chamando `item_preco_calcular('…a1', …)`):
  - **Massa (exemplo 1):** Penne + Alho, Bacon, Milho, Tomate, Camarão, Frango desfiado + Sugo + Sim → `preco_unitario = 39.90`, e o retrato com o grupo Acompanhamentos `valor = 10.00` e `acrescimo = 10.00`.
  - 7 acompanhamentos → `Acompanhamentos: escolha até 6.`
  - Camarão com `quantidade 2` → `Acompanhamentos: não pode repetir Camarão.`; Camarão duas vezes na lista → a mesma mensagem.
  - Sem massa → `Massa: escolha 1.`
  - `_escolhas` nulo num produto com grupo obrigatório → `Massa: escolha 1.`
  - **Pizza (exemplo 2):**
    - Grande + Camarão + Presunto + Catupiry → `77.80`;
    - com `update empresa_config set regra_sabores='media'` → `69.80`;
    - Média + Presunto, sem borda → `40.90` nas duas regras;
    - Grande + Teste A + Teste B em `media` → `37.43`;
    - Presunto duas vezes → `Sabores: não pode repetir Presunto.`
  - **Combo (exemplo 3):**
    - Sim + Coca → `40.90`, e a opção Coca no retrato tem `produto_id` = Coca lata;
    - sem trio → `27.90`;
    - Coca sem o trio → `Sabor do refri não vale para esta escolha.`;
    - Sim sem Coca → `Sabor do refri: escolha 1.`
  - **Engradado (exemplo 4):** `_embalagem` = Engradado 24 → `preco_unitario = 179.90` e `unidades_estoque = 24`. Uma embalagem de outro produto → `Embalagem não encontrada para este produto.`
  - **Isolamento:** uma opção pausada (`ativo=false`) → `Camarão não está disponível.`; uma opção da L2 → `<nome> não está disponível.`
  - Pizza sem nenhuma escolha (preço 0) → `Tamanho: escolha 1.`; com grupos opcionais e acréscimo 0 → `Preço do item inválido.`
  - **Sem opções:** produto comum → `escolhas` nulo e `preco_unitario` = `preco_venda`; em `loja` com `preco_loja > 0` → `preco_loja`.
  - **Catálogo:** `catalogo_opcoes('…a1')` tem 4 grupos ligados à Massa e não lista a opção pausada.
  - **Grants:** `has_function_privilege('authenticated', 'item_preco_calcular(uuid,uuid,text,jsonb,uuid)', 'EXECUTE')` falso, e o mesmo para `anon`.
- [ ] **Step 2: Escrever `tests/opcoes.test.ts`**, com um `CatalogoOpcoes` fixo igual aos dados da Task 2 (os mesmos casos do Step 1, para a prévia não divergir do banco):
  - `previaPreco` da massa do exemplo 1 → `39.9`; pizza `maior` → `77.8`; `media` → `69.8`; Teste A + Teste B em `media` → `37.43`; combo → `40.9`;
  - `conferirEscolhas` com 7 acompanhamentos → `"Acompanhamentos: escolha até 6."`; Coca sem trio → `"Sabor do refri não vale para esta escolha."`; tudo certo → `null`;
  - `gruposDoProduto` do hambúrguer sem trio não inclui "Sabor do refri";
  - `chaveEscolhas` independe da ordem; `chaveLinha` muda com a observação;
  - `linhasDasEscolhas` da pizza contém `"1/2 Camarão com catupiry / 1/2 Presunto"`, e nenhuma linha contém `"R$"`;
  - `descricaoFiscal` de uma descrição de 200 letras tem 120 e termina em `…`.
- [ ] **Step 3: Rodar `test.sh tests/pedido-opcoes.sql` e `bun test tests/opcoes.test.ts`.** Esperado: FALHA (função e módulo não existem).
- [ ] **Step 4: Implementar a `0067` e `opcoes.shared.ts`.**
- [ ] **Step 5: Rodar `reset.sh`, `test.sh tests/pedido-opcoes.sql tests/acessos.sql`, `bun test` e `bunx tsc --noEmit`.** Esperado: PASS.
- [ ] **Step 6: Commit.** Mensagem: `Preço do item com opções decidido no banco, e a prévia em TS com os mesmos exemplos`.


### Task 4: Venda com escolhas, estoque pelo retrato e ciclo do Bloco 2

**Files:**
- Create: `drizzle/migrations/0068_venda_escolhas.sql`
- Modify: `drizzle/migrations/meta/_journal.json`, `tests/acessos.sql` (`_auth_ok`: `venda_item_observacao`), `src/lib/venda-rpc.ts` (`adicionarItem`, `mudarObservacao`), `src/lib/cash-correction-rules.ts` (item com `item_id`, `escolhas`, `embalagem_id`, `observacao`), `src/components/CashCorrectionDialog.tsx` (mostra as escolhas e mantém o `item_id`)
- Test: `tests/pedido-opcoes.sql` (seções "venda", "estoque" e "ciclo"), `tests/cash-correction-rules.test.ts`

**Interfaces:**
- Consumes (Bloco 2): `venda_criar`, `venda_item_quantidade`, `venda_item_remover`, `venda_calcular` (`avisos_estoque`), `finalizar_venda`, `venda_lancar`, `venda_estornar`, `estoque_mover`, `venda_reabrir_direto`, `cancelar_venda`, `caixa_corrigir_autorizado`, `autorizacao_consumir`, e os helpers `pg_temp.autorizar` e `pg_temp.erro`.
- Produces (SQL):
  - `venda_item_adicionar(_venda uuid, _produto uuid, _modo_preco text DEFAULT 'deposito', _quantidade numeric DEFAULT 1, _escolhas jsonb DEFAULT NULL, _embalagem uuid DEFAULT NULL, _observacao text DEFAULT NULL) RETURNS uuid`.
    - Antes: `DROP FUNCTION IF EXISTS public.venda_item_adicionar(uuid, uuid, text, numeric)`.
    - O mesmo corpo do Bloco 2 (equipe, loja ativa, trava da venda `aberta`), mais:
      - chama `item_preco_calcular`;
      - observação com espaços nas pontas tirados e vazia → `NULL`; mais de 140 → a mensagem do spec;
      - junta na linha com o mesmo `produto_id`, `preco_unitario`, `embalagem_id`, `escolhas` e `observacoes` (`IS NOT DISTINCT FROM`) e `cozinha_qtd = 0`; senão, insere com `escolhas` e `unidades_estoque`.
  - `venda_item_observacao(_item uuid, _observacao text) RETURNS void`. Equipe, loja ativa, venda `aberta`, as mesmas regras do texto. `GRANT EXECUTE` para `authenticated`.
  - `venda_baixas_estoque(_venda uuid) RETURNS TABLE (produto_id uuid, quantidade numeric)`. Interna. Soma `quantidade × unidades_estoque` do produto do item e, para cada opção do retrato com `produto_id`, `quantidade do item × quantidade da opção`. Agrupa e ordena por `produto_id`.
  - `venda_lancar` e `venda_estornar`: mesmas assinaturas. O laço de estoque passa a percorrer `venda_baixas_estoque(_venda)`.
  - `venda_calcular`: mesma assinatura. `avisos_estoque` passa a usar `venda_baixas_estoque`.
  - `caixa_corrigir_autorizado`: mesma assinatura. Na ação `editar` de venda, cada item de `_dados.itens` é `{ item_id?, produto_id, quantidade, preco_unitario, modo_preco?, escolhas?, embalagem_id?, observacao? }`:
    - com `item_id` da mesma venda: copia `escolhas`, `embalagem_id` e `unidades_estoque` dessa linha, e ignora o que veio;
    - sem `item_id`: chama `item_preco_calcular` para o retrato e as unidades;
    - o `preco_unitario` mandado pelo gerente vale nos dois casos (regra do Bloco 2).
- Produces (TS):
  - `venda-rpc.ts`: `adicionarItem(vendaId: string, produtoId: string, modo: "deposito" | "loja", extra?: { escolhas?: EscolhaEnviada[]; embalagemId?: string | null; observacao?: string | null; quantidade?: number }): Promise<string>` e `mudarObservacao(itemId: string, observacao: string | null): Promise<void>`.
  - `cash-correction-rules.ts`: `saleCorrectionSchema.itens[]` ganha `item_id` (uuid opcional), `escolhas` (array de `{opcao_id, quantidade}`, opcional), `embalagem_id` e `observacao` (máximo 140).

- [ ] **Step 1: Escrever os testes.**
  - **`linhas: juntar e separar`** (seção "venda", como caixa1 na L1):
    - a massa do exemplo 1 duas vezes → 1 linha, `quantidade 2`, `preco_unitario 39.90`, `subtotal 79.80`;
    - a mesma massa com Fusilli → outra linha;
    - com observação "sem cebola" → outra linha;
    - a Massa sem escolhas → `Massa: escolha 1.`;
    - observação de 141 letras → a mensagem;
    - `venda_item_observacao` numa venda finalizada → `A venda já foi finalizada ou cancelada.`;
    - com `cozinha_qtd` gravado na linha (como postgres), adicionar a mesma massa → linha nova.
  - **Seção "estoque":**
    - 2 Engradado 24 + 3 Brahma soltas, finalizar → Brahma de 48 para −3 (permitido), com os movimentos `motivo='venda'` 48 e 3;
    - hambúrguer com trio e Coca → Coca lata −1;
    - `venda_conferir_finalizacao` avisa a Brahma com `pedido = 51`;
    - depois de finalizar, `update produto_embalagens set unidades = 12` e cancelar como gerente1 → a Brahma volta para 48, porque a baixa sai do retrato.
  - **`ciclo: retrato e estoque`** (seção "ciclo"):
    1. venda com massa (exemplo 1), pizza (exemplo 2, `maior`) e 1 Engradado 24; guarde `escolhas` e o estoque;
    2. finalizar em pix;
    3. `venda_reabrir_direto`, finalizar de novo;
    4. correção `editar` com `pg_temp.autorizar`, mudando a quantidade da massa para 2 pelo `item_id` e mandando `escolhas` falsas para ela;
    5. cancelar como gerente1.

    Esperado:
    - em todo passo, o `escolhas` de cada linha é igual ao guardado;
    - o estoque final é igual ao inicial;
    - `caixa_resumo` mostra o pix igual à soma de `subtotal`.
  - **Correção com item novo:** um item sem `item_id` com Coca sem trio → `Sabor do refri não vale para esta escolha.`
  - **`tests/cash-correction-rules.test.ts`:** o schema aceita um item com `item_id` e recusa observação de 141 letras.
- [ ] **Step 2: Rodar `test.sh tests/pedido-opcoes.sql` e `bun test tests/cash-correction-rules.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar a `0068` e os módulos TS.** Recrie `venda_lancar`, `venda_estornar`, `venda_calcular` e `caixa_corrigir_autorizado` a partir da definição do Bloco 2 que está no banco (`pg_get_functiondef`), mudando só o que está acima.
- [ ] **Step 4: Rodar `reset.sh`, `test.sh` (todos os `tests/*.sql`), `bash scripts/db-local/concorrencia.sh`, `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS, com `tests/caixa-fiado-estoque.sql` sem mudança.
- [ ] **Step 5: Commit.** Mensagem: `Venda com escolhas: linhas separadas por escolha, estoque pelo retrato e correção que preserva o retrato`.

### Task 5: Folha de escolhas compartilhada e balcão/comanda

**Files:**
- Create: `src/components/EscolhasSheet.tsx`, `src/lib/opcoes-catalogo.ts`
- Modify: `src/components/VendaEditor.tsx` (clique no produto, lista de itens, observação), `src/lib/venda-otimista.ts`, `src/routes/_authenticated/comandas.tsx` (só a lista de itens, se ela desenha sem `VendaEditor`)
- Test: `tests/venda-otimista.test.ts`, `tests/escolhas-sheet.test.ts`

**Interfaces:**
- Consumes: `opcoes.shared.ts` (Task 3), `adicionarItem` e `mudarObservacao` (Task 4), `adicionarItemOtimista` e `ItemVenda` (Bloco 2).
- Produces (TS):
  - `opcoes-catalogo.ts`: `useCatalogoOpcoesEquipe(depositoId: string | undefined)`. React Query (`["catalogo-opcoes", depositoId]`) lendo as cinco tabelas e `empresa_config.regra_sabores` pela RLS da equipe e montando um `CatalogoOpcoes`. Invalida pelo tempo real (`REALTIME_TABLES`).
  - `EscolhasSheet` recebe estas props:

    ```ts
    {
      produto: { id: string; descricao: string; preco_venda: number; preco_loja: number | null };
      catalogo: CatalogoOpcoes;
      modo: "deposito" | "loja";
      inicial?: { escolhas: EscolhaEnviada[]; embalagemId: string | null; observacao: string | null; quantidade: number };
      onConfirmar: (r: { escolhas: EscolhaEnviada[]; embalagemId: string | null; observacao: string | null; quantidade: number; previa: number }) => void;
      onClose: () => void;
    }
    ```

    O que ela mostra:
    - grupos de `gruposDoProduto` com selo "Obrigatório"/"Opcional" e "Escolha até N";
    - rádio quando o máximo é 1, caixa de marcar quando é maior, e contador quando o grupo permite repetir;
    - as opções desligadas quando o grupo está cheio;
    - embalagens como "Unidade / <nome>" quando existem;
    - campo "Observação" com 140 letras;
    - quantidade e o botão "Adicionar · R$ <previa>", desligado enquanto `conferirEscolhas` devolve mensagem (a mensagem aparece em cima do botão).
  - `venda-otimista.ts`: `adicionarItemOtimista(itens, produto, modo, extra?: { escolhas?; embalagemId?; observacao?; previa?; retrato? })`. Junta só pela `chaveLinha`, e `ItemVenda` ganha `escolhas`, `embalagem_id` e `observacoes`.
  - **`VendaEditor`:**
    - produto sem grupo ligado e sem embalagem: um clique, como no Bloco 2;
    - com grupo ou embalagem: abre a `EscolhasSheet`;
    - cada item mostra `linhasDasEscolhas` e um botão de observação (`mudarObservacao`);
    - o preço exibido depois da resposta é o do banco.

- [ ] **Step 1: Escrever os testes.**
  - `tests/venda-otimista.test.ts`:
    - a mesma massa duas vezes → 1 linha com `quantidade 2`;
    - com escolhas diferentes → 2 linhas;
    - produto sem escolhas → o comportamento do Bloco 2 (os testes antigos continuam).
  - `tests/escolhas-sheet.test.ts`: testa a função pura `estadoDaFolha(catalogo, produtoId, escolhas)`, exportada de `EscolhasSheet.tsx`, que devolve `{ grupos, cheios: string[], mensagem: string | null, previa: number }`:
    - na massa com 6 acompanhamentos, `cheios` contém o id de Acompanhamentos;
    - no hambúrguer, marcar o trio faz aparecer "Sabor do refri", e a `mensagem` é `"Sabor do refri: escolha 1."`.
- [ ] **Step 2: Rodar `bun test tests/venda-otimista.test.ts tests/escolhas-sheet.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Folha de escolhas compartilhada; balcão e comanda lançam itens com opções e observação`.

### Task 6: Pedido do app e link com escolhas, preço do servidor e `vincular_pedido_app`

**Files:**
- Create: `drizzle/migrations/0069_pedido_app_escolhas.sql`
- Modify: `drizzle/migrations/meta/_journal.json`, `src/lib/pedido.shared.ts` (schema do item), `src/lib/pedido.server.ts` (`conferirItensPedido` → `precificarItensPedido`, `gravarPedidoValidado`), `src/lib/pedido-convidado.server.ts`, `src/lib/portal-publico.functions.ts` (`listarPortalPedidoDados` devolve `opcoes: CatalogoOpcoes`), `src/lib/cardapio.functions.ts` (tipo do retorno)
- Test: `tests/pedido-servidor.test.ts`, `tests/pedido-convidado.test.ts`, `tests/pedido-app-conversao.test.ts`, `tests/pedido-opcoes.sql` (seção "app")

**Interfaces:**
- Consumes: `item_preco_calcular` e `catalogo_opcoes` (Task 3); `vincular_pedido_app` (Bloco 2, `SECURITY DEFINER`).
- Produces (SQL):
  - `vincular_pedido_app(_pedido, _venda, _endereco)`: mesma assinatura e retorno, recriada a partir do corpo do Bloco 2.
    - O `INSERT INTO venda_itens` leva `escolhas = item->'escolhas'` (nulo se ausente), `embalagem_id`, `unidades_estoque = coalesce((item->>'unidades_estoque')::numeric, 1)` e `observacoes`. A observação é `item->>'observacao'`; sem ela, o "(sem gelo)" de hoje.
    - O preço é o do pedido.
  - `cardapio_publico(_slug)`: mesma assinatura. O JSON ganha a chave `opcoes` = `catalogo_opcoes(<loja>)`. Continua em `_anon_ok`.
- Produces (TS):
  - `pedido.shared.ts`: o item do pedido ganha `modo_preco?: "deposito" | "loja"`, `embalagem_id?: string | null`, `escolhas?: { opcao_id: string; quantidade: number }[]` (máximo 30) e `observacao?: string` (máximo 140).
  - `pedido.server.ts`: `precificarItensPedido(admin, depositoId: string, itens: ItemPedido[], produtos: ProdutoDoPedido[]): Promise<ItemGravado[]>`.
    - Mantém as conferências puras de hoje (produto disponível, adicional da mesma categoria).
    - Para cada item, chama `admin.rpc("item_preco_calcular", ...)` com o `modo_preco`. Sem `modo_preco` (carrinho antigo, sem escolhas e sem embalagem): tenta `deposito` e depois `loja`, e aceita o que bater com o preço que o cliente viu.
    - Preço diferente do mostrado (> 0,005) → `<descrição>: o preço mudou, revise o carrinho.`; erro de regra → a mensagem do banco.
    - O item gravado é `{ produto_id, descricao, unidade, quantidade, preco: <do banco>, modo_preco, embalagem_id, unidades_estoque, escolhas: <retrato>, observacao, sem_gelo?, produto_principal_* }`.
  - `gravarPedidoValidado` usa `precificarItensPedido`; o subtotal sai dos preços do banco.
  - `listarPortalPedidoDados` e as funções do link devolvem `opcoes` lido por `supabaseAdmin.rpc("catalogo_opcoes")`.

- [ ] **Step 1: Escrever os testes.**
  - **`app: preço forjado`** (`tests/pedido-servidor.test.ts`, com um `admin` falso cujo `rpc` devolve o resultado do banco):
    - massa mandada a 29,90 com Camarão → recusa `Monte sua massa: o preço mudou, revise o carrinho.`;
    - a mesma a 39,90 → o item gravado tem `preco 39.9` e o `escolhas` do banco, não o do navegador;
    - `escolhas` com 7 acompanhamentos → a mensagem do banco.
  - **`app: pedido antigo`:** um item sem `modo_preco` a `preco_loja` → aceito, como hoje; com `sem_gelo` → continua `sem_gelo: true`.
  - **`tests/pedido-convidado.test.ts`:** o link aceita escolhas e passa pelo mesmo `precificarItensPedido`.
  - **Seção "app" (SQL):**
    - grave, como postgres, um `pedidos_app` com um item com retrato (massa), um com embalagem e um antigo com `sem_gelo`;
    - `vincular_pedido_app` como caixa1 → 3 `venda_itens`: o 1º com `escolhas` igual ao do pedido, o 2º com `unidades_estoque 24`, o 3º com `observacoes = '(sem gelo)'`;
    - `cardapio_publico(<slug L1>)->'opcoes'->'grupos'` não está vazio.
  - **`tests/pedido-app-conversao.test.ts`:** ajuste para o item com `escolhas`, se ele fixa o formato.
- [ ] **Step 2: Rodar `bun test tests/pedido-servidor.test.ts tests/pedido-convidado.test.ts tests/pedido-app-conversao.test.ts` e `test.sh tests/pedido-opcoes.sql`.** Esperado: FALHA.
- [ ] **Step 3: Implementar a `0069` e o servidor.** Meça de novo `length(cardapio_publico(...)::text)` com os dados de teste e anote no commit ao lado do número da Task 1.
- [ ] **Step 4: Rodar `reset.sh`, `test.sh` (todos), `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Pedido do app com escolhas: preço do servidor, retrato no pedido e na venda`.

### Task 7: Carrinho do cliente com linhas por escolha

**Files:**
- Modify: `src/lib/carrinho-pedido.ts`, `src/lib/cardapio.ts`, `src/routes/portal.pedido.tsx`, `src/routes/$slug.tsx`, `src/routes/pedidos.$slug.tsx` (se monta o carrinho próprio)
- Test: `tests/carrinho-cardapio.test.ts`, `tests/carrinho-pedido.test.ts` (criar se não existir)

**Interfaces:**
- Consumes: `EscolhasSheet` (Task 5), `opcoes.shared.ts` (Task 3), `opcoes` de `listarPortalPedidoDados`/`cardapio_publico` (Task 6).
- Produces (TS), em `carrinho-pedido.ts`:
  - `ItemCarrinhoPedido` ganha `produto_id: string`, `modo_preco: "deposito" | "loja"`, `embalagem_id?: string | null`, `escolhas?: EscolhaEnviada[]`, `observacao?: string | null` e `linhas?: string[]` (o texto mostrado). O `id` passa a ser a `chaveLinha`.
  - `incluirItemCarrinho(carrinho, item)`: junta pela `chaveLinha`. Os adicionais por subcategoria continuam como hoje dentro da linha.
  - `itensParaPedido` manda `produto_id`, `modo_preco`, `embalagem_id`, `escolhas` e `observacao`.
  - `lerCarrinhoPedido`: um carrinho antigo (chave = id do produto, sem `produto_id`) vira `produto_id = id`, `id = chaveLinha({ produtoId: id, modo: <loja se preco = preco_loja, senão deposito> })` quando o produto é conhecido, ou `modo` ausente. Nada se perde.
  - **Telas:**
    - produto com grupo ou embalagem abre a `EscolhasSheet`;
    - o cartão mostra "a partir de R$ X" (`precoAPartirDe`) quando há sabores ou opções com preço;
    - a linha do carrinho mostra as `linhas` e o preço da prévia;
    - na recusa `o preço mudou`, a tela mostra o preço do servidor (como o R27 da taxa).

- [ ] **Step 1: Escrever os testes.**
  - `tests/carrinho-pedido.test.ts`:
    - a mesma massa duas vezes → 1 linha com `qtd 2`; com outra escolha → 2 linhas;
    - `valorItemCarrinho` usa a prévia;
    - **`carrinho: formato antigo`:** `lerCarrinhoPedido('{"<produto>":{"id":"<produto>","descricao":"Cerveja","unidade":"UN","preco":8,"qtd":2}}')` → 1 linha com `produto_id = <produto>` e `qtd 2`;
    - `itensParaPedido` leva `escolhas` e `observacao`, e os adicionais com `produto_principal_id`, como hoje.
  - `tests/carrinho-cardapio.test.ts`: os testes de hoje continuam passando.
- [ ] **Step 2: Rodar `bun test tests/carrinho-pedido.test.ts tests/carrinho-cardapio.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Carrinho do cliente: mesmo produto com escolhas diferentes em linhas separadas`.

### Task 8: As escolhas em cupom, pedidos pendentes, entregador, meus pedidos e NFC-e

**Files:**
- Create: `drizzle/migrations/0070_escolhas_leitura.sql`
- Modify: `drizzle/migrations/meta/_journal.json`, `src/components/ReciboDialog.tsx`, `src/lib/thermalPrint.ts` (só se o cupom é montado lá), `src/lib/receiptPdf.ts`, `src/lib/receipt-whatsapp.shared.ts`, `src/components/PedidosAppPendentes.tsx`, `src/lib/pedidos-app-pendentes.ts`, `src/components/NovoPedidoAppNotifier.tsx`, `src/components/EntregadorNotifier.tsx`, `src/routes/_authenticated/portal.entregas.tsx`, `src/routes/_authenticated/portal.pedidos.tsx`, `src/lib/meus-pedidos.ts`, `src/lib/tracking.functions.ts` (só se mostra itens), `src/lib/nfce.functions.ts`
- Test: `tests/thermal-print.test.ts`, `tests/receipt-whatsapp.test.ts`, `tests/pedidos-app-pendentes.test.ts`, `tests/meus-pedidos.test.ts`, `tests/nfce-itens.test.ts` (novo), `tests/pedido-opcoes.sql` (seção "leitura")

**Interfaces:**
- Consumes: `linhasDasEscolhas` e `descricaoFiscal` (Task 3).
- Produces (SQL):
  - `cliente_historico()`: mesma assinatura. Cada item ganha `escolhas`.
  - `entregador_minhas_entregas(_historico)`: mesma assinatura. Se ela devolve itens, cada item ganha `escolhas` e `observacoes`; se não devolve, não muda (anote no commit).
- Produces (TS):
  - Toda tela da lista acima desenha, abaixo do item, `linhasDasEscolhas(item.escolhas, item.observacoes ?? item.observacao)`, recuado e em texto menor. O preço mostrado continua `preco_unitario` × quantidade.
  - No cupom térmico, as linhas recuadas usam a mesma largura (`COLS`) e o mesmo estilo; o PDF e o WhatsApp saem do mesmo markup congelado.
  - `nfce.functions.ts`: uma função pura exportada, `itemFiscal(item: { descricao: string; unidade: string; quantidade: number; preco_unitario: number; escolhas: RetratoEscolhas | null }): { xProd: string; uCom: string; qCom: number; vUnCom: number }`.
    - `xProd = descricaoFiscal(...)`;
    - com embalagem, `uCom = "CX"` (pergunta aberta 3 do spec; mude só aqui se o contador pedir outra coisa);
    - `vUnCom = preco_unitario`.

- [ ] **Step 1: Escrever os testes.**
  - `tests/thermal-print.test.ts`: o cupom de uma venda com a massa do exemplo 1 contém `Massa: Penne`, `+ Camarão` e `OBS: sem cebola`, e o total 39,90.
  - `tests/receipt-whatsapp.test.ts`: o texto leva as escolhas.
  - `tests/pedidos-app-pendentes.test.ts`: um pedido com `escolhas` mostra as linhas.
  - `tests/meus-pedidos.test.ts`: um item com `escolhas` mostra as linhas, e o total não muda.
  - `tests/nfce-itens.test.ts`:
    - a massa → `xProd` começa com `Monte sua massa, Massa: Penne` e tem no máximo 120 caracteres, e `vUnCom 39.9`;
    - o engradado → `uCom "CX"` e `xProd` com `Engradado 24`.
  - Seção "leitura" (SQL): `como('clienteA','L1')`, depois de uma venda dela com a massa, `cliente_historico()` tem o item com `escolhas` não nulo.
- [ ] **Step 2: Rodar os testes.** Esperado: FALHA.
- [ ] **Step 3: Implementar a `0070` e as telas.**
- [ ] **Step 4: Rodar `reset.sh`, `test.sh` (todos), `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Escolhas no cupom, pedidos pendentes, entregador, meus pedidos e NFC-e`.

### Task 9: Comanda da cozinha

**Files:**
- Create: `drizzle/migrations/0071_comanda_cozinha.sql`, `src/lib/comanda-cozinha.ts`
- Modify: `drizzle/migrations/meta/_journal.json`, `tests/acessos.sql` (`_auth_ok`: `venda_itens_cozinha_marcar`), `src/lib/venda-rpc.ts` (`marcarCozinha`), `src/components/VendaEditor.tsx` (botões e impressão automática ao finalizar), `src/routes/_authenticated/entregas.tsx` ou `src/components/PedidosAppPendentes.tsx` (impressão ao aceitar pedido do app, onde a venda é criada)
- Test: `tests/comanda-cozinha.test.ts`, `tests/pedido-opcoes.sql` (seção "cozinha")

**Interfaces:**
- Consumes: `linhasDasEscolhas` (Task 3); `thermalDocumentHtml`, `printThermalHtml` e `ThermalEmpresa` (`thermalPrint.ts`).
- Produces (SQL):
  - `venda_itens_cozinha_marcar(_venda uuid, _itens uuid[]) RETURNS void`. Equipe, loja ativa, e venda `aberta` ou `finalizada`. Grava `cozinha_qtd = quantidade` nas linhas pedidas da venda; uma linha de outra venda é ignorada. Fica em `_auth_ok`.
  - Um gatilho em `venda_itens` não é necessário: a regra "não junta em linha enviada" já está na Task 4.
- Produces (TS), em `comanda-cozinha.ts`:
  - `itensParaCozinha(itens: { id: string; quantidade: number; cozinha_qtd: number; categoria_imprime_cozinha: boolean; descricao: string; escolhas: RetratoEscolhas | null; observacoes: string | null }[], todos = false): { id: string; quantidade: number; descricao: string; linhas: string[] }[]`. Pega `quantidade − cozinha_qtd > 0`, ou tudo com `todos`, e só as categorias que vão para a cozinha.
  - `comandaCozinhaHtml(dados: { origem: string; hora: string; atendente: string | null; itens: ReturnType<typeof itensParaCozinha> }, empresa?: ThermalEmpresa | null): string`: "COZINHA", origem, hora, `Nx descrição`, linhas recuadas e `OBS:` em negrito, **sem valor em reais**.
  - `imprimirComandaCozinha(vendaId: string, p: { todos?: boolean }): Promise<boolean>`:
    1. lê a venda e os itens (com a categoria);
    2. se não há nada, devolve `false`;
    3. imprime pelo iframe depois do próximo quadro pintado;
    4. chama `marcarCozinha` logo depois de começar a impressão, exceto com `todos`.
  - **Telas** (só se `empresa_config.comanda_cozinha`):
    - na tela da venda, "Enviar para a cozinha" (ligado quando há item pendente) e "Reimprimir comanda";
    - impressão automática ao finalizar balcão ou entrega com item pendente, e ao aceitar pedido do app depois que a venda aparece;
    - diminuir ou remover um item com `cozinha_qtd > 0` mostra o toast `Avise a cozinha`.

- [ ] **Step 1: Escrever os testes.**
  - **`cozinha: só o que falta`** (`tests/comanda-cozinha.test.ts`):
    - massa `quantidade 3, cozinha_qtd 1` → 1 item de quantidade 2;
    - cerveja de categoria sem cozinha → fora;
    - `todos` → quantidade 3;
    - `comandaCozinhaHtml` contém `2x Monte sua massa`, `+ Camarão` e `OBS: sem cebola`, e não contém `R$` nem `39,90`.
  - Seção "cozinha" (SQL):
    - `venda_itens_cozinha_marcar(v, array[item])` como caixa1 → `cozinha_qtd = quantidade`;
    - um item de outra venda na lista → sem mudança nele;
    - `como('clienteA')` → `Você não tem permissão para isso.`
- [ ] **Step 2: Rodar `bun test tests/comanda-cozinha.test.ts` e `test.sh tests/pedido-opcoes.sql`.** Esperado: FALHA.
- [ ] **Step 3: Implementar a `0071`, o módulo e as telas.**
- [ ] **Step 4: Rodar `reset.sh`, `test.sh` (todos), `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Comanda da cozinha sem preço, só com o que falta enviar`.

### Task 10: Tela do dono: grupos, opções, embalagens e configurações

**Files:**
- Create: `src/routes/_authenticated/opcoes.tsx`, `src/lib/opcoes-admin.ts`, `src/components/ProdutoOpcoesSection.tsx`, `src/components/ProdutoEmbalagensSection.tsx`
- Modify: `src/routes/_authenticated/produtos.tsx` (as duas seções no formulário), `src/routes/_authenticated/configuracoes.tsx` ("Pizza meio a meio cobra" e "Imprimir comanda da cozinha"), `src/routes/_authenticated/categorias.tsx` ("Vai para a cozinha"), o menu da equipe (o mesmo arquivo que lista `produtos`; link visível só para gerente)
- Test: `tests/opcoes-admin.test.ts`

**Interfaces:**
- Consumes: as tabelas da Task 2 (gravação direta pela RLS de gerente) e `useCatalogoOpcoesEquipe` (Task 5).
- Produces (TS):
  - `opcoes-admin.ts`, com funções puras validadas por zod antes de gravar:
    - `grupoSchema` (nome obrigatório; `maximo ≥ 1`, `maximo ≥ minimo`; `sabores` sem repetir);
    - `opcaoSchema` (acréscimo ≥ 0);
    - `embalagemSchema` (unidades ≥ 2, preço > 0);
    - `precosPorOpcao(grade: Record<opcaoId, Record<quandoOpcaoId, number | "">>): { opcao_id; quando_opcao_id; acrescimo }[]` (célula vazia não grava).
  - Wrappers `salvarGrupo`, `salvarOpcao`, `salvarPrecos`, `ligarGrupo`, `desligarGrupo`, `salvarEmbalagem`. Lançam `Error(error.message)`; um erro de RLS vira `Você não tem permissão para isso.`
  - `/opcoes`:
    - a lista de grupos, com "Novo grupo";
    - o editor do grupo, com as opções (nome, acréscimo, ordem, pausar, ligar a produto) e a grade "Preço muda conforme…".
    - Funcional, sem polimento (Bloco 4). A rota usa `exigirNivel` no `beforeLoad`, como as outras telas de gerente.
  - `ProdutoOpcoesSection`: ligar, ordenar, desligar e "só aparece se…", que lista as opções dos outros grupos do produto.
  - `ProdutoEmbalagensSection`: nome, unidades, preço, preço da loja e ativo, com "cada unidade sai R$ X".

- [ ] **Step 1: Escrever `tests/opcoes-admin.test.ts`:**
  - `grupoSchema` recusa `minimo 3, maximo 2` e `tipo sabores` com repetir;
  - `embalagemSchema` recusa `unidades 1`;
  - `precosPorOpcao` ignora células vazias e converte "14,90" em `14.9`.
- [ ] **Step 2: Rodar `bun test tests/opcoes-admin.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar a rota, as seções e as configurações.**
- [ ] **Step 4: Rodar `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS.
- [ ] **Step 5: Commit.** Mensagem: `Tela do dono para montar grupos, opções, preços por tamanho e embalagens`.

### Task 11: Teste de uso real no banco local

**Files:**
- Create: `docs/superpowers/runbooks/2026-12-14-bloco3-teste-de-uso.md`
- Modify: `.env.local` (ignorado pelo git; o mesmo dos blocos anteriores)

**Interfaces:**
- Consumes: `scripts/db-local/seed-bloco3.sql` (Task 2) e o roteiro do Bloco 2 como modelo (`2026-12-14-bloco2-teste-de-uso.md`).

- [ ] **Step 1: Subir o app no banco local.** `bash scripts/db-local/reset.sh` e `bun run dev` com o `.env.local`, aberto no Browser pane.
- [ ] **Step 2: Percorrer o roteiro e anotar ok ou falha em cada item do runbook de uso:**
  1. **Dono:** gerente1 abre `/opcoes`, cria o grupo "Teste" com 2 opções, liga a um produto e desliga. caixa1 não vê o link e, pela URL, recebe `Você não tem permissão para isso.`
  2. **Cliente no app** (Mazoli, L1):
     - monta a massa do exemplo 1 (39,90) com "sem cebola";
     - uma segunda massa com Fusilli;
     - pizza Grande meio a meio com borda (77,80);
     - hambúrguer em trio com Coca (40,90).

     O carrinho tem 4 linhas e o total bate. Envia.
  3. **Equipe:** o aviso e os pedidos pendentes mostram as escolhas. Aceitar imprime a comanda da cozinha, sem preço, sem o refri (categoria fora da cozinha) e com `OBS: sem cebola`.
  4. **Regra média:** mude "Pizza meio a meio cobra" para a média. Uma pizza nova no balcão sai a 69,80; a do passo 2 continua 77,80.
  5. **Balcão do depósito:** 2 Engradado 24 + 3 Brahma soltas. O estoque da Brahma cai 51 ao finalizar. "Voltar" e finalizar de novo; o estoque não muda de novo. Cancelar com gerente1; o estoque volta.
  6. **Mesa 5:** 1 massa, "Enviar para a cozinha", mais 1 da mesma massa. A segunda comanda sai só com `1x`. Diminuir a primeira mostra `Avise a cozinha`.
  7. **Correção autorizada** da venda do passo 2: mudar a quantidade da pizza. As escolhas continuam no cupom.
  8. **Cliente:** "meus pedidos" mostra as escolhas. O entregador vê as escolhas na entrega.
  9. **Fechar o caixa:** os totais batem com a soma dos `preco_unitario` (o mesmo número na tela, no impresso e em Relatórios).
- [ ] **Step 3: Corrigir cada falha com teste antes**, no commit da área. Repetir até tudo dar ok.
- [ ] **Step 4: Rodar `test.sh` (todos), `concorrencia.sh`, `bun test`, `bunx tsc --noEmit` e `bun run build` (depois `git checkout -- src/routeTree.gen.ts`).** Esperado: PASS.
- [ ] **Step 5: Commit do runbook preenchido.** Mensagem: `Roteiro de uso real do bloco 3 no banco local`.

### Task 12: Preparar a aplicação no Lovable (executar só com OK do Ryan)

**Files:**
- Create: `docs/superpowers/runbooks/2026-12-14-bloco3-aplicar-lovable.md`, `docs/superpowers/runbooks/bloco3-estado-local-antes.csv`, `docs/superpowers/runbooks/bloco3-voltar.sql`, `docs/superpowers/runbooks/bloco3-conferir-dados.sql`
- Modify: `AGENTS.md`

**Interfaces:**
- Consumes: o runbook do Bloco 2 como modelo (`2026-12-14-bloco2-aplicar-lovable.md`) e `bloco1-exportar-estado.sql` (genérico, sem mudança).

- [ ] **Step 1: Exportar o "antes" e escrever o script de volta**, como na Task 13 do Bloco 2:
  - recrie o banco local só até a última migração antes da `0066`, rode `bloco1-exportar-estado.sql` e salve em `bloco3-estado-local-antes.csv`;
  - `bloco3-voltar.sql`:
    - recria `venda_item_adicionar(uuid,uuid,text,numeric)`, `venda_lancar`, `venda_estornar`, `venda_calcular`, `caixa_corrigir_autorizado`, `vincular_pedido_app`, `cardapio_publico`, `cliente_historico` e, se mudou, `entregador_minhas_entregas`, com a definição de antes e os grants;
    - apaga `item_preco_calcular`, `catalogo_opcoes`, `venda_baixas_estoque`, `venda_item_observacao`, `venda_itens_cozinha_marcar`, as cinco tabelas, os gatilhos e as colunas novas;
    - tira do histórico do drizzle as linhas da `0066` à `0071`.

    O cabeçalho avisa: as vendas feitas com escolhas perdem o retrato, mas o preço já está no `preco_unitario`.
  - Teste o script no banco local completo e compare com o export (sem diferença fora as linhas de dados).
- [ ] **Step 2: Escrever `bloco3-conferir-dados.sql`** (só leitura, para o SQL editor do Lovable):
  - a contagem de `venda_itens` e de `pedidos_app` com `itens` não vazios;
  - pedidos `pendente`, que devem ser aceitos ou recusados antes da janela, porque o carrinho muda de formato;
  - vendas `aberta` com item.
- [ ] **Step 3: Escrever o runbook do Lovable**, no formato do runbook do Bloco 2:
  - **0:** confira que o Bloco 2 está aplicado e juntado na `main` (senão, **pare**) e que a `0065` do Bloco 4 está ou não aplicada (a ordem não depende dela); renumere se preciso.
  - **A:** `bloco3-conferir-dados.sql`, o export e a comparação.
  - **B:** combinar a janela; aplicar `0066`…`0071` numa transação pelo SQL editor, com as travas de "ainda não aplicado" e o registro no histórico do drizzle; conferir.
  - **C:** juntar na `main`.
  - **D:** a Mazoli monta o Monte sua massa pela tela `/opcoes`, e repete os passos 2, 3 e 5 do roteiro em entregasrj.lovable.app.
  - **Se der problema:** reverter o merge e rodar `bloco3-voltar.sql`.
- [ ] **Step 4: Acrescentar ao `AGENTS.md`** uma decisão, em inglês como as outras: item choices come from per-depot option groups (`opcao_grupos`, `opcoes`, `opcao_precos`, `produto_opcao_grupos`) and packagings (`produto_embalagens`), priced only by `item_preco_calcular`. The browser sends option ids, never prices. The sale line stores a frozen `escolhas` snapshot with the surcharge folded into `preco_unitario`, and stock moves from the snapshot via `venda_baixas_estoque`. Kitchen tickets print without prices and only the unsent quantity (`cozinha_qtd`).
- [ ] **Step 5: Commit.** Mensagem: `Bloco 3: runbook do Lovable, conferência de dados, script de volta e regra no AGENTS.md`.
- [ ] **Step 6: Parar e pedir ao Ryan o OK** para aplicar no banco do Lovable e juntar na `main`. Isso muda o banco compartilhado com o pai dele.
