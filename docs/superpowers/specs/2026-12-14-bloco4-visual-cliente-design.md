# Bloco 4, fase 1: visual novo do cliente

Data: 2026-12-14 · Código lido da `main` (6ad4836) · Status: rascunho para o Ryan aprovar

## Intenção

O cliente que abre o cardápio ou o link de pedido hoje vê a tela escura da equipe, com botões pequenos e a lista de categorias em bolinhas. Os dois protótipos aprovados (`propostas-entregas\mazoli-proposta.html` e `deposito-proposta.html`) mostram o que queremos: tela clara, busca sempre à mão, categorias fixas no topo, foto do produto à direita, contador na própria linha e uma barra do carrinho que sempre mostra o total.

A fase 1 leva esse visual para as telas do cliente **sem mexer em regra nenhuma**: preço, taxa, endereço, identificação pelo celular e envio do pedido continuam exatamente como estão.

## Objetivos

1. **Tema do cliente** claro, num invólucro próprio (`.loja`), num arquivo CSS próprio. A equipe continua no tema escuro, sem nenhuma mudança.
2. **Cor da loja:** o dono escolhe a cor de destaque no CardapioConfig. Ela vale no cardápio e na tela de pedido.
3. **Cardápio público (`/$slug`)** no visual da Mazoli: cabeçalho com fatos, busca sem acento, abas fixas com scroll-spy, linha com foto à direita, bebidas em lista, barra flutuante e carrinho em folha de baixo.
4. **Tela de pedido (`/pedidos/$slug` e `/portal/pedido`)** no visual do depósito: cabeçalho da loja, chips de categoria, contador na linha e barra do carrinho com o total. Só por componentes de apresentação.
5. **Celular primeiro:** alvos de 44px, safe-area do iPhone, `theme-color` claro nessas telas, teclado do iOS sem cobrir nada.

## Não-objetivos

- **Folha do item com grupos de opções** (Monte sua massa, meio a meio, combos, caixa/engradado, cascos). É o Bloco 3. O diálogo de "adicionais" de hoje continua, só com o visual novo.
- **Telas da equipe e da loja.** O Bloco 2 está mexendo em caixa, PDV, VendaEditor, fiado e produtos.
- **Para depois:** carrossel de promoções, "Repetir último pedido", "Esqueceu o gelo?", busca na tela de pedido, Gelada/Natural por linha, o início do portal (`/portal`) e o manifesto claro (ver Riscos).

## Antiobjetivos (o que não pode acontecer)

- Mudar `:root`, `src/styles.css`, `src/routes/__root.tsx`, `src/components/ui/*`, `src/routeTree.gen.ts` ou `src/integrations/supabase/types.ts`.
- Reescrever o fluxo de `portal.pedido.tsx`: `enviarMut`, `taxaAtual`, endereço, identificação, `cartState`, `view` e `tagAtual` ficam como estão.
- Mudar `/pedidos/$slug`, `/portal/pedido?d=` ou `?carrinho=true`.
- Pôr no `<style>` qualquer texto que não seja um hex validado.
- Quebrar o app se o código for publicado antes da migração.

## Abordagens

**A. Invólucro `.loja` com CSS próprio (escolhida).** Um `<div class="loja" data-estilo="cardapio|deposito">` envolve as telas do cliente. O arquivo `src/styles-loja.css` troca os tokens do shadcn (`--background`, `--primary`, `--ring`...) só dentro desse escopo, e também em `html:has(.loja)`, para que diálogos e folhas (que o Radix põe direto no `<body>`) também fiquem claros. Os componentes do shadcn continuam iguais e herdam o tema. O CSS e as fontes entram pelo `head` das próprias rotas, então a equipe nem baixa esses arquivos.

**B. Tirar a classe `dark` do `<html>` quando a tela do cliente monta.** Mais simples de escrever, mas pisca escuro antes de clarear (a classe vem do servidor), muda o estado global da página e exige mexer no `__root.tsx`.

**C. Cores fixas em cada componente novo, sem tokens.** Não precisa de escopo, mas os diálogos do shadcn (identificação, endereço, adicionais) ficariam escuros, cada cor se repete em vários arquivos e a cor da loja vira um prop espalhado.

Escolhemos A: não pisca, não mexe em arquivo do Lovable e cobre os diálogos.

### Como a cor da loja chega na tela

