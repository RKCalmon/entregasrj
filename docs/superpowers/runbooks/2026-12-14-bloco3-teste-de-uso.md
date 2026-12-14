# Bloco 3 — roteiro de uso real no banco local (2026-12-14)

Um dia de loja com o pedido estruturado (opções, meio a meio, trio, embalagens e comanda da
cozinha) foi feito pelas telas do app. O app rodou no servidor de desenvolvimento em
`http://localhost:5181` e `http://127.0.0.1:5181`, com o `.env.local` deste worktree, contra o
Supabase local (`scripts/db-local`, API em `127.0.0.1:54421`). Nada tocou o Lovable Cloud.
Nenhuma NFC-e foi emitida.

## Como entrar sem digitar senha

Ninguém digitou senha, nem a do seed. Cada pessoa entrou assim:

1. Um script fora do repositório (`sessao-local.mjs`) leu a chave de serviço do `.env.local` e
   recusou qualquer URL que não fosse o banco local na porta 54421. Depois pediu ao Auth local
   um link mágico (`generate_link`) e o trocou por uma sessão (`verify`).
2. No console da página foi gravado só o `refresh_token` na chave `sb-127-auth-token` do
   `localStorage`. O supabase-js renova a sessão ao carregar a página. O `refresh_token` só
   vale uma vez, então cada troca de pessoa pediu um novo.
3. Cada origem tem o seu `localStorage`. Por isso:
   - caixa1 ficou em `localhost:5181`;
   - gerente1, clienteA e entregador1 se revezaram em `127.0.0.1:5181`.

O script não entra no repositório, porque usa a chave de serviço.

**Senha do gerente.** O diálogo "Autorização do gerente" pede a senha de quem autoriza, e a
senha não pode ser digitada. Nos passos 5 e 7 o token foi gravado pela própria
`gravarAutorizacao` (`src/lib/autorizacao.server.ts`), com o cliente de serviço e sem conferir
senha. Depois foi chamada a mesma RPC que o servidor chama:

- `cancelar_venda`, como caixa1;
- `caixa_corrigir_autorizado`, com a chave de serviço, como faz `applyCashCorrection`.

Esses passos estão marcados "via RPC".

## Dados de teste: `scripts/db-local/roteiro-bloco3.sql`

Rodar depois do `reset.sh`, que já carrega `seed-bloco3.sql`:

```bash
docker exec -i supabase_db_entregas-b3 psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/db-local/roteiro-bloco3.sql
```

O script faz duas coisas:

- fecha a sessão de caixa f1 do seed pela `fechar_caixa`, como admin1, com o contado igual ao
  esperado. Assim caixa1 abre o caixa do dia pela tela (abertura R$ 100,00);
- lista o estoque de partida dos produtos do Bloco 3.

## Roteiro e resultado

