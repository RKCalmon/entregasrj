# Bloco 4, fase 1 — Visual novo do cliente: plano de execução

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Levar o visual aprovado dos protótipos para o cardápio público e para a tela de pedido, com tema claro só do cliente e cor por loja, sem mudar nenhuma regra de pedido.

**Architecture:**
- Um invólucro `<div class="loja" data-estilo="cardapio|deposito">` e um CSS próprio (`src/styles-loja.css`) trocam os tokens do shadcn só dentro desse escopo e em `html:has(.loja)` (para os diálogos em portal). As fontes, o CSS, o `theme-color` e o `viewport-fit=cover` entram pelo `head` das três rotas do cliente.
- A cor da loja é `empresa_config.cor_destaque` (migração 0065). Ela chega pelo `cardapio_publico` e pelo `listarPortalPedidoDados`, é validada de novo em TypeScript e vira três variáveis CSS num `<style>` escrito por `CorDaLoja`.
- O visual fica em componentes de apresentação novos (`src/components/loja/*`) e em regras puras testadas (`src/lib/cor-loja.ts`, `src/lib/loja-visual.ts`). As rotas só ligam esses componentes aos estados e funções que já existem.

**Tech Stack:** TanStack Start + Router, React 19, Tailwind 4, shadcn (Radix), React Query, Supabase/Postgres (RLS), `bun test`, banco local em Docker (`scripts/db-local/`).

**Spec:** `docs/superpowers/specs/2026-12-14-bloco4-visual-cliente-design.md` (tokens com os valores exatos, riscos e decisões).

## Global Constraints

- **Branch e worktree:**
  - Crie o branch `bloco4-visual-cliente` a partir da `main` (6ad4836), num worktree separado: `git worktree add "../entregas-bloco4" -b bloco4-visual-cliente main`. A pasta `entregas` está em uso por outro agente, no branch `caixa-fiado-estoque`. Não mude de branch nela.
  - No worktree novo, rode `bun install --frozen-lockfile`.
  - Copie para lá os dois documentos (este plano e o spec, que estão sem commit na pasta `entregas`) e faça o commit deles junto com a Task 1.
- **Arquivos proibidos:**
  - Não editar `src/styles.css`, `src/routes/__root.tsx`, `src/components/ui/*`, `src/routeTree.gen.ts`, `src/integrations/supabase/types.ts`, `public/manifest.webmanifest` nem migrações antigas.
  - Nenhuma dependência nova.
- **Fluxo do pedido intocado:** em `src/routes/portal.pedido.tsx` só muda JSX de apresentação e o `head`. Não mudam:
  - `enviarMut`, `onClickFazerPedido`, `taxaAtual`, `textoTaxa`, `cartState`, `view`, `tagAtual`, `abrirCarrinho`, `add`, `dec`, `setQtd` e `removeItem`;
  - o fluxo de identificação (`identOpen`, `identStep`...) e o de endereço (`addrOpen`...);
  - os diálogos.
  
  A única extração permitida é o `onClick` inline do bloco de categoria. Ele vira a função local `abrirCategoria(id)`, com o mesmo corpo.
- **URLs estáveis:** `/pedidos/$slug`, `?carrinho=true`, `/portal/pedido?d=` e o `Link` "Finalizar pedido" do cardápio continuam iguais.
- **Migração:**
  - O número é `0065`. A `main` termina na `0056` e o Bloco 2 reservou da `0057` à `0064` no branch `caixa-fiado-estoque`.
  - Ela entra no `drizzle/migrations/meta/_journal.json` com `"idx": 65`, `"when": 1797192500000` e `"tag": "0065_cor_da_loja"`, depois da entrada 56. O conflito com as entradas do Bloco 2 nesse arquivo é esperado e se resolve deixando todas em ordem de `idx`.
  - A migração é idempotente.
  - Toda função recriada leva `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated;` e depois `GRANT EXECUTE` só para quem chama.
  - Nenhuma função nova, então `_anon_ok` e `_auth_ok` em `tests/acessos.sql` não mudam.
  - Nunca rodar `drizzle-kit push` nem `generate`.
- **Código antes da migração:** o Lovable publica a `main` antes de a 0065 ser aplicada. Por isso toda leitura de `cor_destaque` é tolerante a erro (vira `null`), e a gravação só acontece quando a cor mudou.
- **Banco local:**
  - Há um só na máquina (`supabase_db_entregas-local`), e o agente do Bloco 2 também o usa.
  - Antes de `bash scripts/db-local/reset.sh`, confirme com o Ryan que o Bloco 2 não está no meio de um teste.
  - O reset só recria as migrações do worktree em que roda.
- **Comandos:**
  - Antes de qualquer `bun`, rode `export PATH="$HOME/.bun/bin:$PATH"`.
  - Testes: `bun test` (todos) ou `bun test tests/<arquivo>.test.ts`.
  - Tipos: `bunx tsc --noEmit`.
  - Build: `bun run build`, e logo depois `git checkout -- src/routeTree.gen.ts`.
  - SQL: `bash scripts/db-local/test.sh tests/<arquivo>.sql`.