- O banco guarda `empresa_config.cor_destaque` (`#RRGGBB` em maiúsculas, ou nulo).
- O TypeScript valida o hex de novo e calcula três valores: a cor, a cor do texto por cima dela (branco ou tinta, a de maior contraste) e uma versão para texto sobre branco (a própria cor se o contraste for de pelo menos 4,5:1; senão a tinta).
- O componente `CorDaLoja` escreve um `<style>` com `html{--loja-cor:...;--loja-sobre-cor:...;--loja-cor-texto:...}`. O `styles-loja.css` usa `var(--loja-cor, <padrão do estilo>)`. Sem cor salva, não sai `<style>` nenhum.
- No cardápio, a cor vem no `cardapio_publico` (renderizado no servidor, sem piscar). Na tela de pedido, vem em `listarPortalPedidoDados`, que já carrega antes de a tela aparecer.

## Tokens

Os valores são exatamente os dos protótipos. Os nomes CSS ficam em `--loja-*`.

### Comuns aos dois estilos

| Token | Valor |
| --- | --- |
| Raio de card e campo | 14px |
| Raio de botão | 12px |
| Raio de chip | 999px |
| Raio do topo da folha | 22px no cardápio, 20px no depósito |
| Alvo de toque | pelo menos 44px (contador e botão "+" com 48px no depósito) |
| Movimento | `cubic-bezier(.16,1,.3,1)`: folha em 0.5s, barra do carrinho em 0.45s, fundo escuro em 0.3s; nada disso com `prefers-reduced-motion` |
| Foco | `outline: 2.5px solid #2453D6; outline-offset: 2px` |
| Números | `font-variant-numeric: tabular-nums` em preço e quantidade |
| Busca | altura 48px (cardápio) ou 50px (depósito), borda 1.5px na cor da linha, fonte 16px (o iOS não dá zoom) |
| Barra do carrinho | 58px de altura, 12px das laterais, 14px do fundo mais a safe-area |
| Coluna | até 680px, centralizada no computador |

### Cardápio (`data-estilo="cardapio"`, protótipo Mazoli)

| Token | Valor |
| --- | --- |
| papel | `#FFFFFF` |
| poço (fundo de foto, caixa) | `#F3F1EC` |
| tinta | `#1C1814` |
| apagado | `#635A50` |
| linha | `#E7E2D9` |
| destaque padrão | `#B8321F` (tomate), texto por cima `#FFFFFF` |
| aberto / ok | `#2D6A3E` (manjericão) |
| placeholder | `#6E655A` |
| pontilhado das bebidas | `2px dotted #C9C1B4` |
| alça da folha | `#D2C6B2` |
| fundo escuro da folha | `rgba(28,24,20,.48)` |
| sombra da barra | `0 8px 20px rgba(28,24,20,.22)` |
| fonte | Archivo variável (`wdth 62..125`, `wght 400..900`), `display=swap`; reserva `"Archivo", system-ui, sans-serif` |
| nome da loja | `font-stretch: 68%`, 900, 34px, `line-height: .9`, maiúsculas |
| título da categoria | `font-stretch: 66%`, 900, 30px, `line-height: .95`, maiúsculas |
| título da folha | `font-stretch: 70%`, 900, 28px, maiúsculas |
| nome do produto | 650, 16px; descrição 14px/1.4 em 2 linhas no máximo; preço 700, 15px |
| foto do produto | 88×88px, raio 14 |
| aba | altura mínima 40px, 15px, 600, cor apagada; a ativa fica com fundo tinta e texto papel |

### Depósito (`data-estilo="deposito"`)

| Token | Valor |
| --- | --- |
| papel | `#FFFFFF` |
| poço | `#F1F3F5` |
| tinta | `#111418` |
| apagado | `#555E6B` |
| linha | `#E1E5EA` |
| destaque padrão | `#FFD43B` (etiqueta amarela), texto por cima `#111418` |
| gelo | `#1D6FB8` |
| ok | `#16794A` |
| aviso | `#B3261E` |
| placeholder | `#69727E` |
| fundo escuro da folha | `rgba(17,20,24,.5)` |
| fonte do texto | Barlow 400, 500, 600, 700 e 800, `display=swap`; reserva `system-ui, sans-serif` |
| fonte dos títulos | Barlow Condensed 800 (carregar 600, 700 e 800), maiúsculas; reserva `"Arial Narrow", sans-serif` |
| nome da loja | 30px, `line-height: .9` |
| título da categoria | 30px; título de bloco 26px |
| chip | altura mínima 40px, 15px, 600; o ativo fica com fundo tinta e texto branco; faixa fixa com `rgba(255,255,255,.96)` e `blur(8px)` |
| contador | 48px de altura, raio 12, fundo tinta, texto branco, botões de 42px, número 800 em 16px |
| botão "+" | 48×48px, raio 12, fundo poço |
| etiqueta de preço | fundo destaque, 12.5px, 600, raio 4 |
| barra do carrinho | fundo tinta, raio 14; total numa etiqueta com fundo destaque, raio 9, 800 |

