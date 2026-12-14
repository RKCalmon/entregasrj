# Bloco 3: estrutura do pedido

Data: 2026-12-14 · Branch: a criar a partir do resultado do Bloco 2 já juntado · Status: rascunho para o Ryan aprovar

## Por que

Hoje um item do pedido é só "produto × quantidade × preço". Isso não dá conta do que as lojas vendem:

- **A Mazoli não consegue vender "Monte sua massa".** Não há como escolher massa, até 6 acompanhamentos, molho e parmesão, com acréscimo nos especiais.
- **Pizza meio a meio não existe.** Cada sabor e cada tamanho viram um produto (~40 linhas), e a borda aparece como se fosse pizza.
- **Combo não existe.** "Transformar em trio" é um item solto, e o refrigerante entra sem sabor.
- **O carrinho junta tudo por produto** (`carrinho-pedido.ts`). Duas massas diferentes viram uma linha só.
- **O adicional perde o vínculo** com o produto principal quando o pedido vira venda (`vincular_pedido_app`).
- **Não há observação por item** ("sem cebola"). A única coluna é `venda_itens.observacoes`, usada para "(sem gelo)".
- **O depósito não vende caixa ou engradado.** Quem quer 24 cervejas soma sozinho, e o preço da caixa não existe.
- **A cozinha não recebe nada impresso.** Só existe o cupom com preço.
- **O preço do pedido do app é conferido de um jeito frágil**: `conferirItensPedido` só aceita um preço igual a `preco_venda` ou `preco_loja`.

O levantamento está em `.superpowers/notas/bloco3-levantamento.md`. A receita da Mazoli está em `docs/superpowers/specs/2026-12-14-bloco3-insumos.md`.

## Decisões do Ryan (14/12/2026, valem como estão)

1. Restaurante: comanda impressa separada, só para a cozinha (itens e escolhas, sem preço).
2. Pizza meio a meio: cada loja escolhe a regra (o sabor mais caro ou a média). Padrão: o mais caro.
3. Caixa/engradado: tem preço próprio e tira N unidades do estoque.
4. Casco: fica FORA. Sem depósito de casco e sem pergunta no carrinho.
5. Monte sua massa: base R$ 29,90; 1 massa; até 6 acompanhamentos, com os especiais (camarão +7, tiras de carne +7, frango desfiado +3) contando dentro dos 6; sem repetir; 1 molho; parmesão sim/não.

## Objetivos

1. **Um motor só de grupos de opções**, por loja, montado pelo dono (o modelo do iFood):
   - grupo obrigatório ou opcional, com mínimo e máximo;
   - opção com acréscimo, que pode mudar conforme outra escolha (borda mais cara na pizza grande);
   - grupo que só aparece depois de outra escolha (o sabor do refri só aparece se escolheu "trio");
   - grupo de sabores, para meio a meio, com a regra da loja.

   Ele serve para Monte sua massa, pizza (tamanho, borda e meio a meio) e combos.
2. **Observação por item**, escrita pelo cliente ou pela equipe.
3. **O carrinho aceita o mesmo produto com escolhas diferentes** em linhas separadas.
4. **O preço é do banco.** O servidor recalcula o preço a partir das opções guardadas e ignora o preço do navegador. Limites, mínimo, máximo e "sem repetir" são conferidos no banco.
5. **As escolhas ficam guardadas no item da venda** como um retrato, e o acréscimo entra no `preco_unitario`. Todas as somas do Bloco 2 continuam iguais.
   - O retrato sobrevive à correção, à reabertura ("Voltar") e ao cancelamento.
   - O pedido do app guarda as escolhas, e `vincular_pedido_app` as leva para a venda.
6. **Comanda da cozinha impressa**, com os estilos térmicos de sempre e sem preço.
7. **As escolhas aparecem em todo lugar que mostra o item:** cupom, PDF/WhatsApp, entregador, pedidos pendentes da equipe, aviso de pedido novo, "meus pedidos", rastreio e NFC-e.
8. **Caixa/engradado:** um produto pode ser vendido por embalagem, com preço próprio, e a venda baixa N unidades do estoque.
9. **Tela do dono** para montar grupos, opções e embalagens. Funcional; o visual é do Bloco 4.

## Não-objetivos