- **Estilo de teste:** `import { describe, expect, test } from 'bun:test'`, nomes em português, como em `tests/cardapio.test.ts`. Teste de código-fonte com `readFileSync(new URL('../<caminho>', import.meta.url), 'utf8')`, como em `tests/cliente-telefone-unico.test.ts`.
- **Texto:** toda a interface em pt-BR. Os identificadores ficam como no código.
- **Commits:**
  - Em português, por caminho (`git add -- <caminhos>`, nunca `git add -A`).
  - Terminam com a linha `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Não fazer push.

## Review Focus

1. **A equipe não muda:** nenhum arquivo proibido foi tocado, e todo seletor de `src/styles-loja.css` começa por `.loja` ou `html:has(.loja` (teste `estilos-loja`). Confira `/caixa` e `/pdv` ainda escuros.
2. **URLs estáveis:** `/pedidos/$slug?carrinho=true` abre o carrinho uma vez, e o "Finalizar pedido" do cardápio leva até lá (teste `rotas-cliente` e checagem visual).
3. **O fluxo de `portal.pedido.tsx` não mudou:** revise o diff trecho a trecho. Só pode haver troca de JSX, o `head`, o `CorDaLoja` e o `abrirCategoria`. Nada em envio, taxa, endereço ou identificação.
4. **A cor é segura:**
   - ela é hex validado no `CHECK` e em `normalizarCorLoja` antes de entrar no `<style>`;
   - o texto por cima é calculado por contraste;
   - publicar o código sem a 0065 não quebra a tela (leituras tolerantes).
5. **Celular:**
   - a barra some com campo em foco (teclado do iOS);
   - a safe-area entra no fundo da barra e da folha;
   - os alvos têm pelo menos 44px;
   - em 375px não há rolagem lateral.

---

### Task 1: Tema do cliente, cor da loja e head das rotas

**Files:**
- Create: `src/lib/cor-loja.ts`, `src/styles-loja.css`, `src/components/loja/TemaLoja.tsx`
- Test: `tests/cor-loja.test.ts`, `tests/estilos-loja.test.ts`

**Interfaces:**
- `src/lib/cor-loja.ts` (sem import de servidor nem de React):
  - `export type EstiloLoja = 'cardapio' | 'deposito'`.
  - `export const COR_LOJA_REGEX = /^#[0-9A-F]{6}$/`.
  - `export const TINTA: Record<EstiloLoja, string> = { cardapio: '#1C1814', deposito: '#111418' }`.
  - `export const COR_PADRAO: Record<EstiloLoja, string> = { cardapio: '#B8321F', deposito: '#FFD43B' }`.
  - `export const CORES_SUGERIDAS`: `[{cor:'#B8321F',nome:'Vermelho tomate'},{cor:'#2D6A3E',nome:'Verde manjericão'},{cor:'#1C1814',nome:'Preto'},{cor:'#C77700',nome:'Laranja'},{cor:'#1D6FB8',nome:'Azul'},{cor:'#FFD43B',nome:'Amarelo'}] as const`.
  - `normalizarCorLoja(valor: unknown): string | null`: tira espaços, passa para maiúsculas e devolve a cor só se casar com `COR_LOJA_REGEX`. Qualquer outra coisa vira `null`.
  - `contraste(a: string, b: string): number`: razão de contraste WCAG 2.x entre dois hex `#RRGGBB`.
  - `paletaDaLoja(cor: string | null, estilo: EstiloLoja): { cor: string; sobreCor: string; corTexto: string }`:
    - usa `normalizarCorLoja(cor) ?? COR_PADRAO[estilo]`;
    - `sobreCor` é `#FFFFFF` ou `TINTA[estilo]`, o de maior contraste com a cor (empate fica com o branco);
    - `corTexto` é a própria cor se `contraste(cor,'#FFFFFF') >= 4.5`; senão, `TINTA[estilo]`.
  - `cssCorDaLoja(cor: unknown, estilo: EstiloLoja): string`:
    - devolve `''` se `normalizarCorLoja(cor)` for `null`;
    - senão, exatamente `html{--loja-cor:<cor>;--loja-sobre-cor:<sobreCor>;--loja-cor-texto:<corTexto>}`.
- `src/styles-loja.css`: CSS puro, sem `@import`, `@theme`, `@apply` nem `:root`.
  - Escopo: `.loja, html:has(.loja)`. Por estilo: `.loja[data-estilo="cardapio"], html:has(.loja[data-estilo="cardapio"])` e o mesmo para `deposito`.
  - Variáveis de cada estilo, com os valores da tabela do spec: `--loja-papel`, `--loja-poco`, `--loja-tinta`, `--loja-apagado`, `--loja-linha`, `--loja-ok`, `--loja-placeholder`, `--loja-fundo-folha`, `--loja-sombra-barra` e, no depósito, `--loja-gelo` e `--loja-aviso`.
  - `--loja-destaque: var(--loja-cor, <COR_PADRAO>)`, `--loja-sobre-destaque: var(--loja-sobre-cor, <padrão>)` e `--loja-destaque-texto: var(--loja-cor-texto, <padrão>)`. Os padrões são `#B8321F`, `#FFFFFF` e `#B8321F` no cardápio, e `#FFD43B`, `#111418` e `#111418` no depósito.
  - Tokens do shadcn trocados no escopo:
    - `--background`, `--card` e `--popover` vão para o papel; `--foreground`, `--card-foreground` e `--popover-foreground` vão para a tinta;
    - `--muted` vai para o poço; `--muted-foreground` vai para o apagado;
    - `--border` e `--input` vão para a linha; `--ring` vai para `#2453D6`;
    - `--primary` vai para `var(--loja-destaque)` no cardápio e para a tinta no depósito; `--primary-foreground` acompanha;
    - `--secondary`/`--accent` vão para o poço e a tinta;
    - `--destructive` vai para `#B3261E`;
    - `--success` vai para `--loja-ok`;
    - `--radius: 0.75rem`;
    - `color-scheme: light`.
  - Fontes por variável: `--font-sans` e `--font-display`. No cardápio, as duas valem `"Archivo", system-ui, sans-serif`. No depósito, `"Barlow", system-ui, sans-serif` e `"Barlow Condensed", "Arial Narrow", sans-serif`. O `body`, o `h1`, o `h2` e o `h3` do `styles.css` já usam essas variáveis.
  - Regras de base no escopo:
    - `html:has(.loja)` com `background: var(--loja-papel)`;
    - `.loja` com `min-height: 100dvh`, fundo papel e cor tinta;
    - `.loja :focus-visible { outline: 2.5px solid #2453D6; outline-offset: 2px }`;
    - a classe `.loja .num` com `tabular-nums`;
    - `@media (prefers-reduced-motion: reduce)` zerando as transições dentro de `.loja`.
- `src/components/loja/TemaLoja.tsx`:
  - `TemaLoja({ estilo, children }: { estilo: EstiloLoja; children: ReactNode })` desenha `<div className="loja" data-estilo={estilo}>`.
  - `CorDaLoja({ cor, estilo }: { cor: unknown; estilo: EstiloLoja })` desenha `<style>{css}</style>` com `cssCorDaLoja`, ou `null` se o texto vier vazio.
  - `headLoja(estilo: EstiloLoja): { meta: Array<Record<string, string>>; links: Array<Record<string, string>> }`:
    - meta `{ name: 'theme-color', content: '#FFFFFF' }`;
    - meta `{ name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' }`;
    - links `preconnect` para `https://fonts.googleapis.com` e `https://fonts.gstatic.com` (`crossOrigin: 'anonymous'`);
    - a folha da fonte: no cardápio, `https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&display=swap`; no depósito, `https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Barlow:wght@400;500;600;700;800&display=swap`;
    - `{ rel: 'stylesheet', href: lojaCss }`, com `import lojaCss from '@/styles-loja.css?url'`.

- [ ] **Step 1: Escrever os testes.**
  - `tests/cor-loja.test.ts`:
    - `normalizarCorLoja(' #b8321f ')` → `'#B8321F'`;
    - `normalizarCorLoja('#abc')`, `('red')`, `('#B8321F;}body{')`, `(null)` e `(42)` → `null`;
    - `Math.round(contraste('#FFFFFF','#000000'))` → `21`;
    - `paletaDaLoja('#B8321F','cardapio')` → `{ cor:'#B8321F', sobreCor:'#FFFFFF', corTexto:'#B8321F' }`;
    - `paletaDaLoja('#FFD43B','deposito')` → `{ cor:'#FFD43B', sobreCor:'#111418', corTexto:'#111418' }`;
    - `paletaDaLoja('#C77700','cardapio').sobreCor` → `'#1C1814'`;
    - `paletaDaLoja(null,'cardapio').cor` → `'#B8321F'`;
    - `paletaDaLoja('lixo','deposito').cor` → `'#FFD43B'`;
    - `cssCorDaLoja(null,'cardapio')` → `''`;
    - `cssCorDaLoja('#B8321F;}x','cardapio')` → `''`;
    - `cssCorDaLoja('#2D6A3E','cardapio')` → `'html{--loja-cor:#2D6A3E;--loja-sobre-cor:#FFFFFF;--loja-cor-texto:#2D6A3E}'`.
  - `tests/estilos-loja.test.ts` lê `src/styles-loja.css` e tira os comentários. Para cada texto antes de `{` que não comece com `@` e não seja `from`, `to` nem `NN%`, separado por vírgula, confere que:
    - todo seletor começa com `.loja` ou `html:has(.loja`;
    - o arquivo não contém `:root`, `@import`, `@theme` nem `@apply`;
    - contém `prefers-reduced-motion`, `#2453D6`, `#B8321F`, `#FFD43B`, `#1C1814` e `#111418`.
- [ ] **Step 2: Rodar `bun test tests/cor-loja.test.ts tests/estilos-loja.test.ts`.** Esperado: FALHA (os arquivos não existem).
- [ ] **Step 3: Implementar `cor-loja.ts`, `styles-loja.css` e `TemaLoja.tsx`.**
- [ ] **Step 4: Rodar `bun test tests/cor-loja.test.ts tests/estilos-loja.test.ts` e `bunx tsc --noEmit`.** Esperado: tudo passa. Se o `tsc` reclamar de `?url`, confira se `src/vite-env.d.ts` ou o tipo do Vite já declara esse sufixo (o `__root.tsx` usa `../styles.css?url`).
- [ ] **Step 5: Commit** dos três arquivos, dos dois testes e dos dois documentos (`docs/superpowers/specs/2026-12-14-bloco4-visual-cliente-design.md` e `docs/superpowers/plans/2026-12-14-bloco4-visual-cliente.md`). Mensagem: `Bloco 4: tema claro do cliente num escopo próprio e cor da loja`.

### Task 2: Migração 0065 e leitura da cor

**Files:**
- Create: `drizzle/migrations/0065_cor_da_loja.sql`, `tests/cor-loja.sql`, `tests/cor-loja-migracao.test.ts`
- Modify: `drizzle/migrations/meta/_journal.json`, `src/lib/cor-loja.ts`, `src/lib/cardapio.ts`, `src/lib/cardapio.functions.ts`, `src/lib/portal-publico.functions.ts`
- Test: `tests/cor-loja.test.ts` (mais casos)

**Interfaces:**
- SQL (`0065_cor_da_loja.sql`):
  - `ALTER TABLE public.empresa_config ADD COLUMN IF NOT EXISTS cor_destaque text;`
  - Restrição `empresa_config_cor_destaque_hex`: `CHECK (cor_destaque IS NULL OR cor_destaque ~ '^#[0-9A-F]{6}$')`. Entra num bloco `DO` que só cria se ainda não existir em `pg_constraint`.
  - `GRANT SELECT (cor_destaque) ON public.empresa_config TO authenticated;`. Para o anon, não: ele lê pelo RPC.
  - `CREATE OR REPLACE FUNCTION public.cardapio_publico(_slug text)`: corpo idêntico ao da `0047_categoria_visibilidade.sql` (a versão mais nova), com uma chave a mais no objeto de fora, `'corDestaque', e.cor_destaque`, logo depois de `'precos'`.
  - Em seguida: `REVOKE ALL ON FUNCTION public.cardapio_publico(text) FROM PUBLIC, anon, authenticated;` e `GRANT EXECUTE ON FUNCTION public.cardapio_publico(text) TO anon, authenticated;`.
  - A gravação usa a política de gerente da 0051 (`sou_gerente()` e a loja ativa) e é auditada pelo `trg_auditoria_empresa_config`. Nada novo aqui.
- TS:
  - `src/lib/cardapio.ts`: `CardapioPublico` ganha `corDestaque?: string | null`.
  - `src/lib/cor-loja.ts` ganha (cliente sem tipo, no padrão de `src/lib/empresa-publica.ts`, porque `types.ts` não é editado):
    - `type ClienteSemTipo = { from: (tabela: string) => any }`;
    - `lerCoresDasLojas(cliente: ClienteSemTipo, ids: string[]): Promise<Record<string, string | null>>`: com `ids` vazio, devolve `{}` sem consultar. Senão, roda `from('empresa_config').select('deposito_id, cor_destaque').in('deposito_id', ids)`. Se vier erro, devolve `{}`. Se não, mapeia `deposito_id` para `normalizarCorLoja(cor_destaque)`. Nunca lança;
    - `salvarCorLoja(cliente: ClienteSemTipo, depositoId: string, cor: string | null): Promise<void>`: se `cor !== null` e `normalizarCorLoja(cor) !== cor`, lança `Cor inválida.`. Depois roda `from('empresa_config').update({ cor_destaque: cor }).eq('deposito_id', depositoId).select('deposito_id')`. Erro ou lista vazia: lança `Não foi possível salvar a cor da loja.` (o AGENTS pede linha devolvida antes do sucesso).
  - `listarPortalPedidoDados`: depois de montar `depositos`, chama `lerCoresDasLojas(supabaseAdmin, base.map(d => d.id))` e põe `cor_destaque: cores[d.id] ?? null` em cada objeto de loja. O `select` de `empresa_config` que já existe não muda.
  - `carregarConfigCardapio`: devolve também `cor: (await lerCoresDasLojas(context.supabase, [data.deposito]))[data.deposito] ?? null`.

- [ ] **Step 1: Escrever os testes.**
  - `tests/cor-loja-migracao.test.ts` lê a `0065` e o `_journal.json` e espera:
    - `ADD COLUMN IF NOT EXISTS cor_destaque text`;
    - `'^#[0-9A-F]{6}$'`;
    - `GRANT SELECT (cor_destaque) ON public.empresa_config TO authenticated`;
    - o regex `/'corDestaque',\s*e\.cor_destaque/`;
    - `p.mostrar_cardapio AND coalesce(c.mostrar_cardapio,true)` (prova de que o corpo veio da 0047);
    - as linhas exatas de `REVOKE` e `GRANT` acima;
    - uma entrada do journal com `tag === '0065_cor_da_loja'` e `idx === 65`.
  - `tests/cor-loja.test.ts`, com cliente falso:
    - `lerCoresDasLojas` com `{data:[{deposito_id:'a',cor_destaque:'#b8321f'},{deposito_id:'b',cor_destaque:'xx'}],error:null}` → `{a:'#B8321F', b:null}`;
    - com `error` → `{}`;
    - com `ids=[]` → `{}`, sem chamar `from`;
    - `salvarCorLoja`: com `'red'`, rejeita com `Cor inválida.` sem chamar `from`; com `data: []`, rejeita com `Não foi possível salvar a cor da loja.`; com `data: [{deposito_id:'a'}]`, resolve, e o `update` recebeu `{ cor_destaque: '#2D6A3E' }`; com `null`, grava `{ cor_destaque: null }`.
  - `tests/cor-loja.sql`:
    - Copie o cabeçalho de `tests/acessos.sql`: a linha `alter default privileges for role postgres grant execute on functions to public;`, os helpers `pessoa`, `como`, `esperar` e `afeta`, a tabela `_falhas` e o bloco FIM. Acrescente `pg_temp.viola(comando text) returns boolean`, que devolve `true` só com SQLSTATE `23514`.
    - Asserções (L1 = `...a1`, L2 = `...a2`):
      1. `como('anon')`: `public.cardapio_publico('loja-um') ? 'corDestaque'` e o valor é JSON `null`.
      2. Como postgres, grava `#2D6A3E` em L1. `como('anon')`: `cardapio_publico('loja-um')->>'corDestaque' = '#2D6A3E'`.
      3. `como('gerente1','L1')`: `afeta('update public.empresa_config set cor_destaque = ''#B8321F'' where deposito_id = ''<L1>''') = 1`.
      4. `como('gerente1','L1')`: o mesmo `update` em L2 `<= 0`.
      5. `como('caixa1','L1')`: o `update` em L1 `<= 0`.
      6. `como('anon')`: o `update` `<= 0`.
      7. Como postgres: `viola` é `true` para `'#fff'`, `'red'`, `'#b8321f'` e `'#B8321F;}'`.
      8. `has_column_privilege('authenticated','public.empresa_config','cor_destaque','SELECT')` é verdadeiro e `has_column_privilege('anon', ...)` é falso.
      9. `has_function_privilege` de `anon` e de `authenticated` em `public.cardapio_publico(text)` é verdadeiro.
      10. Depois da asserção 3, existe uma linha em `public.auditoria` da tabela `empresa_config` com `cor_destaque` nos dados novos. Confira os nomes das colunas em `0009_create_auditoria.sql`.
- [ ] **Step 2: Rodar `bun test tests/cor-loja-migracao.test.ts tests/cor-loja.test.ts` e, com o banco recriado sem a 0065, `bash scripts/db-local/test.sh tests/cor-loja.sql`.** Esperado: FALHA (falta o arquivo, a função e a coluna).
- [ ] **Step 3: Implementar a 0065, a entrada no journal e as mudanças de TS.**
- [ ] **Step 4: Verificar.**
  - `bash scripts/db-local/reset.sh` (veja a regra do banco local em Global Constraints).
  - `bash scripts/db-local/test.sh tests/cor-loja.sql tests/acessos.sql`.
  - `bun test` e `bunx tsc --noEmit`.
  - Esperado: tudo passa, e `acessos.sql` continua passando sem mudança.
- [ ] **Step 5: Commit.** Mensagem: `Cor da loja no banco (0065) e nas leituras públicas, tolerante antes da migração`.

### Task 3: Cor da loja no CardapioConfig

**Files:**
- Modify: `src/components/CardapioConfig.tsx`, `src/lib/cardapio.functions.ts`, `src/lib/cor-loja.ts`
- Test: `tests/cor-loja.test.ts`

**Interfaces:**
- `cor-loja.ts`: `corParaSalvar(inicial: string | null, atual: string | null): string | null | undefined` devolve `undefined` quando as duas normalizadas são iguais. Senão, devolve `normalizarCorLoja(atual)`.
- `salvarConfigCardapio`:
  - o input ganha `cor: z.string().regex(COR_LOJA_REGEX).nullable().optional()`;
  - depois do `cardapio_salvar`, se `data.cor !== undefined`, chama `salvarCorLoja(context.supabase, data.deposito, data.cor)`;
  - o retorno continua `{ ok: true }`.
- `CardapioConfig`, depois do campo "Preços apresentados ao cliente":
  - um bloco "Cor da loja" (`<fieldset>` com `<legend>`);
  - um botão "Padrão" e as seis `CORES_SUGERIDAS`, cada um com `aria-pressed` e `aria-label` com o nome, em 44px no mínimo;
  - um `<input type="color">` com o rótulo "Outra cor";
  - uma prévia: uma barra de 58px com `paletaDaLoja(cor,'cardapio')` e o texto "Ver carrinho · R$ 0,00".
  - O estado inicial vem de `query.data.cor`, e a mutação manda `cor: corParaSalvar(inicial, atual)`.
  - No sucesso, invalida também `['portal-pedido-publico']`.

- [ ] **Step 1: Escrever os testes** de `corParaSalvar`: `('#B8321F','#b8321f')` → `undefined`; `(null,null)` → `undefined`; `('#B8321F',null)` → `null`; `(null,'#2d6a3e')` → `'#2D6A3E'`.
- [ ] **Step 2: Rodar `bun test tests/cor-loja.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar.** O CardapioConfig é tela da equipe: use os componentes do shadcn que ele já usa, no tema escuro. Nada de `.loja` aqui.
- [ ] **Step 4: Rodar `bun test`, `bunx tsc --noEmit`, `bun run build` e `git checkout -- src/routeTree.gen.ts`.** Esperado: tudo passa.
- [ ] **Step 5: Commit.** Mensagem: `CardapioConfig: o dono escolhe a cor da loja`.

### Task 4: Cardápio — cabeçalho, busca, abas e linhas

**Files:**
- Create: `src/lib/loja-visual.ts`, `src/hooks/useScrollSpy.ts`, `src/components/loja/CabecalhoLoja.tsx`, `src/components/loja/BuscaCardapio.tsx`, `src/components/loja/AbasCategorias.tsx`, `src/components/loja/LinhaProduto.tsx`, `src/components/loja/ListaBebidas.tsx`
- Modify: `src/routes/$slug.tsx`
- Test: `tests/loja-visual.test.ts`, `tests/rotas-cliente.test.ts`

**Interfaces:**
- `src/lib/loja-visual.ts`:
  - `formatarDinheiro(valor: number | null): string`: `toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })`, com `null` como 0.
  - `semAcento(texto: string): string`: NFD, sem marcas (`̀-ͯ`), minúsculas, sem espaços nas pontas.
  - `filtrarCardapio(produtos: ProdutoCardapio[], busca: string): ProdutoCardapio[]`: com busca vazia, devolve a lista. Senão, devolve os produtos em que `semAcento(descricao + ' ' + (detalhes ?? '') + ' ' + categoria)` contém `semAcento(busca)`.
  - `estiloDaCategoria(produtos: ProdutoCardapio[]): 'lista' | 'linhas'`: devolve `'lista'` se a lista não está vazia e nenhum produto tem `imagem` nem `detalhes`.
  - `categoriaAtiva(secoes: Array<{ id: string; topo: number }>, linha: number): string | null`: devolve a última seção com `topo <= linha`; se nenhuma, a primeira; com lista vazia, `null`.
  - `type FatoLoja = { tipo: 'aberto' | 'pausado' | 'taxa' | 'pagamento'; texto: string }`.
  - `fatosDaLoja(e: { disponivel: boolean | undefined; taxaPadrao: number; faixas: Array<{ km: number; taxa: number }> }): FatoLoja[]`, em ordem:
    - `disponivel === true` → `{aberto,'Recebendo pedidos'}`; `false` → `{pausado,'Entregas pausadas agora'}`; `undefined` → nada;
    - com faixas de `km > 0`: menor taxa 0 → `'Entrega grátis por perto'`; senão, `'Entrega a partir de ' + formatarDinheiro(menor)`;
    - sem faixas e `taxaPadrao > 0` → `'Entrega ' + formatarDinheiro(taxaPadrao)`; senão, nada;
    - sempre `{pagamento,'Pix, cartão e dinheiro'}` (as formas de `formasPagamento` em `portal.pedido.tsx`).
- `useScrollSpy(ids: string[], deslocamento: number): string | null`: escuta `scroll` da `window` (passivo, com `requestAnimationFrame`), lê `getBoundingClientRect().top` de `document.getElementById(id)` e chama `categoriaAtiva` com `linha = deslocamento`.
- Componentes (só props, sem consulta nem estado de negócio):
  - `CabecalhoLoja({ estilo, nome, logo, slogan, fatos, acao }: { estilo: EstiloLoja; nome: string; logo: string | null; slogan: string | null; fatos: FatoLoja[]; acao?: ReactNode })`:
    - no cardápio: logo de 86×52 com raio 10 e nome com `font-stretch` de 68%;
    - no depósito: logo de 48×48 com raio 10; sem logo, a inicial em Barlow Condensed 800 sobre `var(--loja-destaque)`, com texto `var(--loja-sobre-destaque)`;
    - os fatos usam ícones do `lucide-react`; o ponto verde aparece em `aberto`;
    - `acao` fica à direita do nome.
  - `BuscaCardapio({ valor, onMudar, placeholder }: { valor: string; onMudar: (v: string) => void; placeholder?: string })`: `type="search"`, `aria-label="Buscar no cardápio"`, 48px de altura, fonte 16px. Tem o botão "Limpar busca" de 44px quando há texto, e o foco volta ao campo.
  - `AbasCategorias({ categorias, ativa, onEscolher }: { categorias: Array<{ id: string; nome: string }>; ativa: string | null; onEscolher: (id: string) => void })`:
    - um `<nav aria-label="Categorias">` fixo no topo, com fundo papel a 94% e `blur(8px)`;
    - abas com `aria-current` na ativa;
    - quando a ativa muda, rola a faixa para ela aparecer.
  - `LinhaProduto({ nome, descricao, preco, imagem, onEscolher }: { nome: string; descricao: string | null; preco: number | null; imagem: string | null; onEscolher: () => void })`: um `<button>` da linha inteira, com `aria-label={'Adicionar ' + nome + ' ao carrinho'}`. A foto de 88px fica à direita; sem foto, um "+" de 44px.
  - `ListaBebidas({ itens, onEscolher }: { itens: Array<{ id: string; nome: string; preco: number | null }>; onEscolher: (id: string) => void })`: linhas de 52px com o nome, o pontilhado e o preço, mais o botão "+" de 44px com `aria-label={'Adicionar ' + nome}`.
- `src/routes/$slug.tsx`:
  - `head` junta `headLoja('cardapio')` às metas de hoje (título e descrição ficam);
  - o componente fica dentro de `<TemaLoja estilo="cardapio">`, com `<CorDaLoja cor={menu.corDestaque} estilo="cardapio" />`;
  - `fatosDaLoja` recebe `useDisponibilidadeEntregas(catalogo?.deposito?.id).data` e `catalogo?.taxaEntrega` / `catalogo?.faixasEntrega`;
  - a busca usa `filtrarCardapio`;
  - as seções ganham `id={'categoria-' + i}` e `scroll-margin-top` de 64px;
  - o `ativa` vem de `useScrollSpy(ids, 72)`;
  - `estiloDaCategoria` decide entre `ListaBebidas` e `LinhaProduto`;
  - o seletor "Cardápio 1 / Cardápio 2" continua com o mesmo estado `modoSelecionado`;
  - coluna de até 680px.
  - `selecionarProduto`, `adicionarProduto`, `removerProduto`, `removerAdicional`, as consultas e o `useCatalogoRefresh` não mudam.
  - Nesta task, a barra e o carrinho ficam como estão (Task 5).

- [ ] **Step 1: Escrever os testes.**
  - `tests/loja-visual.test.ts`:
    - `semAcento(' Água Tônica ')` → `'agua tonica'`;
    - `filtrarCardapio`: `'agua'` acha `'Água mineral'`, `'PIZZA'` acha um produto da categoria `'Pizzas'`, `'calabresa'` acha pelo `detalhes`, e `''` devolve todos;
    - `estiloDaCategoria`: só nomes e preços → `'lista'`; um com `imagem` → `'linhas'`; `[]` → `'linhas'`;
    - `categoriaAtiva([{id:'a',topo:-300},{id:'b',topo:40},{id:'c',topo:500}], 72)` → `'b'`; com todas abaixo da linha → `'a'`; `[]` → `null`;
    - `fatosDaLoja({disponivel:true,taxaPadrao:7,faixas:[{km:2,taxa:5},{km:5,taxa:8}]})` → textos `['Recebendo pedidos','Entrega a partir de ' + formatarDinheiro(5),'Pix, cartão e dinheiro']`;
    - sem faixas, com taxa padrão 7 → `'Entrega ' + formatarDinheiro(7)`;
    - com taxa padrão 0 e sem faixas → sem fato `taxa`;
    - faixa com taxa 0 → `'Entrega grátis por perto'`;
    - `disponivel:false` → `'Entregas pausadas agora'`; `undefined` → sem `aberto` nem `pausado`.
  - `tests/rotas-cliente.test.ts` lê `src/routes/$slug.tsx`, `src/routes/pedidos.$slug.tsx`, `src/styles.css` e `src/routes/__root.tsx`, e espera:
    - `$slug.tsx` contém `TemaLoja`, `headLoja('cardapio')`, `to="/pedidos/$slug"` e `search={{ carrinho: true }}`;
    - `pedidos.$slug.tsx` contém `createFileRoute("/pedidos/$slug")`, `search['carrinho'] === true || search['carrinho'] === 'true'` e `abrirCarrinhoInicial={carrinho ?? false}`;
    - `styles.css` e `__root.tsx` não contêm `styles-loja` nem `.loja`.
- [ ] **Step 2: Rodar `bun test tests/loja-visual.test.ts tests/rotas-cliente.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar** a lib, o hook, os componentes e a ligação no `$slug.tsx`. Nos componentes novos, use `var(--loja-*)` (por exemplo `bg-[var(--loja-poco)]`) e não as classes `font-sans`/`font-display`: o `@theme inline` fixa a fonte nessas classes.
- [ ] **Step 4: Rodar `bun test`, `bunx tsc --noEmit`, `bun run build` e `git checkout -- src/routeTree.gen.ts`.** Esperado: tudo passa.
- [ ] **Step 5: Commit.** Mensagem: `Cardápio: cabeçalho com fatos, busca sem acento, abas com scroll-spy e linhas novas`.

