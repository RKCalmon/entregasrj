# Bloco 2: caixa, fiado e estoque

Data: 2026-12-14 · Branch: a criar a partir de `seguranca-acessos` · Status: desenho aprovado pelo Ryan ("pode seguir está bom")

## Por que

A loja precisa confiar no fechamento do dia, e quem compra o sistema também. Hoje:

- **O valor esperado do caixa sai diferente na tela e no relatório.** A tela conta só o dinheiro; o valor salvo soma pix e cartão. Por isso a "Diferença" dos caixas fechados está errada.
- **Cancelar uma venda finalizada fica pela metade.** O estoque volta, mas o dinheiro continua no caixa e a dívida do fiado continua de pé.
- **Desconto e taxa de entrega aceitam qualquer valor**, até negativo.
- **A taxa de serviço de 10% é somada num segundo passo**, que se perde se a tela fechar. No fiado ela nunca é cobrada.
- **Qualquer pessoa da equipe pode gravar direto nas tabelas**: apagar movimentos de caixa, mudar itens de venda já fechada, reescrever lançamentos de fiado ou trocar o estoque. A política "Equipe opera a loja ativa" (0051:75-93) dá FOR ALL nessas tabelas.
- **O limite de fiado não é aplicado.** O pagamento pode passar do que o cliente deve, e um clique duplo lança dois pagamentos.
- **O estoque pode ficar negativo.** O ajuste feito na mão não deixa registro, e editar ou apagar cortesia deixa o estoque errado.
- **Duas abas podem abrir dois caixas ao mesmo tempo**, e fechar um caixa já fechado "dá certo".
- **Uma venda só aceita uma forma de pagamento.** O Ryan confirmou que dividir o pagamento acontece na loja.

O levantamento completo está na conversa de 14/12/2026 e resumido no apêndice.

## Objetivos

1. **Fechamento confiável.**
   - O valor esperado na gaveta é só dinheiro.
   - Cada forma de pagamento aparece com o seu total.
   - A tela do caixa, o relatório impresso e Relatórios mostram os mesmos números, todos calculados no banco.
2. **Pagamento dividido.** Uma venda aceita várias formas de pagamento, cada uma com o seu valor. Dividir a conta da mesa entre pessoas é lançar vários pagamentos.
3. **Toda gravação de dinheiro e estoque passa por funções do banco** que conferem as regras numa transação só. A equipe só lê essas tabelas.
4. **Cancelar, reabrir e corrigir desfazem tudo junto:** estoque, caixa e fiado.
5. **O fiado respeita o limite e não lança em dobro.**
6. **O estoque tem histórico completo.** Toda mudança de quantidade deixa um movimento com o motivo.

## Não-objetivos

- **Entrada de mercadoria de fornecedor (compras) e contas a pagar.** Fornecedor continua só como cadastro.
- **Cascos, packs/caixas de produto e a nova estrutura de opções** (Monte sua massa, pizza meio a meio). Isso é o Bloco 3.
- **Dividir itens da mesa por pessoa** ("o que cada um comeu"). Neste bloco a divisão é só por valor.
- **Mais de um caixa aberto ao mesmo tempo na mesma loja.**
- **Visual novo** (Bloco 4). As telas só mudam no que a função exige, como a tela de pagamento dividido e o botão de ajustar estoque.
- **NFC-e:** continua como está. Só não pode quebrar.

## Anti-objetivos (seria falha mesmo funcionando)

- **Deixar o balcão mais lento.** Lançar um item continua sendo um clique com resposta imediata.
- **Quebrar o que já funciona bem:** reabrir venda ("Voltar" sem autorização, `venda_reabrir_direto`), a correção com autorização do gerente (`caixa_corrigir_autorizado`), o pedido do app virando venda (`vincular_pedido_app`) e as entregas.
- **Apagar ou reescrever histórico de dinheiro.** Toda correção é um lançamento novo que compensa o anterior.
- **Deixar o Lovable voltar a gravar direto nessas tabelas** por não conhecer a regra nova.

## Abordagens consideradas

| | Abordagem | Troca |
|---|---|---|
| A | Consertar cada tela e manter as gravações pelo navegador | Menos mudança, mas qualquer tela nova, ou alguém chamando a API direto, reabre os furos. |
| **B (escolhida)** | **Funções do banco para cada operação de venda, caixa, fiado e estoque; a equipe passa a só ler as tabelas** | Mais funções e testes, mas as regras ficam num lugar só e valem para qualquer tela, inclusive as que o Lovable criar. Segue o mesmo caminho do Bloco 1. |
| C | Funções do servidor (TanStack) com chave de administrador em vez de funções do banco | Duplica as regras que já moram no banco (`finalizar_venda`, `venda_reabrir_direto`) e não protege contra gravação direta pela API. |