| # | Passo | Resultado | Capturas |
|---|-------|-----------|----------|
| 1 | gerente1 em `/opcoes` cria o grupo "Teste" com duas opções (A +2,00 e B) e preço por tamanho (A Grande 5,00; B Pequena 1,00). Liga ao Hambúrguer com "só aparece se… Transformar em trio?: Sim" e desliga. Tentar desligar "Transformar em trio?" é recusado: "Antes, mude o 'só aparece se…' de Sabor do refri, que depende deste grupo." Cria a embalagem "Fardo 12" (12 un, R$ 60,00) na Coca lata. caixa1 não vê o link; pela URL recebe "Você não tem permissão para isso." | ok | t11-01, 01b, 01c, 01d, 01e, 01f |
| 2 | clienteA em `/pedidos/loja-um` monta: massa 1 (39,90) com "sem cebola", massa com Fusilli, pizza Grande meio a meio com borda (77,80) e hambúrguer trio com Coca (40,90). O carrinho tem 4 linhas e R$ 198,50. Envia por PIX. | ok | t11-02a … 02f |
| 2b | `/loja-um` (cardápio público): a pizza Grande meio a meio com borda entra no carrinho com as escolhas e R$ 69,80 (regra média já ligada) | ok | t11-02g |
| 3 | caixa1: o aviso do pedido e os pendentes mostram as escolhas. Atender → entrega #3 com o mesmo total (198,50). A comanda sai sozinha ao criar: sem preço, com `OBS: sem cebola`, e o refri só como opção do trio. | ok | t11-03a … 03d |
| 4 | gerente1 muda para "a média dos sabores". A nova pizza no balcão (#4) sai por 69,80 (`regra media`). A pizza do passo 2 fica em 77,80 (`regra maior`). | ok | t11-04a … 04c |
| 5 | Balcão #5: 2 Engradado 24 + 3 soltas = R$ 383,77. O estoque vai de 48 para −3 ao finalizar, volta a 48 no Voltar e vai a −3 de novo ao refinalizar. Cancelar pede o gerente; o cancelamento foi feito via RPC (`cancelar_venda` com token de gerente1) e o estoque voltou a 48. | ok (cancelamento via RPC) | t11-05a … 05d |
| 6 | Mesa 5 (#6): uma massa e a Coca. "Enviar para a cozinha" imprime só a massa. A segunda massa igual vira outra linha e a segunda comanda tem só `1x`. Diminuir a primeira avisa "Avise a cozinha". "Reimprimir comanda" funciona. | ok | t11-06a, 06b |
| 7 | Correção autorizada da #3, pizza 1 → 2 (via RPC `caixa_corrigir_autorizado`). Total 276,30. As `escolhas` das 4 linhas ficaram iguais (md5), e o cupom mostra "Pizza 2 R$ 155,60" com as escolhas. | ok (via RPC) | t11-07 |
| 8 | clienteA em "Meus pedidos" vê o pedido #3 com todas as escolhas, a OBS e "2x Pizza". entregador1 em `/portal/entregas`, em "VER PEDIDO", vê as mesmas escolhas, aceita, inicia e entrega. | ok | t11-08a, 08b |
| 9 | caixa1 fecha o caixa contando R$ 209,29, sem diferença. | ok | t11-09a … 09d |

Itens também conferidos:

- **NFC-e:** não tem prévia na tela. A descrição fiscal foi calculada com `descricaoFiscal`
  (a mesma que `itemFiscal` usa) sobre as linhas reais, sem emitir:
  - o engradado sai como `Brahma 600 ml, Engradado 24`, com `uCom CX`;
  - a pizza sai como `Pizza, Tamanho: Grande, 1/2 Camarão com catupiry / 1/2 Presunto, Borda: Catupiry`;
  - o trio sai como `Hambúrguer, Transformar em trio?: Sim, Sabor do refri: Coca-Cola lata`;
  - as massas são cortadas em 120 caracteres.

## Os números nas três telas

O total das vendas é a soma de `quantidade × preco_unitario` das linhas, mais a taxa de
serviço. A venda #5 foi cancelada e não entra.

| Venda | Itens (Σ qtd × preço) | Serviço | Total | Forma |
|-------|----------------------|---------|-------|-------|
| #3 | 276,30 | 0,00 | 276,30 | PIX |
| #4 | 69,80 | 0,00 | 69,80 | Dinheiro |
| #6 | 35,90 | 3,59 | 39,49 | Dinheiro |
| **Total** | **382,00** | **3,59** | **385,59** | |

| Onde | Dinheiro | PIX | Serviço | Total de vendas | Esperado na gaveta |
|------|----------|-----|---------|-----------------|--------------------|
| Tela do caixa | 109,29 | 276,30 | 3,59 | 385,59 | 209,29 |
| Fechamento impresso | 109,29 | 276,30 | 3,59 | 385,59 | 209,29 (contado 209,29, diferença 0,00) |
| Relatórios → Caixas (caixa nº 2) | — | — | — | — | 209,29 (contado 209,29, diferença 0,00) |
| Relatórios → Vendas | 109,29 | 276,30 | 3,59 | 395,59 = 385,59 + a #2 fiado 10,00 do seed (caixa nº 1) | — |

## Falhas encontradas e corrigidas

1. **`/opcoes` a 375 px.** A tabela de preços forçava a largura, e os cartões passavam de 434
   px. A grade agora usa `grid-cols-1` e `minmax(0,1fr)`, e a tabela rola dentro do cartão.
   - Teste: `tests/bloco3-uso-real.test.ts`.
   - Commit: 78dac3b.
2. **Aviso de estoque contava linhas, não unidades.** Com 2 engradados e 3 soltas e estoque 48,
   a tela não avisava. Agora `unidadesNaVenda` (`src/lib/venda-otimista.ts`) soma
   quantidade × unidades da embalagem de todas as linhas do produto, como manda a spec §3.
   - Teste: `tests/bloco3-uso-real.test.ts`.
   - Commit: af6db53.

## Observações menores (não corrigidas)

- A comanda da cozinha não mostra "quem lançou" quando quem lança é da equipe (o nome do
  vendedor não volta pela RLS de `funcionarios`).
- Ao atender um pedido do app pago em PIX, a forma de pagamento da venda começa em Dinheiro.
- O trio aparece como "+ Sim" no cupom, na comanda, em "Meus pedidos" e na tela do
  entregador. A NFC-e usa "Transformar em trio?: Sim".
- O modal de pedido enviado mostra "R$ 0.00 · Total R$ 198.50", com ponto.
- No balcão, a Pizza aparece por R$ 0,00 na lista de produtos.
- Não foi achada entrada de correção (lápis) para venda de entrega na tela. O passo 7 foi por
  RPC.
- Depois da correção que aumentou a pizza, a venda finalizada mostra "Enviar para a cozinha"
  ativo, com 1 pizza pendente.
- A comanda reimpressa não diz que é reimpressão.
- A lista de produtos cobre o campo Desconto (já visto no Bloco 2).
- O logo sai quebrado no HTML impresso (caminho local da imagem).
- A ordem dos itens na comanda é diferente da ordem da venda.
- O pedido do app do seed, sem itens, reaparece em toda tela da equipe.
- Na NFC-e, a descrição das massas é cortada no meio da palavra ("Parme").
- No caixa, o cartão "Vendas em dinheiro" mostra 876,83 (bruto, com a #5 finalizada duas
  vezes), e "Estornos em dinheiro" mostra −767,54. O saldo fecha, mas o cartão confunde (Bloco
  2).

## Verificação final

- `scripts/db-local/test.sh` passou nos 12 arquivos, depois de um `reset.sh`. Ficaram de fora
  `cargos-defaults` e `entrega-avisos`, que dependem do ambiente, como nas tarefas anteriores.
- `concorrencia.sh`: "Todos os casos passaram."
- `bun test`: 730 pass, 0 fail.
- `bunx tsc --noEmit`: sem saída.
- `bun run build`: ok. Depois, `git checkout -- src/routeTree.gen.ts`.

Os testes SQL rodaram num banco recém-resetado. Rodar depois do roteiro falha, porque o
roteiro fecha o caixa f1 do seed.

## Capturas

Em `.superpowers/sdd/2026-12-14-bloco3-pedido/shots/`, com o prefixo `t11-`:

- passo 1: `01`, `01b` … `01f`;
- passo 2: `02a` … `02g`;
- passo 3: `03a` … `03d`;
- passo 4: `04a` … `04c`;
- passo 5: `05a` … `05d`;
- passo 6: `06a`, `06b`;
- passo 7: `07`;
- passo 8: `08a`, `08b`;
- passo 9: `09a` … `09d`.
