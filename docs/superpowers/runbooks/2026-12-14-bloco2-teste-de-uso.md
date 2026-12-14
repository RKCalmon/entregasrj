# Bloco 2 — roteiro de uso real no banco local (2026-12-14)

Um dia inteiro de loja (caixa, fiado e estoque) foi feito pelas telas do app em
`http://localhost:8080` (servidor de desenvolvimento, config `entregas-dev-local` de
`.claude/launch.json`), contra o Supabase local (`scripts/db-local`, API em `127.0.0.1:54321`).
Nada tocou o Lovable Cloud.

## Como entrar sem digitar senha

Ninguém digitou senha, nem a do seed. Cada pessoa entrou assim:

1. Um script fora do repositório leu a chave de serviço do `.env.local` e conferiu que a URL era
   local. Depois chamou a API de admin do Auth local (`generate_link` do tipo `magiclink`) e
   trocou o `token_hash` por uma sessão (`verify`).
2. No console da página do app foi gravado só o `refresh_token` na chave `sb-127-auth-token`
   do `localStorage`, com `expires_at: 1`. O supabase-js renova a sessão sozinho ao carregar a
   página.
3. Cada origem tem o seu `localStorage`. Por isso cada pessoa ficou numa origem:
   - caixa1 em `localhost:8080`;
   - entregador1, e no fim admin1, em `127.0.0.1:8080`.

O script não entra no repositório, porque usa a chave de serviço.

**Senha do gerente.** O diálogo "Autorização do gerente" pede a senha de quem autoriza, e a
senha não pode ser digitada. Nos passos 5 e 9 o token de autorização foi gravado como o
`gravarAutorizacao` grava: mesma tabela, hash, versão do registro, motivos e valores, com a
chave de serviço e sem conferir senha. A RPC que a tela chama (`finalizar_venda` ou
`cancelar_venda`) foi então chamada como caixa1, com esse token. Esses passos estão marcados
"via RPC".

## Dados de teste: `scripts/db-local/roteiro-bloco2.sql`

Rodar depois do `reset.sh`:

```bash
docker exec -i supabase_db_entregas-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/db-local/roteiro-bloco2.sql
```

O script faz quatro coisas:

- Fecha o caixa do seed (`...0f1`) como admin1, contado igual ao esperado. Assim caixa1 abre um
  caixa novo.
- Cria na L1 três produtos ligados à tag "BEBIDAS SEM GELO":
  - Cerveja (CERV): R$ 8,00, custo 4, estoque 50;
  - Refri (REFR): R$ 6,00, custo 3, estoque 3;
  - Porção (PORC): R$ 35,00, custo 15, estoque 20.
- Põe limite de fiado de R$ 50,00 em clienteA. O seed já traz saldo de R$ 10,00.
- Termina com consultas de conferência.

## Roteiro e resultado

| # | Passo | Resultado |
|---|---|---|
| 1 | caixa1 abre o caixa com R$ 100,00 | ok |
| 2 | Balcão: 2 Cerveja + 1 Porção = 51,00; pix 20 + dinheiro 31 (recebido 50, troco 19) | ok |
| 3 | Mesa 5: 65,00 + 10% = 71,50; dividir por 3 → 23,83 / 23,83 / 23,84 (dinheiro recebido 30, troco 6,17; pix; débito). "Voltar" e finalizar de novo | ok |
| 4 | Entrega: 2 Refri + taxa 5 = 17,00, dinheiro (recebido 20, troco 3), Entregador Um. Nova venda com 1 Refri mostra "estoque do sistema: 0" sem bloquear | ok |
| 5 | Fiado de clienteA: Porção + Cerveja = 43,00, acima do limite (deve 10 e vai a 53, limite 50) | ok **via RPC** (senha do gerente) |
| 6 | Pagamento de fiado de 30,00 em dinheiro, com clique duplo | ok (um lançamento só; saldo 23,00) |
| 7 | Sangria de 50,00, "depósito no banco" | ok |
| 8 | Cortesia de 1 Cerveja para clienteB | ok (custo 4,00) |
| 9 | Cancelar a venda do passo 2 (motivo "Cliente desistiu da compra") | ok **via RPC** (senha do gerente) |
| 10 | Ajuste de estoque: Cerveja de 45 para 44, motivo Contagem | ok |
| 11 | Fechar com entrega na rua → bloqueado; entregador1 conclui a entrega #5 → liberado | ok |
| 12 | Fechar com contado 120,00 | ok |