## Desenho

### 1. Venda: do rascunho ao fechamento, sempre por função

- **Funções de venda aberta, com trava da linha da venda:**
  - criar;
  - adicionar item;
  - mudar quantidade;
  - remover item;
  - mudar cliente, endereço e observação;
  - descartar rascunho vazio.

  Elas servem para balcão, mesa/comanda e entrega.
- **Preço do item:** quem decide é o banco, pelo produto, conforme o modo de preço da tag (`deposito` usa `preco_venda`, `loja` usa `preco_loja`, como já é hoje no app). A tela não manda preço.
  - Preço manual não existe neste bloco.
- **Finalizar vira uma função só.** Ela recebe a lista de pagamentos, o desconto, a taxa de entrega, se cobra a taxa de serviço e, quando precisa, o código de autorização. Na mesma transação ela:
  - recalcula o subtotal a partir dos itens;
  - calcula a taxa de serviço de 10% (só mesa; a equipe pode desmarcar se o cliente recusar);
  - confere desconto, taxa e pagamentos;
  - grava os pagamentos, o movimento de caixa e o débito de fiado;
  - baixa o estoque.

  Não sobra nenhum passo depois.
- **Total da venda** = subtotal − desconto + taxa de entrega + taxa de serviço. A taxa de serviço entra no total, e por isso o fiado também passa a cobrá-la.
- **Desconto:**
  - tem que ser ≥ 0 e menor que o subtotal;
  - acima do limite da loja precisa de autorização do gerente. O limite fica na configuração da loja e o padrão é 10% do subtotal (decisão minha);
  - gerente e diretor não têm limite;
  - a autorização usa o mesmo código de uso único que a correção de caixa já usa.
- **Taxa de entrega:**
  - tem que ser ≥ 0;
  - se a equipe baixar a taxa calculada pela faixa de distância, a diferença conta como desconto para o limite (decisão minha).
- **Caixa da venda:** a venda é lançada no caixa aberto da loja no momento de finalizar. Sem caixa aberto, a venda não finaliza.
  - Uma comanda aberta num caixa que já fechou vai para o caixa aberto atual quando finalizar.
- **Venda finalizada não se edita.** Só por reabrir ("Voltar"), cancelar ou correção autorizada.

### 2. Pagamento dividido

- **Nova tabela `venda_pagamentos`:** venda, loja, forma (dinheiro, pix, débito, crédito, fiado) e valor.
  - Para venda nova, ela substitui a forma de pagamento única.
  - `vendas.forma_pagamento` fica como resumo: a forma, quando é uma só, ou "misto".
- **A soma dos pagamentos** tem que ser igual ao total da venda.
- **Dinheiro e troco:** só a parte em dinheiro pode vir com valor recebido maior, e o troco sai dessa parte.
- **Fiado:** pode ser uma das partes ("metade no pix, resto no fiado").
  - Exige cliente autorizado (`pode_comprar_fiado`, como hoje).
  - Respeita o limite (seção 4).
- **Tela de pagamento:**
  - a forma escolhida recebe o valor restante;
  - "+ outra forma" divide o valor;
  - a tela mostra quanto falta;
  - um botão "Dividir por N pessoas" preenche N partes iguais, com a diferença de centavos na última. Cada parte pode ter outra forma de pagamento.
- **Vendas antigas:** a migração cria uma linha de pagamento para cada venda antiga a partir da forma atual. São dados de teste.

### 3. Caixa

- **Um caixa aberto por loja,** garantido no banco por um índice único parcial. Abrir trava a loja, e uma segunda tentativa recebe "já existe caixa aberto".
- **Fechar o caixa:**
  - trava a sessão;
  - dá erro se o caixa já estiver fechado;
  - é bloqueado enquanto houver comanda aberta, e a tela lista quais faltam;
  - entregas na rua com pagamento em dinheiro também bloqueiam o fechamento. O gerente pode liberar numa emergência; a regra está no item 3 das decisões depois da checagem.