### Task 5: Cardápio — barra flutuante, carrinho em folha e adicionais

**Files:**
- Create: `src/hooks/useCampoEmFoco.ts`, `src/components/loja/BarraCarrinho.tsx`, `src/components/loja/FolhaCarrinho.tsx`, `src/components/loja/Contador.tsx`
- Modify: `src/lib/carrinho-pedido.ts`, `src/lib/loja-visual.ts`, `src/routes/$slug.tsx`
- Test: `tests/carrinho-cardapio.test.ts`, `tests/loja-visual.test.ts`

**Interfaces:**
- `carrinho-pedido.ts`: `definirQuantidadeCarrinho(carrinho: Record<string, ItemCarrinhoPedido>, id: string, qtd: number): Record<string, ItemCarrinhoPedido>`:
  - id ausente → o mesmo objeto;
  - `Math.floor(qtd) <= 0` → igual a `removerItemCarrinho`;
  - senão, cópia com `qtd = Math.floor(qtd)`, sem mexer nos adicionais.
- `loja-visual.ts`:
  - `ehCampoEditavel(el: { tagName?: string; isContentEditable?: boolean; type?: string } | null): boolean`:
    - `TEXTAREA`, `SELECT` e `isContentEditable` → `true`;
    - `INPUT` → `true`, menos quando o tipo é `checkbox`, `radio`, `button`, `submit`, `reset`, `range` ou `color`;
    - o resto (inclusive `null`) → `false`.
  - `quantidadeDigitada(texto: string, maximo = 999): number`: só os dígitos; vazio → 0; acima do máximo → o máximo.