- **Casco** (decisão 4).
- **Ficha técnica / estoque por ingrediente** (quantos gramas de camarão saem por prato). A opção só baixa estoque quando o dono liga ela a um produto (por exemplo, a lata de refri do trio).
- **Kit fixo** (kit churrasco: componentes sem escolha que baixam estoque cada um). Fica como produto comum.
- **Trocar os adicionais por subcategoria do `/$slug`** pelo motor novo. Eles continuam como hoje; migrar é uma decisão para depois.
- **Comanda de cancelamento para a cozinha.** Se a equipe diminui ou tira um item já enviado, a tela avisa "Avise a cozinha".
- **Visual novo, busca, "repetir último pedido"** (Bloco 4).
- **Relatório "quanto vendeu de cada opção".** Dá para tirar do retrato depois.

## Anti-objetivos (seria falha mesmo funcionando)

- **Deixar o balcão mais lento.** Produto sem grupo continua um clique. Produto com grupo abre a escolha uma vez.
- **Confiar no preço do navegador**, em qualquer caminho (balcão, app, link, correção).
- **Mudar uma venda antiga quando o dono edita uma opção.** O retrato é congelado.
- **Perder as escolhas** na correção, no "Voltar" ou no cancelamento.
- **Quebrar uma soma do Bloco 2** (`subtotal` gerado, `caixa_resumo`, `calcularTotaisVenda`).
- **Mostrar preço na comanda da cozinha.**

## Abordagens consideradas

| | Abordagem | Troca |
|---|---|---|
| A | Cada opção vira um produto, estendendo os adicionais por subcategoria | Reaproveita o que existe e o estoque. Mas o cardápio se enche de "produtos" que não são vendidos sozinhos, e não há mínimo, máximo, condição nem regra de meio a meio. A conferência de preço continua frágil. |
| **B (escolhida)** | **Tabelas próprias de grupos e opções por loja; o item da venda guarda um retrato `jsonb` das escolhas; uma função SQL única calcula o preço e confere as regras** | Um lugar só para a regra, usado pelo balcão, pelo app e pela correção. O item continua uma linha só, então correção, reabertura, cancelamento, `vincular_pedido_app` e `cliente_historico` levam as escolhas sem join novo. Relatório por opção fica mais difícil (lê o `jsonb`). |
| C | O mesmo motor, mas as escolhas numa tabela filha `venda_item_opcoes` | Consulta por opção fica fácil. Mas toda tela que lê itens precisa de join, a correção do Bloco 2 (que regrava os itens) precisa copiar as filhas, e há mais uma tabela com RLS, gatilhos e tempo real. |

## Desenho

### 1. Modelo de dados

Todas as tabelas novas têm `deposito_id`, `ENABLE ROW LEVEL SECURITY`, `tg_auditoria`, `tg_mesmo_deposito` nas chaves para outra tabela da loja, `tg_catalogo_aviso` (o cardápio público recarrega) e entram na publicação `supabase_realtime`.

**`opcao_grupos`**: o grupo, reaproveitável em vários produtos.
- `id`, `deposito_id`, `nome` ("Acompanhamentos"), `instrucao` (texto curto opcional, "Escolha até 6").
- `tipo text CHECK (tipo IN ('comum','sabores')) DEFAULT 'comum'`. `sabores` é o grupo do meio a meio.
- `minimo int NOT NULL DEFAULT 0 CHECK (minimo >= 0)`, `maximo int NOT NULL DEFAULT 1 CHECK (maximo >= 1 AND maximo >= minimo)`.
- `permite_repetir boolean NOT NULL DEFAULT false`. No grupo `sabores` é sempre falso (CHECK).
- `ativo boolean NOT NULL DEFAULT true`, `created_at`, `updated_at`.

**`opcoes`**: as opções do grupo.
- `id`, `deposito_id`, `grupo_id` (cascade), `nome`, `ordem int`, `ativo boolean` (o dono pausa "Camarão" quando acaba).
- `acrescimo numeric(12,2) NOT NULL DEFAULT 0 CHECK (acrescimo >= 0)`.
- `produto_id uuid NULL`: quando preenchido, a venda baixa 1 unidade desse produto por opção escolhida (a lata do trio). Mesmo depósito.

**`opcao_precos`**: acréscimo que muda conforme outra escolha.
- `opcao_id` (cascade), `quando_opcao_id` (cascade), `acrescimo numeric(12,2) >= 0`, `deposito_id`; chave `(opcao_id, quando_opcao_id)`.
- Exemplo: "Borda catupiry" custa 8,90 quando "Pequena", 11,90 quando "Média", 14,90 quando "Grande".
- Um gatilho garante que todas as `quando_opcao_id` de uma opção são do mesmo grupo, e que esse grupo é outro.