- **Resumo do caixa:** uma função só, usada pela tela, pelo relatório impresso e por Relatórios. Ela devolve:
  - abertura;
  - dinheiro de vendas (já descontado o troco), suprimentos, pagamentos de fiado em dinheiro, sangrias e saídas;
  - **esperado na gaveta** = abertura + entradas em dinheiro − saídas em dinheiro;
  - totais de pix, débito, crédito e fiado lançado;
  - quantidade de vendas, cancelamentos e cortesias;
  - diferença = contado − esperado.

  `fechar_caixa` grava o esperado (só dinheiro) e o contado.
- **Contado:** a tela passa a exigir o valor contado. Não existe mais "deixar em branco e usar o esperado".
- **Sangria e suprimento:** viram uma função, com:
  - valor > 0;
  - caixa aberto;
  - motivo obrigatório;
  - quem fez.

  A sangria não pode passar do dinheiro esperado na gaveta.
- **Datas dos relatórios:** sempre no fuso de São Paulo, inclusive o "hoje" padrão.
- **Caixas já fechados:** a migração recalcula o esperado deles com a regra nova (dados de teste) e registra isso no passo a passo.

### 4. Fiado

- **Limite:** vale quando `limite_fiado` > 0. Vazio ou 0 é sem limite (decisão minha).
  - Se o saldo devedor mais o novo débito passar do limite, precisa de autorização do gerente.
  - A tela avisa antes de finalizar.
- **Pagamento de fiado:**
  - pede a forma (dinheiro, pix, débito ou crédito);
  - exige caixa aberto, para aparecer em algum fechamento (decisão minha);
  - leva uma chave única gerada pela tela, de modo que o clique duplo não lança duas vezes.
- **Pagar mais do que deve** fica como crédito do cliente. A tela pede confirmação ("O cliente vai ficar com R$ X de crédito").
- **Saldo:** continua calculado pelos lançamentos (`v_cliente_saldo`). Nada de saldo guardado.
- **Lançamentos:** só funções gravam. Correção é lançamento novo, que compensa o anterior.

### 5. Estoque

- **Toda mudança de `estoque_atual` deixa um movimento:** venda, cancelamento, reabertura, correção, cortesia, ajuste manual e importação. Cada movimento tem tipo, quantidade, motivo e quem fez.
- **Ajuste manual:**
  - sai do formulário do produto e vira o botão "Ajustar estoque", que pede a nova quantidade e o motivo (contagem, perda, quebra, outro);
  - o formulário do produto mostra o estoque, mas não o edita.
- **Cortesia e desperdício:** registrar, editar e apagar viram funções que mexem no estoque numa transação só. Apagar devolve o estoque.
- **Estoque negativo:** continua permitido. A tela da venda avisa "estoque do sistema: N" quando a quantidade passa do estoque, mas não bloqueia, porque o número do sistema costuma estar atrasado em relação à prateleira (decisão minha, aprovada no desenho).
- **Importação por planilha** (`produtos_importar`): passa a gravar o movimento de cada produto alterado.

### 6. Cancelar, reabrir e corrigir

- **Cancelar uma venda finalizada:** uma função só, que trava a venda, só age uma vez e desfaz:
  - o estoque;
  - o caixa, com um movimento de estorno;
  - o fiado, com um crédito que compensa;
  - os pagamentos.

  Precisa de nível gerente ou de autorização do gerente.
- **Cancelar uma comanda ainda aberta** (não finalizada) a equipe faz sem autorização. Não há dinheiro lançado.
- **Reabrir ("Voltar") e correção autorizada:** continuam como estão, passando a desfazer também os pagamentos divididos.

### 7. Quem grava o quê

- **Só leitura para a equipe da loja**, com gravação só pelas funções: `vendas`, `venda_itens`, `venda_pagamentos`, `caixa_sessoes`, `caixa_movimentos`, `cliente_lancamentos`, `estoque_movimentos` e `cortesias`.
- **`produtos`:** o cadastro continua editável conforme o Bloco 1. A coluna `estoque_atual` só muda pelas funções, travada por gatilho ou por permissão de coluna.
- **Funções novas:** seguem a regra do Bloco 1:
  - REVOKE ALL de PUBLIC, anon e authenticated;
  - depois um GRANT explícito só para o papel que chama a função (authenticated, quando é a tela da equipe);
  - conferência de `sou_equipe()` e da loja ativa dentro da função;
  - entrada nas listas de `tests/acessos.sql`.