- `useCampoEmFoco(): boolean`: `focusin`/`focusout` no `document`, com `ehCampoEditavel(document.activeElement)`. O `focusout` confere no próximo quadro.
- `Contador({ quantidade, onMais, onMenos, onDigitar, rotulo, tamanho }: { quantidade: number; onMais: () => void; onMenos: () => void; onDigitar?: (qtd: number) => void; rotulo: string; tamanho: 'linha' | 'mini' })`:
  - `linha`: 48px, fundo tinta, texto branco, botões de 42px;
  - `mini`: 44px, borda 1.5px na cor da linha, botões de 40px;
  - os botões levam `aria-label` `'Menos ' + rotulo` e `'Mais ' + rotulo`;
  - com `onDigitar`, o número é um `<input inputMode="numeric">` de 16px que passa por `quantidadeDigitada`.
- `BarraCarrinho({ estilo, quantidade, valor, complemento, visivel, onAbrir }: { estilo: EstiloLoja; quantidade: number; valor: number; complemento?: string | null; visivel: boolean; onAbrir: () => void })`:
  - `position: fixed`, `left`/`right` de 12px dentro da coluna de 680px, `bottom: calc(14px + env(safe-area-inset-bottom))`, 58px, `aria-live="polite"`;
  - no cardápio: fundo `var(--loja-destaque)` e texto `var(--loja-sobre-destaque)`;
  - no depósito: fundo tinta, com o total numa etiqueta `var(--loja-destaque)`;
  - a entrada é por `transform`, em 0.45s.