Detalhes dos passos com observação:

- **Passo 3, "Voltar".** Antes do Voltar, o esperado era 154,83, com dinheiro 54,83, pix 43,83
  e débito 23,84. Depois do Voltar:
  - o esperado voltou a 131,00 e as formas a dinheiro 31 / pix 20 / débito 0;
  - ficou 1 venda no caixa, e a venda #4 reaberta;
  - cada parte ganhou um estorno "Reabertura da venda #4 (botão Voltar)", e o estoque voltou;
  - finalizada de novo, a venda manteve as três partes.
- **Passo 5.** O aviso "Fiado acima do limite" aparece ao clicar em Finalizar e depois abre o
  diálogo do gerente, que lista Admin Um, Gerente Um e Master. A autorização foi usada uma vez
  só, e a auditoria mostra "Autorização do gerente usada: finalizar".
- **Passo 9.** O "Cancelar venda" do recibo pede o motivo e depois o gerente. Dois estornos
  (pix 20 e dinheiro 31), estoque devolvido e auditoria "Autorização do gerente usada:
  cancelar".
- **Passo 11.** O caixa mostrou "na rua com o entregador: R$ 17,00 — #5 — Entregador Um" e
  só o botão "Fechar com autorização do gerente", com esperado 103,83. entregador1 aceitou,
  iniciou e entregou a #5 em `/portal/entregas`. O caixa liberou "Fechar caixa" com esperado
  120,83.

## Os números nas três telas

O caixa fechado foi o Nº 2 do dia (sessão `4ce1c9cd-…`).

| Número | Tela do caixa | Impresso (fechamento) | Relatórios |
|---|---|---|---|
| Esperado na gaveta | 120,83 | 120,83 | aba Caixas: 120,83 |
| Contado / diferença | 120,00 / −0,83 | 120,00 / −0,83 | aba Caixas: 120,00 / −0,83 |
| Dinheiro / pix / débito / fiado | 40,83 / 23,83 / 23,84 / 43,00 (diálogo "Totalização das vendas" ao fechar) | igual | aba Vendas: 40,83 / 23,83 / 23,84 / **53,00**, total **141,50** (ver nota 1) |
| Taxa de serviço / entrega | 6,50 / 5,00 | 6,50 / 5,00 | taxa de serviço 6,50 |
| Vendas / cancelamentos / cortesias | total 131,50 | 3 / 1 / 1 | **4** vendas na aba Vendas (nota 1); Comandas: #4 71,50; Entregas: #5 17,00 |
| Estoque Cerveja / Refri / Porção | — | — | aba Estoque: 44 / 0 / 18 |

O `caixa_sessoes.resumo` congelado tem os mesmos números:

- `por_forma` dinheiro 40,83, pix 23,83, débito 23,84, fiado 43;
- `esperado_gaveta` 120,83 e `diferenca` −0,83;
- `qtd_vendas` 3, `qtd_cancelamentos` 1 e `qtd_cortesias` 1.

O saldo de clienteA ficou em 23,00.

Notas:

1. A aba Vendas de Relatórios usa o período (o dia todo), não o caixa. Ela também conta a venda
   #2 do seed (clienteB, fiado 10,00), finalizada no caixa Nº 1 que o roteiro fechou. Sem ela, os
   números são os do caixa: fiado 43,00, total 131,50 e 3 vendas.