O `--primary` do shadcn dentro do escopo vira a cor de destaque no cardápio e a tinta no depósito (o amarelo não serve como fundo de botão com texto branco). O `--ring` vira `#2453D6`, e o `color-scheme` vira `light`.

### Cores que o dono pode escolher

Sete opções: Padrão (a do estilo), `#B8321F` tomate, `#2D6A3E` manjericão, `#1C1814` preto, `#C77700` laranja, `#1D6FB8` azul e `#FFD43B` amarelo. Há também um seletor livre de cor. O texto por cima é sempre calculado; o dono não escolhe.

## Mudanças por tela

### Banco (migração `0065_cor_da_loja`)

- `empresa_config.cor_destaque text`, com `CHECK (cor_destaque IS NULL OR cor_destaque ~ '^#[0-9A-F]{6}$')`.
- `GRANT SELECT (cor_destaque) ON public.empresa_config TO authenticated`: as leituras do `empresa_config` são por coluna desde a 0040. A gravação usa a política de gerente que já existe (0051), com auditoria pelo `tg_auditoria`.
- `cardapio_publico` é recriada com o mesmo corpo da 0047, mais `'corDestaque', e.cor_destaque`, com `REVOKE ALL ... FROM PUBLIC, anon, authenticated` e `GRANT EXECUTE ... TO anon, authenticated`. Não há função nova, então `_anon_ok` e `_auth_ok` não mudam.
- **Por que 0065:** a `main` termina na 0056, e o Bloco 2 já reservou da 0057 à 0064 em outro branch. A 0065 não depende de nenhuma delas e nenhuma delas toca no que ela muda. Por isso pode ser aplicada antes ou depois, sem colisão de número.

### CardapioConfig

Um bloco "Cor da loja" com as amostras, o seletor livre e uma prévia (a barra do carrinho com a cor escolhida). Ele salva junto com "Salvar cardápio". A cor só é enviada se mudou, então o resto continua salvando mesmo antes da migração.

### Cardápio `/$slug`

- **Cabeçalho:** logo, nome e slogan. Os fatos saem só do que já existe:
  - "Recebendo pedidos" ou "Entregas pausadas agora", por `entregas_disponiveis`;
  - "Entrega a partir de R$ X" (a menor taxa entre as faixas) ou "Entrega R$ X" (a taxa padrão, quando não há faixa). Sem taxa conhecida, o fato não aparece. Só diz "Entrega grátis por perto" se uma faixa tiver taxa zero;
  - "Pix, cartão e dinheiro".
  - Não há horário nem tempo de entrega no cadastro, então esses fatos ficam de fora.
- **Busca** sempre visível, sem acento e sem diferença de maiúscula, em nome, descrição e categoria. Enquanto busca, as abas somem e aparece "Resultados" com a contagem, ou o vazio com "Limpar busca".
- **Abas fixas** com as categorias, em `ordenarCategoriasCardapio`. A aba da seção visível fica marcada (scroll-spy) e rola sozinha para aparecer. Tocar numa aba rola até a seção.
- **Linha do produto:** nome, descrição em 2 linhas e preço à esquerda; foto de 88px à direita. Sem foto, um "+" de 44px.
- **Bebidas em lista:** uma categoria em que nenhum produto tem foto nem descrição vira lista pontilhada (nome ···· preço [+]). Não há coluna nova.
- **"Cardápio 1 / Cardápio 2"** (os dois preços) continua, como um seletor de dois botões.
- **Barra flutuante:** "N · Ver carrinho · R$ total", na cor da loja. Aparece com pelo menos 1 item e some quando um campo está em foco.
- **Carrinho em folha de baixo** (o `Sheet` do shadcn com `side="bottom"`): itens com contador pequeno, adicionais aninhados, subtotal e os mesmos dois botões de hoje. "Finalizar pedido" continua sendo o `Link` para `/pedidos/$slug` com `search={{ carrinho: true }}`. Tirar um item mostra "Desfazer" no aviso.
- **Adicionais:** o mesmo `Dialog` de hoje, com o visual dos grupos do protótipo (cabeçalho no poço, linhas de 54px, marca na cor da loja).

### Tela de pedido (`portal.pedido.tsx`, usada também por `pedidos.$slug.tsx`)

Só troca de JSX por componentes novos. Os estados e as funções de hoje entram como props.