**`produto_opcao_grupos`**: liga o grupo ao produto.
- `produto_id` (cascade), `grupo_id` (cascade), `ordem int`, `deposito_id`; chave `(produto_id, grupo_id)`.
- `depende_opcao_id uuid NULL`: o grupo só vale se essa opção foi escolhida. Um gatilho confere que a opção é de outro grupo ligado ao mesmo produto.
- Um produto tem no máximo um grupo `sabores`.

**`produto_embalagens`**: caixa, engradado, fardo, pack.
- `id`, `deposito_id`, `produto_id` (cascade), `nome` ("Engradado 24"), `unidades int NOT NULL CHECK (unidades >= 2)`.
- `preco numeric(12,2) NOT NULL CHECK (preco > 0)`, `preco_loja numeric(12,2) NULL CHECK (preco_loja IS NULL OR preco_loja > 0)`, com a mesma regra da tag: modo `loja` usa `preco_loja` quando existe.
- `ativo`, `ordem`.

**Colunas novas:**
- `venda_itens`:
  - `escolhas jsonb NULL`: o retrato (formato abaixo);
  - `embalagem_id uuid NULL REFERENCES produto_embalagens ON DELETE SET NULL`;
  - `unidades_estoque numeric(12,3) NOT NULL DEFAULT 1 CHECK (unidades_estoque > 0)`: retrato de quantas unidades do produto cada item tira;
  - `cozinha_qtd numeric NOT NULL DEFAULT 0`: quanto deste item já foi para a cozinha;
  - `observacoes` continua e vira a observação do item (até 140 letras nas funções novas).
- `empresa_config`: `regra_sabores text NOT NULL DEFAULT 'maior' CHECK (regra_sabores IN ('maior','media'))` e `comanda_cozinha boolean NOT NULL DEFAULT false`.
- `categorias.imprime_cozinha boolean NOT NULL DEFAULT false`: quais categorias vão para a comanda da cozinha (pizza sim, cerveja não).

**Retrato (`venda_itens.escolhas` e cada item de `pedidos_app.itens`)**, versão 1, montado só pelo banco:

```json
{
  "v": 1,
  "preco_base": 29.90,
  "embalagem": null,
  "regra_sabores": null,
  "grupos": [
    { "grupo_id": "…", "nome": "Acompanhamentos", "tipo": "comum", "valor": 10.00,
      "opcoes": [ { "opcao_id": "…", "nome": "Camarão", "quantidade": 1, "acrescimo": 7.00, "produto_id": null } ] }
  ],
  "acrescimo": 10.00
}
```

- `embalagem`, quando há: `{ "id", "nome", "unidades" }`.
- A ordem dos grupos e das opções segue `ordem` e depois o nome. Assim, duas escolhas iguais dão o mesmo `jsonb`, e o banco junta as linhas iguais.
- Um produto sem grupo e sem embalagem grava `escolhas = NULL`. É o caso de hoje, sem mudança.