- **AGENTS.md** ganha a regra: dinheiro e estoque são gravados só por funções do banco; tela nenhuma grava direto nessas tabelas.

### 8. Testes

- **Testes SQL** para cada função, com casos de caminho certo, recusa e concorrência (duas chamadas ao mesmo tempo onde importa):
  - abrir e fechar caixa;
  - sangria;
  - criar e editar venda;
  - finalizar com pagamento dividido, desconto, taxa de serviço e fiado com limite;
  - cancelar;
  - reabrir com pagamentos divididos;
  - pagamento de fiado com chave repetida;
  - ajuste de estoque;
  - cortesia.
- **Matriz de acesso:** a equipe não consegue mais inserir, alterar nem apagar direto nessas tabelas, e o cliente continua vendo só o que é dele.
- **O resumo do caixa** tem testes de conta com dinheiro, troco, pix, fiado, sangria e cancelamento.
- **Roteiro de uso no banco local:** um dia de loja completo. Abrir; vender no balcão com pagamento dividido; comanda com 10% dividida por 3; entrega em dinheiro; fiado com limite; pagamento de fiado; sangria; cortesia; ajuste de estoque; cancelar; fechar. Os números da tela, do impresso e de Relatórios têm que bater.

### 9. Aplicação

- **Mesmo caminho do Bloco 1:** migrações novas depois da última do Bloco 1, testadas no banco local, e um passo a passo do Lovable com conferência antes, aplicação numa transação, script de volta testado e conferência depois.
- **Ordem:** o Bloco 2 só vai para o Lovable depois que o Bloco 1 estiver aplicado e juntado na `main`.

## Decisões depois da checagem do desenho (14/12/2026, decisões minhas salvo indicação)

1. **Quem mais grava nessas tabelas hoje.** O plano começa por um inventário de todos os que gravam em vendas, itens, caixa, fiado e estoque, para nenhum fluxo quebrar: telas, funções do servidor com chave de administrador, funções do banco SECURITY DEFINER (entregador, `vincular_pedido_app`, NFC-e, rastreio) e gatilhos.
   - Quem grava pelo servidor ou por função SECURITY DEFINER não é afetado pela troca das políticas, mas tem que gravar também os pagamentos e os movimentos novos.
   - O cliente e o entregador não ganham nenhuma função nova.
2. **Autorização do gerente:**
   - é de uso único;
   - fica presa à ação e ao objeto (a venda ou a sessão de caixa);
   - lista os motivos que cobre: desconto acima do limite, taxa de entrega reduzida, fiado acima do limite, cancelamento ou fechamento com entrega na rua;
   - finalizar uma venda aceita um código só, que cobre todos os motivos daquela venda;
   - fica registrada na auditoria.
3. **Entrega na rua no fechamento** (decisão do Ryan: "Espera ele voltar"):
   - Toda venda de entrega é finalizada quando sai (o plano confere como é hoje) e fica no caixa em que foi lançada.
   - O dinheiro dela só entra no "esperado na gaveta" quando a entrega é marcada como entregue.
   - Enquanto houver entrega com dinheiro ainda na rua, o caixa não fecha. A tela mostra quais entregas são, com o entregador e o valor.
   - Em emergência, o gerente autoriza o fechamento. O valor dessas entregas aparece numa linha "na rua com o entregador" e não entra no esperado na gaveta.
   - Uma entrega dessas marcada como entregue depois do fechamento não muda o caixa fechado. O dinheiro entra no caixa aberto como "dinheiro de entrega de caixa anterior".
4. **Cancelar uma venda de um caixa já fechado:**
   - o estorno é lançado no caixa aberto de hoje;
   - o histórico do caixa fechado nunca muda;
   - sem caixa aberto não dá para cancelar venda finalizada;
   - o resumo mostra "estornos de vendas de outros caixas" numa linha à parte;
   - "Voltar" (reabrir) segue a regra que já existe: só com o caixa da venda aberto.
5. **Como o estorno devolve o dinheiro.** Cada parte volta pela forma em que foi paga:
   - **dinheiro:** volta o valor líquido, já sem o troco, como saída do caixa aberto, e não pode passar do dinheiro esperado na gaveta;
   - **pix e cartão:** são registrados como estorno, sem mexer na gaveta;
   - **fiado:** a parte paga no fiado vira um crédito que compensa o débito. Se o cliente já tinha pago a dívida, ele fica com crédito.