- `FolhaCarrinho({ aberta, onFechar, titulo, descricao, itens, subtotal, onQuantidade, onRemoverAdicional, rodape }: { aberta: boolean; onFechar: () => void; titulo: string; descricao: string; itens: ItemCarrinhoPedido[]; subtotal: number; onQuantidade: (id: string, qtd: number) => void; onRemoverAdicional: (produtoId: string, adicionalId: string) => void; rodape: ReactNode })`:
  - usa o `Sheet` de `@/components/ui/sheet` com `side="bottom"` e as classes `rounded-t-[22px]`, `max-h-[94dvh]` e `pb-[env(safe-area-inset-bottom)]`;
  - tem a alça de 40×5px;
  - cada item mostra o `Contador` mini, e os adicionais ficam aninhados com o botão de tirar;
  - o rodapé recebe os botões da rota.
- `src/routes/$slug.tsx`:
  - o `footer` fixo vira `BarraCarrinho`, com `visivel = itens > 0 && !carrinhoAberto && !useCampoEmFoco()`;
  - o `Dialog` do carrinho vira `FolhaCarrinho`;
  - `onQuantidade` grava com `definirQuantidadeCarrinho` no mesmo `localStorage` (`chaveCarrinhoPedido`). Se o carrinho ficar vazio, remove a chave, como `removerProduto` já faz. Ao chegar a 0, mostra `toast('<produto> saiu do carrinho', { action: { label: 'Desfazer', onClick } })`, e o `onClick` regrava o carrinho anterior;
  - o `rodape` mantém o `Link to="/pedidos/$slug" params={{ slug: menu.slug }} search={{ carrinho: true }}` "Finalizar pedido" e o "Continuar comprando";
  - o `Dialog` de adicionais continua com a mesma lógica e o visual dos grupos do protótipo: cabeçalho no poço, linhas de 54px, `Checkbox` com `data-[state=checked]` na cor da loja e o botão principal de 52px;
  - o `main` ganha `padding-bottom` de `calc(96px + env(safe-area-inset-bottom))`.