**RLS e grants (regras do AGENTS.md):**
- Nas cinco tabelas novas: `"Equipe lê a loja ativa"` FOR SELECT (`deposito_id = deposito_ativo(auth.uid())` e `sou_equipe()`), e `"Gerente edita a loja ativa"` FOR INSERT, UPDATE e DELETE com `sou_gerente()` e a loja ativa. Nenhuma política só de loja, nenhuma para cliente.
- `REVOKE ALL ... FROM PUBLIC, anon, authenticated`; `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated`; `GRANT ALL ... TO service_role`.
- O cliente e o visitante leem grupos e embalagens só pelo servidor (`listarPortalPedidoDados`, as funções do link) e por `cardapio_publico`, que já são o caminho do catálogo deles.
- As colunas novas de `venda_itens` seguem o Bloco 2: a equipe só lê; só funções gravam.
- Funções novas: `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, depois `GRANT EXECUTE` só para quem chama, e entrada em `_auth_ok`/`_anon_ok` de `tests/acessos.sql`.

### 2. Regras de preço

Uma função SQL só, `item_preco_calcular`, decide preço, retrato e baixa de estoque. Ela é chamada pelo balcão (`venda_item_adicionar`), pelo servidor no pedido do app e na correção autorizada.

**Entrada:** produto, modo de preço da tag (`deposito` ou `loja`), embalagem (opcional) e as escolhas `[{ "opcao_id": "…", "quantidade": 1 }]`. Preço nenhum vem de fora.

**Conta, em centavos com arredondamento meio-para-cima (igual ao Bloco 2):**

1. **Base:** com embalagem, o preço da embalagem no modo; sem embalagem, o preço do produto no modo (`preco_loja` quando o modo é `loja` e ele é > 0; senão `preco_venda`).
2. **Acréscimo de cada opção:** o de `opcao_precos` cuja `quando_opcao_id` foi escolhida; sem linha, o `acrescimo` da opção.
3. **Grupo comum:** soma de acréscimo × quantidade.
4. **Grupo sabores**, com N sabores escolhidos:
   - regra `maior`: o maior acréscimo entre os sabores;
   - regra `media`: `round(soma / N, 2)`.
5. **Preço unitário** = base + soma dos grupos. Se der ≤ 0: `Preço do item inválido.`

**Conferências** (cada uma com sua mensagem):
- Opção de outra loja, inativa ou de grupo não ligado ao produto → `<Opção> não está disponível.`
- Grupo obrigatório sem escolha → `<Grupo>: escolha 1.` (máximo 1) ou `<Grupo>: escolha pelo menos N.`
- Passou do máximo → `<Grupo>: escolha até N.` A quantidade das opções conta no total.
- Repetição num grupo sem `permite_repetir` (opção duas vezes ou quantidade > 1) → `<Grupo>: não pode repetir <Opção>.`
- Escolha num grupo condicional cuja condição não foi escolhida → `<Grupo> não vale para esta escolha.` O mínimo de um grupo desligado não conta.
- Embalagem de outro produto ou inativa → `Embalagem não encontrada para este produto.`
- Observação com mais de 140 letras → `Observação muito longa (máximo 140 letras).`

**Exemplo 1: Monte sua massa** (base 29,90; Acompanhamentos com mínimo 0, máximo 6, sem repetir):

| Escolha | Acréscimo |
|---|---|
| Massa: Penne | 0,00 |
| Acompanhamentos: Alho, Bacon, Milho, Tomate | 0,00 |
| Acompanhamentos: Camarão | 7,00 |
| Acompanhamentos: Frango desfiado | 3,00 |
| Molho: Sugo | 0,00 |
| Parmesão: Sim | 0,00 |
| **Preço unitário** | **29,90 + 7 + 3 = 39,90** |

- 2 dessas massas iguais: uma linha, `quantidade = 2`, subtotal 79,80.
- A mesma massa com Fusilli: outra linha.
- Um 7º acompanhamento → `Acompanhamentos: escolha até 6.`
- Camarão duas vezes → `Acompanhamentos: não pode repetir Camarão.`
- Sem massa → `Massa: escolha 1.`

**Exemplo 2: Pizza meio a meio.** O produto "Pizza" tem preço 0. Os grupos são:
- Tamanho (1 obrigatório): Pequena, Média, Grande;
- Sabores (`sabores`, mínimo 1, máximo 2), com preço por tamanho em `opcao_precos`:
  - Camarão com catupiry: 48,90 / 54,90 / 62,90;
  - Presunto: 34,90 / 40,90 / 46,90;
- Borda (opcional, máximo 1): Catupiry, a 8,90 / 11,90 / 14,90.

Pizza Grande, ½ Camarão com catupiry e ½ Presunto, com borda Catupiry:

| Regra da loja | Sabores | Borda | Preço unitário |
|---|---|---|---|
| `maior` (padrão) | max(62,90; 46,90) = 62,90 | 14,90 | **77,80** |
| `media` | (62,90 + 46,90) / 2 = 54,90 | 14,90 | **69,80** |

- Inteira de Presunto Média, sem borda: 40,90 nas duas regras.
- Arredondamento da média: sabores de 40,95 e 33,90 → 74,85 / 2 = 37,425 → **37,43**.
- O mesmo sabor duas vezes → `Sabores: não pode repetir Presunto.` Inteira é 1 sabor.
- A regra fica no retrato (`regra_sabores`). Mudar a regra depois não muda venda antiga.

**Exemplo 3: Combo.** Hambúrguer 27,90; "Transformar em trio?" (opcional, máximo 1): Sim +13,00; "Sabor do refri" (obrigatório, máximo 1, só se escolheu o trio): Coca-Cola lata, ligada ao produto Coca lata.
- Com trio e Coca: 40,90. A venda baixa 1 hambúrguer e 1 Coca lata.
- Sem trio: 27,90, e o grupo do refri não aparece.
- Refri escolhido sem trio → `Sabor do refri não vale para esta escolha.`

**Exemplo 4: Engradado.** Brahma 600 ml a 7,99, estoque 48 unidades; embalagem "Engradado 24" a 179,90.
- 2 engradados: uma linha com `preco_unitario = 179,90`, `quantidade = 2`, `unidades_estoque = 24`, subtotal 359,80. O estoque cai 48 e fica em 0.
- Na mesma venda, 3 unidades soltas: outra linha a 7,99.
- Cancelar devolve as 48 + 3 unidades.

### 3. Estoque

- **A baixa sai do retrato, nunca da tabela atual.** O produto do item sai em `quantidade × unidades_estoque`; cada opção ligada a produto sai em `quantidade do item × quantidade da opção`.
- Uma função interna só, `venda_baixas_estoque(venda)`, devolve `(produto_id, quantidade)` somados. O `venda_lancar` (baixa) e o `venda_estornar` (devolução) do Bloco 2 passam a usá-la. Assim, mudar o tamanho da embalagem depois não deixa o estorno errado.
- O aviso `estoque do sistema: N` do Bloco 2 passa a contar em unidades.
- O "pausar sem estoque" do app continua olhando o produto. Engradado não pede checagem extra (estoque negativo continua permitido, como no Bloco 2).

### 4. Pedido do app e link

- **Catálogo:** `listarPortalPedidoDados`, as funções do link (`pedido-convidado.*`) e `cardapio_publico` passam a devolver, por produto, os grupos ligados (com opções ativas, preços por outra escolha e condição) e as embalagens ativas. Os dados vêm de uma função interna só, `catalogo_opcoes(loja)`.
- **Carrinho** (`carrinho-pedido.ts`): a chave da linha passa a ser produto + modo de preço + embalagem + escolhas (ordenadas) + observação. O carrinho antigo no `localStorage` (chave = produto) é lido e convertido sem perder nada.
- **Envio:** o navegador manda, por item, `produto_id`, `quantidade`, `modo_preco`, `embalagem_id`, `escolhas` (só ids e quantidades), `observacao` e o `preco` que mostrou.
- **No servidor**, `conferirItensPedido` chama `item_preco_calcular` (pelo `supabaseAdmin`):
  - preço diferente do que o cliente viu → `<Produto>: o preço mudou, revise o carrinho.`, como hoje;
  - o item gravado em `pedidos_app.itens` leva o retrato, `embalagem_id`, `unidades_estoque` e `observacao`, com o preço do banco;
  - carrinho antigo sem `modo_preco`: aceita o preço que bater com um dos dois modos, como hoje.
- **`vincular_pedido_app`** (já `SECURITY DEFINER` pelo Bloco 2): grava em `venda_itens` o retrato, a embalagem, as unidades e a observação do pedido. O preço é o do pedido, já calculado pelo servidor. O "(sem gelo)" antigo continua.

### 5. Balcão, mesa e entrega da equipe

- `venda_item_adicionar` ganha `_escolhas`, `_embalagem` e `_observacao`, com padrão nulo. A assinatura antiga sai com `DROP FUNCTION IF EXISTS`.
  - Produto com grupo obrigatório chamado sem escolhas → `Escolha as opções de <Produto>.`
  - Junta na linha existente só quando produto, preço, embalagem, retrato e observação são iguais, e a linha ainda não foi para a cozinha (`cozinha_qtd = 0`). Senão, cria linha nova.
- `venda_item_observacao(item, texto)`: muda a observação de um item de venda aberta.
- **Tela da venda:** produto sem grupo e sem embalagem continua com um clique. Produto com grupo ou embalagem abre a mesma folha de escolhas do cliente (componente compartilhado), com o preço ao vivo. O preço da tela é só prévia; vale o que o banco devolve.

### 6. Correção, reabertura e cancelamento (Bloco 2)

- **"Voltar"** (`venda_reabrir_direto`) e **cancelar** (`cancelar_venda`) não apagam itens. O retrato fica onde está, e o estorno de estoque usa `venda_baixas_estoque`.
- **Correção autorizada** (`caixa_corrigir_autorizado`, ação `editar` de venda), que regrava os itens:
  - um item com `item_id` de uma linha existente copia o retrato, a embalagem e as unidades dessa linha, no banco. O que o navegador mandar de escolhas para ela é ignorado;
  - um item novo passa por `item_preco_calcular`;
  - o preço unitário editado pelo gerente continua valendo (regra do Bloco 2).
- Teste obrigatório: uma venda com massa, pizza e engradado passa por finalizar, "Voltar", finalizar, correção e cancelamento. Depois, o retrato é o mesmo e o estoque volta ao número inicial.

### 7. Comanda da cozinha

- Vale para a loja com `empresa_config.comanda_cozinha = true`. Entram só os itens de categorias com `imprime_cozinha`.
- **Conteúdo:**
  - "COZINHA", a origem (Mesa 5 / Entrega #123 / Balcão #45), a hora e quem lançou;
  - por item: `2x Monte sua massa`, as escolhas recuadas (`Massa: Penne`, `+ Camarão`, `1/2 Calabresa / 1/2 Presunto`) e `OBS: sem cebola` em destaque;
  - **nenhum preço.**
- **Só o que falta:** a comanda leva cada item com `quantidade − cozinha_qtd > 0`, nessa diferença. Depois de mandar imprimir, `venda_itens_cozinha_marcar(venda, itens)` grava `cozinha_qtd = quantidade`. A marcação é feita no início da impressão, porque o Edge pode nunca disparar o `afterprint`.
- **Quando imprime:**
  - botão "Enviar para a cozinha" na tela da venda e da comanda;
  - automático ao aceitar um pedido do app (depois que a venda aparece) e ao finalizar balcão ou entrega com item ainda não enviado;
  - "Reimprimir comanda" imprime tudo de novo, sem marcar.
- **Impressão:** pelo iframe oculto na mesma aba, depois que a tela pintou. Usa os estilos térmicos compartilhados e a identidade de `ThermalIdentity`/`thermalPrint` (regra de impressão do AGENTS.md).
- Diminuir ou tirar um item já enviado mostra "Avise a cozinha". Não existe comanda de cancelamento neste bloco.

### 8. Onde as escolhas aparecem

Um helper TS só, `linhasDasEscolhas(retrato, observacao)`, devolve as linhas de texto. Todas as telas o usam:

| Onde | Arquivo | O que muda |
|---|---|---|
| Cupom / PDF / WhatsApp | `ReciboDialog.tsx`, `thermalPrint.ts`, `receiptPdf.ts`, `receipt-whatsapp.shared.ts` | Escolhas recuadas abaixo do item; o preço é só o `preco_unitario`, já com acréscimo |
| Tela da venda / comanda | `VendaEditor.tsx`, `comandas.tsx` | Escolhas e observação abaixo do item; botão de observação |
| Pedidos pendentes da equipe | `PedidosAppPendentes.tsx`, `pedidos-app-pendentes.ts`, `NovoPedidoAppNotifier.tsx` | Escolhas abaixo do item |
| Entregador | `EntregadorNotifier.tsx`, `portal.entregas.tsx`, `entregador_minhas_entregas` (se devolve itens) | Escolhas abaixo do item |
| Meus pedidos | `cliente_historico` (SQL), `meus-pedidos.ts`, `portal.pedidos.tsx` | `cliente_historico` devolve `escolhas`; a tela mostra |
| Rastreio | `tracking.functions.ts` | Só se mostra itens hoje |
| NFC-e | `nfce.functions.ts` | `xProd` = descrição + embalagem + escolhas, cortado em 120 caracteres; `vUnCom` = `preco_unitario` (acréscimo dentro do item) |

### 9. Tela do dono

- **Nova rota `/opcoes` ("Opções do cardápio")**, só gerente:
  - lista de grupos;
  - editar um grupo: nome, instrução, tipo, mínimo, máximo, repetir, opções com acréscimo e ordem, pausar opção, ligar opção a produto;
  - "Preço muda conforme…": escolher o grupo (Tamanho) e preencher a grade de preços por opção.
- **No formulário do produto:**
  - seção "Grupos de opções": ligar grupos, ordenar e escolher "só aparece se…";
  - seção "Embalagens": nome, unidades e preço.
- **Configurações:** "Pizza meio a meio cobra" (o sabor mais caro / a média) e "Imprimir comanda da cozinha".
- **Categorias:** "Vai para a cozinha".
- **Mazoli:** o Monte sua massa entra só como dado de teste (`tests/pedido-opcoes.sql` e `scripts/db-local/seed-bloco3.sql`). Na loja de verdade, o dono monta pela tela.

### 10. Testes

- **SQL (`tests/pedido-opcoes.sql`):**
  - os exemplos 1 a 4, com as mensagens de recusa;
  - isolamento entre lojas;
  - cliente e anon sem acesso às tabelas;
  - o caminho completo pelo Bloco 2, com o retrato e o estoque;
  - `vincular_pedido_app` levando as escolhas;
  - a marcação da cozinha.
- **`bun test`:** a chave do carrinho, a conversão do carrinho antigo, a prévia de preço com os mesmos exemplos do SQL, `linhasDasEscolhas`, a comanda da cozinha (sem nenhum "R$") e o `xProd` da NFC-e.
- **Matriz de acesso:** as funções novas entram em `_auth_ok`; `catalogo_opcoes` e `item_preco_calcular` ficam só com `service_role`.
- **Roteiro local:** a Mazoli (massa, pizza nas duas regras, combo) e o depósito (engradado e unidade) do pedido ao fechamento.

## Riscos

1. **A prévia do navegador diverge do banco.** O cliente vê um preço e o servidor calcula outro. Mitigação: os mesmos exemplos fixados no `bun test` e no SQL; se divergir, a tela recebe "o preço mudou" e mostra o preço do banco, nunca cobra calado.
2. **O Bloco 2 muda antes de juntar.** As funções `venda_item_adicionar`, `venda_lancar`, `venda_estornar`, `caixa_corrigir_autorizado` e `vincular_pedido_app` são recriadas aqui. Se o Bloco 2 mudar o corpo delas, o Bloco 3 precisa recriar a partir da versão final. Mitigação: a Task 1 do plano compara as definições no banco local com as que o plano assume.
3. **Retrato e juntar linhas.** Duas escolhas iguais só juntam se o `jsonb` for idêntico. A ordem é fixada no banco, e há teste.
4. **Pedido antigo e carrinho antigo** (sem `escolhas` e sem `modo_preco`) precisam continuar funcionando. Há teste para os dois.
5. **NFC-e:** descrição longa e engradado (unidade comercial "CX" × 1 ou "UN" × 24) podem ser recusados pela SEFAZ ou pelo contador. Fica como pergunta.
6. **Impressora da cozinha:** a loja pode ter uma impressora só. A comanda sai na mesma impressora do cupom; separar impressoras depende do navegador e fica para depois.
7. **Tamanho do cardápio público:** grupos e opções aumentam o JSON de `cardapio_publico`. A Mazoli tem ~15 grupos; aceitável, mas a Task 1 do plano mede.
8. **Migrações:** começam na `0066` (o Bloco 4 reservou a `0065`). Se a numeração mudar, renumerar antes de aplicar.

## Perguntas abertas (só o Ryan responde)

1. **Pizza:** um produto "Pizza" com os sabores como opção (o recomendado aqui), ou manter um produto por sabor que abre a mesma montagem? Isso muda como o cardápio mostra as pizzas.
2. **Meio a meio com 3 sabores:** a Mazoli faz? O motor aceita máximo 3 ou 4, com a mesma regra (o mais caro ou a média).
3. **NFC-e do engradado:** sai como 1 "CX" com a descrição "Engradado 24", ou como 24 "UN"? É pergunta para o contador. Até a resposta, o plano usa 1 "CX".
4. **Adicionais por subcategoria do `/$slug`:** migrar para grupos no Bloco 4, ou manter os dois jeitos?

## Decisões minhas para o Ryan aprovar

- Escolhas como retrato `jsonb` no item, não em tabela filha (abordagem B).
- Só gerente, diretor e Master montam grupos, opções e embalagens.
- A comanda da cozinha sai sozinha ao aceitar pedido do app e ao finalizar balcão ou entrega. Na mesa, só pelo botão "Enviar para a cozinha".
- A opção só baixa estoque quando o dono a liga a um produto. Não há ficha técnica.
- A observação do item usa a coluna `observacoes` que já existe, com até 140 letras.
- O pedido do app passa a mandar o modo de preço da tag. O servidor calcula o preço e recusa se ele for diferente do que o cliente viu.