6. **Dados antigos** (o banco do Lovable também é de teste, como o Ryan disse):
   - **Vendas:** os valores antigos de forma de pagamento viram uma linha em `venda_pagamentos`. O passo a passo lista os valores distintos antes de aplicar e para se aparecer algum que não seja dinheiro, pix, débito, crédito ou fiado.
   - **Pagamentos de fiado antigos sem forma:** ficam como "antigo, sem forma" e não entram em fechamento nenhum.
7. **Contas:**
   - a taxa de serviço é 10% de (subtotal − desconto);
   - todas as contas são em centavos, com arredondamento meio-para-cima;
   - o limite de desconto é comparado em centavos;
   - a taxa reduzida só conta como desconto quando a faixa de distância pode ser calculada. Sem endereço ou distância, não há comparação;
   - o pedido do app que vira venda mantém a taxa calculada pelo servidor no Bloco 1, sem contar como desconto.
8. **O que bloqueia o fechamento:**
   - venda com status aberta, de balcão ou mesa, com pelo menos um item;
   - rascunhos sem item são descartados sozinhos ao fechar;
   - pedidos do app ainda não aceitos não bloqueiam, porque ainda não são venda;
   - para as entregas, ver o item 3.
9. **Produto composto (kit, receita, combo):** não existe hoje. Uma venda baixa só o próprio produto. Composição é Bloco 3.
10. **Numeração das migrações:** o próximo número livre depois da última migração do Bloco 1 na hora de escrever o plano. Se o Bloco 1 mudar, as migrações do Bloco 2 são renumeradas antes de aplicar.
11. **"Voltar" continua livre, com duas travas** (decisão do Ryan, 14/12/2026):
    - finalizar de novo a venda reaberta com total menor que o da última finalização pede o gerente (motivo `total_menor_que_original`). O total de referência fica em `vendas.total_original`, gravado pelo "Voltar" (e pela correção "reabrir") a cada reabertura, então vale em vários ciclos. O código fica preso ao novo total (`valores.total_minimo`); o gerente aprova a própria venda;
    - o caixa não fecha enquanto houver venda reaberta pendente, de qualquer tipo, com ou sem item. A tela e a mensagem listam todas.
    - A correção "editar" não leva valores no código, então recusa fiado ou desconto acima do limite, taxa reduzida e total menor para quem não é gerente (salvo o mesmo motivo já na venda, com valor não pior). O caminho é "Voltar" e finalizar.

## Fica para quem construir

- Nomes das funções e das colunas novas, e o formato dos parâmetros.
- Se `estoque_atual` é protegido por gatilho ou por permissão de coluna.
- O tipo do movimento de estorno no caixa: novo tipo ou "saída" com referência.
- Como a tela mantém o balcão rápido com as funções: resposta otimista e recarga por tempo real.
- Onde fica o limite de desconto na configuração da loja.

## Apêndice: levantamento de 14/12/2026 (resumo)

- **Gravação direta pelo navegador hoje:**
  - sangria e suprimento: `caixa.tsx:215`;
  - taxa de serviço depois de finalizar: `VendaEditor.tsx:275-284`;
  - criar venda, itens, cliente e pagamento: `VendaEditor.tsx:129-254`;
  - limpar rascunho: `VendaEditor.tsx:328`;
  - estoque no formulário: `produtos.tsx:231,253`;
  - cortesias: `CortesiaEditor.tsx:115-170`;
  - apagar cortesia: `cortesias.tsx:118`.
- **Esperado do caixa:**
  - na tela: `caixa.tsx:176`, `caixaReport.ts:70`;
  - no banco: `fechar_caixa` (0052, ~163);
  - em Relatórios: `relatorios.tsx:122,295,321`;
  - contado em branco usa o esperado: `caixa.tsx:200`.
- **`cancelar_venda`** (0052:229) não desfaz o caixa nem o fiado e não trava a venda.
- **`finalizar_venda`** confia no desconto e na taxa de entrega e não confere se o caixa está aberto.
- **`registrar_pagamento_fiado`** não tem chave única nem bloqueia pagar a mais. `limite_fiado` não é aplicado em lugar nenhum.
- **Datas em Relatórios** usam UTC no "hoje" padrão (`relatorios.tsx:35-38`).
- **Sem teste hoje:** `finalizar_venda`, `fechar_caixa`, `abrir_caixa`, `cancelar_venda`, `registrar_pagamento_fiado`, concorrência e estoque de cortesia.