- [ ] **Step 1: Escrever os testes.**
  - `tests/carrinho-cardapio.test.ts`: `definirQuantidadeCarrinho`:
    - `qtd 3` muda só a quantidade e mantém os adicionais;
    - `qtd 0` e `qtd -1` tiram o item;
    - `2.7` vira 2;
    - id ausente devolve o mesmo objeto (`toBe`).
  - `tests/loja-visual.test.ts`:
    - `ehCampoEditavel({tagName:'INPUT',type:'search'})` → `true`;
    - `({tagName:'INPUT',type:'checkbox'})` → `false`;
    - `({tagName:'TEXTAREA'})` → `true`;
    - `({tagName:'BUTTON'})` → `false`;
    - `(null)` → `false`;
    - `quantidadeDigitada('12a')` → 12, `('')` → 0, `('5000')` → 999, `('007')` → 7.
- [ ] **Step 2: Rodar `bun test tests/carrinho-cardapio.test.ts tests/loja-visual.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar `bun test`, `bunx tsc --noEmit`, `bun run build` e `git checkout -- src/routeTree.gen.ts`.** Esperado: tudo passa, inclusive `rotas-cliente` (o `Link` estável continua no `$slug.tsx`).
- [ ] **Step 5: Commit.** Mensagem: `Cardápio: barra flutuante, carrinho em folha com contador e desfazer`.

### Task 6: Tela de pedido no visual do depósito

**Files:**
- Create: `src/components/loja/ChipsCategorias.tsx`, `src/components/loja/BlocosOpcao.tsx`, `src/components/loja/LinhaProdutoDeposito.tsx`
- Modify: `src/routes/portal.pedido.tsx`, `src/routes/pedidos.$slug.tsx`, `src/lib/loja-visual.ts`
- Test: `tests/loja-visual.test.ts`, `tests/rotas-cliente.test.ts`

**Interfaces:**
- `loja-visual.ts`: `resumoBarraCarrinho(e: { itens: number; subtotal: number; taxa: number | null }): { quantidade: number; valor: number; complemento: string | null }`. Com `taxa === null`, devolve `valor = subtotal` e `complemento = '+ entrega'`. Senão, `valor = subtotal + taxa` e `complemento = null`.
- `ChipsCategorias({ itens, ativa, onEscolher, voltar }: { itens: Array<{ id: string; nome: string }>; ativa: string | null; onEscolher: (id: string) => void; voltar?: { rotulo: string; onClick: () => void } })`:
  - faixa fixa no topo, com fundo `rgba(255,255,255,.96)` e `blur(8px)`;
  - chips de 40px, com `aria-current` no ativo;
  - o `voltar` vem primeiro, com o ícone `ArrowLeft`.
- `BlocosOpcao({ itens, onEscolher }: { itens: Array<{ id: string; nome: string; detalhe?: string }>; onEscolher: (id: string) => void })`: grade de 2 colunas com espaço de 10px, blocos no poço com raio 14, nome 700 em 15px e altura de pelo menos 80px.
- `LinhaProdutoDeposito({ nome, detalhes, preco, unidade, imagem, quantidade, onMais, onMenos, onDigitar }: { nome: string; detalhes: string | null; preco: number; unidade: string; imagem: string | null; quantidade: number; onMais: () => void; onMenos: () => void; onDigitar: (qtd: number) => void })`:
  - foto (ou o quadro de 44×54 no poço) à esquerda;
  - nome 650 em 16px;
  - o preço numa etiqueta `var(--loja-destaque)`, no formato `R$ X / unidade`;
  - com `quantidade === 0`, o botão "+" de 48px (`aria-label={'Adicionar ' + nome}`); senão, o `Contador` `linha`.
- `portal.pedido.tsx` (sem mudar estado nem função; veja Global Constraints):
  - `head` junta `headLoja('deposito')`. `FazerPedidoRota` desenha `<TemaLoja estilo="deposito"><FazerPedido slugRota={d} /></TemaLoja>`.
  - No `return` principal (o que tem `catalogoAberto`), primeiro vem `<CorDaLoja cor={depositoAtual.cor_destaque} estilo="deposito" />`, e depois `CabecalhoLoja` com `fatosDaLoja({ disponivel, taxaPadrao: Number((dadosPublicos as any)?.taxaEntrega ?? 0), faixas: (dadosPublicos as any)?.faixasEntrega ?? [] })`.
  - Com `tagAtual` aberto, a `acao` do cabeçalho é um chip `{tagAtual.nome} · trocar`, com o mesmo `onClick` do botão "trocar" de hoje.
  - O bloco de tags ("O que você deseja pedir?") vira `BlocosOpcao` com `tagsBotoes` e `abrirTag`.
  - O bloco de categorias vira `BlocosOpcao` com `catsComProdutos` e `abrirCategoria`.
  - As telas `subcategorias` e `produtos` ganham `ChipsCategorias`:
    - `itens = catsComProdutos`, `ativa = view.categoriaId`, `onEscolher = abrirCategoria`;
    - o `voltar` repete o `onClick` do botão "Voltar" de cada tela, que hoje não muda;
    - as subcategorias viram `BlocosOpcao`;
    - os `Card` de produto viram `LinhaProdutoDeposito`, com `cart[p.id]?.qtd ?? 0`, `add(p)`, `dec(p.id)` e `setQtd(p.id, n)`.
  - Na tela do carrinho, o grupo `−`/campo/`+` de cada item vira `Contador` `mini`. O `+` continua com o mesmo `setCart` de hoje. A lixeira e o `data-testid="taxa-entrega"` continuam.
  - O `NavBar` e a linha "Subtotal · Taxa de entrega · Total" saem. No lugar vem `BarraCarrinho estilo="deposito"`, com `resumoBarraCarrinho({ itens: totalItens, subtotal, taxa: taxaExibida })`, `visivel = totalItens > 0 && view.kind !== 'carrinho' && !useCampoEmFoco()` e `onAbrir = abrirCarrinho`. O hook fica no topo de `FazerPedido`, junto dos outros hooks, nunca depois de um `return`.
  - O `main` ganha `padding-bottom` de `calc(96px + env(safe-area-inset-bottom))`.
  - O botão "Voltar ao início" (com login) continua no topo, como link discreto.
- `pedidos.$slug.tsx`: `head` junta `headLoja('deposito')` às metas de hoje, e `PedidoPorLink` envolve o `FazerPedido` em `<TemaLoja estilo="deposito">`. O `validateSearch` e as props não mudam.

- [ ] **Step 1: Escrever os testes.**
  - `tests/loja-visual.test.ts`:
    - `resumoBarraCarrinho({itens:3,subtotal:30,taxa:null})` → `{quantidade:3,valor:30,complemento:'+ entrega'}`;
    - `({itens:3,subtotal:30,taxa:5})` → `{quantidade:3,valor:35,complemento:null}`;
    - `taxa:0` → `valor 30` e `complemento null`.
  - `tests/rotas-cliente.test.ts` lê também `src/routes/portal.pedido.tsx` e espera:
    - `createFileRoute("/portal/pedido")`, `export function FazerPedido`, `TemaLoja`, `headLoja('deposito')` (ou com aspas duplas) e `abrirCarrinhoInicial`;
    - `pedidos.$slug.tsx` com `TemaLoja` e `headLoja`;
    - as linhas `const enviarMut`, `function abrirCarrinho()` e `data-testid="taxa-entrega"` ainda presentes.
- [ ] **Step 2: Rodar `bun test tests/loja-visual.test.ts tests/rotas-cliente.test.ts`.** Esperado: FALHA.
- [ ] **Step 3: Implementar.** Faça um bloco de JSX por vez, rodando `bunx tsc --noEmit` entre eles.
- [ ] **Step 4: Rodar `bun test`, `bunx tsc --noEmit`, `bun run build` e `git checkout -- src/routeTree.gen.ts`.** Esperado: tudo passa. Rode também `git diff main -- src/routes/portal.pedido.tsx` e confira que nenhuma linha de estado, mutação, efeito ou chamada de servidor mudou.
- [ ] **Step 5: Commit.** Mensagem: `Tela de pedido: cabeçalho da loja, chips, contador na linha e barra com o total`.

### Task 7: Regra no AGENTS e checagem visual em 375px e 1280px

**Files:**
- Modify: `src/AGENTS.md` (uma linha)
- Nenhum outro arquivo. Os dados de teste da checagem não entram no commit.

**Interfaces:**
- A linha do `src/AGENTS.md`, junto das outras decisões: `Customer screens (/$slug, /pedidos/$slug, /portal/pedido) use the light theme only inside the .loja wrapper (TemaLoja + styles-loja.css + headLoja); the store accent comes from empresa_config.cor_destaque via CorDaLoja as validated hex only; never edit :root, styles.css, __root.tsx or components/ui for the customer look.`

- [ ] **Step 1: Escrever a linha no `src/AGENTS.md`.**
- [ ] **Step 2: Verificação completa.**
  - `export PATH="$HOME/.bun/bin:$PATH"`;
  - `bun test`;
  - `bunx tsc --noEmit`;
  - `bun run build` e depois `git checkout -- src/routeTree.gen.ts`;
  - `bash scripts/db-local/test.sh tests/cor-loja.sql tests/acessos.sql`.
  - Esperado: tudo passa.
- [ ] **Step 3: Preparar a checagem visual.**
  - O app roda com `bun run dev` em `http://localhost:8080`, contra o banco local, pelo `.env.local` (como no `docs/superpowers/runbooks/2026-12-14-bloco1-teste-de-uso.md`).
  - Como postgres no banco local, e sem commit, crie na L1 (`loja-um`):
    - uma categoria "Pizzas" com três produtos com foto e descrição (uma descrição com "calabresa");
    - uma categoria "Bebidas" com quatro produtos sem foto e sem descrição (um deles "Água mineral");
    - um adicional numa subcategoria de "Pizzas";
    - `produtos.mostrar_cardapio` e `mostrar_detalhes` verdadeiros;
    - as tags e os `produto_tags` para a tela de pedido;
    - uma faixa de entrega com taxa 5.
  - O seed já abre o caixa, então as entregas ficam disponíveis.