- **Cabeçalho da loja** (`CabecalhoLoja` no estilo depósito): logo (ou a inicial num quadrado na cor da loja), nome e os mesmos fatos do cardápio. Na tela de catálogo, o "trocar" da tag vira um chip "Gelada · trocar" ao lado do nome.
- **Tags, categorias e subcategorias:** os mesmos passos de hoje, como blocos de 2 colunas no poço (tiles do protótipo).
- **Chips:** nas telas de subcategoria e de produtos, uma faixa fixa com as categorias da tag. A atual fica marcada, e tocar num chip faz a mesma transição que o bloco faz hoje. O "Voltar" continua, como o primeiro chip.
- **Contador na linha:** `Contador` de 48px no lugar do `−`, campo e `+`. O campo numérico continua (quem compra 24 latas digita).
- **Barra do carrinho com o total:** substitui o `NavBar` e a linha "Subtotal · Taxa · Total". Mostra a quantidade, "Ver carrinho" e o total. Sem taxa conhecida, mostra o subtotal com "+ entrega". Chama o mesmo `abrirCarrinho`. Fica escondida na tela do carrinho.
- **Tela do carrinho:** os mesmos blocos, com o `Contador` e os tokens novos. Pagamento, troco, identificação e endereço não mudam de estrutura, só herdam o tema claro.

### Rotas (`head`)

`/$slug`, `/pedidos/$slug` e `/portal/pedido` acrescentam, pelo helper `headLoja(estilo)`:

- as fontes do estilo;
- o `styles-loja.css`;
- `<meta name="theme-color" content="#FFFFFF">`;
- `viewport` com `viewport-fit=cover`.

O TanStack Router fica com a meta de mesmo `name` da rota mais funda (`headContentUtils.js`), então o `__root.tsx` não muda.

## Riscos

- **O Lovable reescreve arquivos.** Ao atender um pedido no chat, ele pode regenerar `$slug.tsx` ou `portal.pedido.tsx` e apagar a ligação com o visual. Defesas:
  - todo o visual fica em arquivos novos (`src/components/loja/*`, `src/lib/cor-loja.ts`, `src/lib/loja-visual.ts`, `src/styles-loja.css`), e as rotas só ligam;
  - um teste lê o código das rotas e falha se o `TemaLoja` ou as URLs estáveis sumirem;
  - uma linha nova no `src/AGENTS.md`.
- **Bloco 3 mexe nos mesmos arquivos** (`$slug.tsx`, `portal.pedido.tsx`, `carrinho-pedido.ts`). Quem entrar depois resolve o conflito. Os componentes desta fase recebem os dados por props, para o Bloco 3 trocar a fonte sem refazer o visual.
- **Teclado do iOS com barra fixa.** Com o teclado aberto, `position: fixed` pula ou cobre o campo. A barra some enquanto houver campo em foco (`useCampoEmFoco`), os campos usam 16px e a folha do carrinho não tem campo.
- **URLs estáveis.** `/pedidos/$slug`, o `?carrinho=true` (que abre o carrinho uma vez) e `/portal/pedido?d=` não mudam. Um teste de código e a checagem visual conferem.
- **Publicar o código antes da migração.** O Lovable publica a `main`, e a migração é aplicada à parte. Ler `cor_destaque` antes de a coluna existir derrubaria a tela de pedido. Por isso a cor é lida numa consulta separada: se der erro, vira "sem cor". O `cardapio_publico` antigo simplesmente não manda a chave.
- **`:has()` em navegador antigo** (Chrome antes da 105, Safari antes da 15.4). O conteúdo dentro de `.loja` fica claro do mesmo jeito; só os diálogos ficariam escuros. Aceito.
- **Duas caras para a mesma loja.** Um restaurante que manda o link `/pedidos/...` vê a tela no estilo depósito. Isso é pergunta aberta para o Ryan.
- **O manifesto do PWA continua escuro** (`#111111`), porque o `start_url` é `/portal`, que ainda é escuro. As telas claras pintam a barra do navegador de branco pelo `theme-color`. O manifesto muda junto com o `/portal`, numa fase seguinte.
- **Google Fonts** já é usado hoje no `__root.tsx`. Com `swap`, a fonte de reserva aparece primeiro e o texto nunca fica invisível.

## O que fica para quem constrói

- Espaçamentos finos, ícones (`lucide-react`, que já é usado), sombras e o texto exato dos estados vazios, desde que siga os tokens.
- Scroll-spy por `IntersectionObserver` ou por `scroll` com `requestAnimationFrame` (a regra pura de "qual seção está ativa" é testada à parte).
- Como mostrar o "Desfazer" (ação do `toast` do sonner é o esperado).
- A prévia de cor no CardapioConfig.
- Se o `Contador` mostra o campo numérico sempre ou só ao tocar no número, desde que digitar continue possível.