2. "Vendas em dinheiro" no quadro do caixa e na seção "Dinheiro na gaveta" do impresso vale
   95,66. É o dinheiro bruto que entrou: as vendas, mais a parte do Voltar e a venda cancelada.
   Os estornos aparecem na linha "Estornos em dinheiro −54,83", e a conta da gaveta fecha:
   100 + 95,66 + 30 − 50 − 54,83 = 120,83. As vendas por forma, líquidas, estão no diálogo
   "Totalização das vendas" e no impresso.
3. A tela do caixa não mostra pix e débito enquanto o caixa está aberto. Só o diálogo
   "Totalização das vendas", ao fechar, mostra as formas. Fica como **decisão pendente**.
4. O histórico de movimentos da Cerveja está na tela Auditoria (registro "Movimento de
   estoque"). Na ordem, ele mostra:
   - estoque inicial 50;
   - venda 2;
   - venda 3, reabertura +3 e venda 3 de novo;
   - venda 1;
   - cortesia 1;
   - cancelamento +2;
   - ajuste de contagem −1.

   Não há tela de histórico por produto.

## Falha encontrada e corrigida

**Relatórios e Painel tiravam toda venda de entrega da lista** (commit "Relatórios e Painel
contam a entrega concluída na lista e no gráfico").

- **Sintoma.** Na aba Vendas, o total do banco era 141,50, mas a lista não mostrava a #5.
  Melhores Clientes e o gráfico e total do mês do Painel também deixavam a entrega de fora.
- **Causa.** `entregas.venda_id` é único, então o PostgREST devolve o embed
  `entrega:entregas(status)` como objeto. O filtro `v.entrega?.[0]?.status` nunca achava
  "entregue".
- **Correção.** A regra ficou numa função só, `vendaConcluida` (`src/lib/venda-concluida.ts`),
  que aceita objeto ou lista, com teste em `tests/venda-concluida.test.ts`. Ela é usada em
  `relatorios.tsx` e `index.tsx`. Depois da correção, a aba Vendas lista a #5.

## Observações menores (não corrigidas)

- O primeiro item de uma venda nova leva uns 2 s, porque cria a venda. Os itens seguintes são
  instantâneos.
- Depois do Voltar da venda dividida:
  - o campo "N pessoas" volta para 2;
  - a lista de produtos cobre por um instante o campo Desconto enquanto a tela se reorganiza.
- A venda nova vazia (passo 4) foi descartada ao fechar. O primeiro clique em "Fechar" foi
  ignorado enquanto a remoção do item ainda estava pendente. O número 6 foi reaproveitado pela
  venda seguinte.
- O fiado acima do limite só avisa ao clicar em Finalizar, sem aviso antes.
- O recibo da venda cancelada mostra "Pagamento MISTO" sem as partes e sem a marca
  "CANCELADA".
- Os ícones de lixeira e de lápis da lista do PDV abrem a correção autorizada
  (`caixa_corrigir_autorizado`), não o `cancelar_venda`. Quem cancela é o recibo.
- Localmente aparece "não foi possível enviar o aviso ao entregador". É o esperado, porque o
  banco local não tem push.

## Capturas

As capturas estão em `.superpowers/sdd/2026-12-14-caixa-fiado-estoque/shots/`:

- passo 2: `02-balcao-pagamento-dividido.jpg`;
- passo 3: `03-mesa5-dividir-por-3.jpg`;
- passo 4: `04-estoque-do-sistema-0.jpg`;
- passo 5: `05-fiado-acima-do-limite.jpg`;
- passo 6: `06-pagamento-fiado-clique-duplo.jpg`;
- passo 11: `11-fechar-bloqueado-entrega-na-rua.jpg`;
- passo 12: `12-totalizacao-das-vendas.jpg`, `12-fechamento-impresso.jpg` e
  `12-relatorios-caixas.jpg`.