- [ ] **Step 4: Checar em 375×812 e em 1280×800**, com a ferramenta de navegador disponível.
  1. `/loja-um` aparece claro, com o cabeçalho (logo ou nome, "Recebendo pedidos", "Entrega a partir de R$ 5,00", "Pix, cartão e dinheiro").
     - A fonte Archivo carregou: confira `document.fonts.check('900 34px Archivo')`.
     - Não há rolagem lateral: `document.documentElement.scrollWidth <= innerWidth`.
  2. A busca por "agua" acha "Água mineral", e por "calabresa" acha pela descrição. "Limpar busca" volta às abas.
  3. Ao rolar, a aba ativa muda, e tocar numa aba leva à seção.
  4. "Bebidas" aparece como lista pontilhada, e "Pizzas" como linhas com foto à direita.
  5. Adicionar um item: a barra aparece com a quantidade e o total. Com a busca em foco, a barra some.
  6. Produto com adicional: o diálogo aparece claro e soma o total.
  7. A barra abre a folha de baixo. O contador muda a quantidade; ao chegar a 0, aparece "Desfazer", que traz o item de volta.
  8. "Finalizar pedido" vai para `/pedidos/loja-um?carrinho=true`, e o carrinho abre com os mesmos itens.
  9. `/pedidos/loja-um`: os blocos de tag e categoria, os chips fixos (a categoria atual marcada; tocar troca), o "+" de 48px, o contador de 48px na linha, a etiqueta de preço amarela e a barra escura com o total (com "+ entrega" antes do endereço).
  10. Os diálogos de identificação e de endereço aparecem claros.
  11. Com `cor_destaque = '#2D6A3E'` gravado pelo CardapioConfig, o cardápio e a tela de pedido mudam de cor depois de recarregar. Com `#FFD43B` no cardápio, o texto da barra fica escuro.
  12. No `<head>` dessas telas há uma meta `theme-color` `#FFFFFF` e uma `viewport` com `viewport-fit=cover`.
  13. `Tab` mostra o contorno azul de 2.5px. Com `prefers-reduced-motion: reduce` emulado, a folha abre sem animação.
  14. `/caixa` (equipe) continua escuro e sem as fontes novas, e `/portal/pedido?d=loja-um` (com login de cliente) abre no visual novo.
  - Anote o que falhou e corrija na task de origem, com um commit próprio.
- [ ] **Step 5: Commit** só do `src/AGENTS.md`. Mensagem: `AGENTS: visual do cliente fica no escopo .loja`. Volte o tamanho do navegador ao padrão e pare o servidor de desenvolvimento.
