# Bloco 1 — roteiro de uso real no banco local (2026-12-14)

O app rodou em `http://localhost:8080` (`bun run dev`) contra o Supabase local
(`scripts/db-local`, API em `127.0.0.1:54321`), pelo `.env.local`, que o git ignora.
Todas as pessoas entraram com a senha do seed.

## Como entrar no app local

| Pessoa | Entra com |
|---|---|
| master | CPF 12553244738 |
| admin1 | celular 11990000001 |
| gerente1 | celular 11990000008 |
| caixa1 | celular 11990000003 |
| entregador1 (L1 e L2) | celular 11990000004 |
| caixa2 | celular 11990000005 |
| clienteA / clienteB / clienteAmbas | celular 11981000001 / 11981000002 / 11981000003 |

Um número de 11 dígitos que passa no dígito verificador do CPF é tratado pelo login como CPF.
Por isso nenhum celular do seed pode ser um CPF válido. Foi esse o motivo de gerente1 ter
ficado com o 11990000008: o 11990000002 é um CPF válido.

## Dados de teste criados só no banco local (somem no `reset.sh`)

O seed não traz catálogo visível nem configuração de taxa e de WhatsApp. Para percorrer o
roteiro, estes dados foram criados no banco local e somem no `reset.sh`:

- **Catálogo:**
  - cada produto ligado à tag "BEBIDAS SEM GELO";
  - `mostrar_app` e `mostrar_cardapio` ligados;
  - uma categoria "Bebidas" por loja.
- **Loja L3 (`loja-tres`):** onde entregador1 só tem cadastro de cliente.
- **Configuração da L1, feita como admin1 pelas telas:**
  - WhatsApp 21999990000;
  - endereço na Av. Atlântica;
  - faixas de 5 km / R$ 5, 15 km / R$ 9 e 40 km / R$ 15. A faixa 1 foi mudada depois para R$ 6 e R$ 7,50, no teste da taxa.
- **Senha de caixa1:** gerente1 a resetou durante o teste. Depois ela foi recolocada como a senha do seed direto no banco.

## Roteiro

| # | Item | Pessoa | Resultado | Evidência |
|---|---|---|---|---|
| 1 | Entrar pelo celular | caixa1 | ok | Entrou em `/` com a Loja Um. Antes da correção do seed, nenhuma pessoa da equipe conseguia entrar (ver Falhas). |
| 2 | Abrir caixa | caixa1 | ok | Fechou a sessão do seed e abriu outra com R$ 100,00. No banco: sessão `aberta` com `aberto_por` = caixa1. |
| 3 | Venda no balcão com 2 itens | caixa1 | ok | Venda #3 com Produto L1 × 2, total R$ 20,00. O seed tem um só produto por loja, então os 2 itens são 2 unidades do mesmo produto. |
| 4 | Comanda com 10% | caixa1 | ok | Comanda Mesa 5, venda #4, R$ 11,00 (R$ 10 + 10%). |
| 5 | Venda no fiado para clienteA | caixa1 | ok | Venda #5, R$ 10,00 no fiado. Aparece no extrato do clienteA (item 21). |
| 6 | Sangria | caixa1 | ok | Sangria de R$ 5,00 registrada. |
| 7 | Fechar caixa | caixa1 | ok | Na primeira tentativa, o fechamento foi barrado porque havia entregas abertas, e essa regra está certa. Depois das entregas, fechou com o resumo: Dinheiro R$ 41,00, Fiado R$ 30,00, Serviço R$ 1,00, total R$ 71,00. Gerou o relatório "Fechamento de Caixa — Nº 1 do dia". |
| 8 | Clientes sem "criar acesso" nem controles de edição | caixa1 | ok | Só aparecem "Novo cliente" e "Boas Vindas". Não há editar, criar acesso nem botão de salvar mensagem. A pendência sobre caixa1 ver "Minhas entregas" na barra lateral foi resolvida na revisão final (ver "Pendente"). |
| 9 | Sair pela barra lateral da equipe | caixa1 | ok | Volta a `/auth`. |
| 10 | Criar entrega com entregador1 | gerente1 | ok | Entrega #6 "Destino Gerente", Rua C, 3, com Entregador Um. |
| 11 | Resetar a senha de caixa1 | gerente1 | ok | A tela mostrou uma senha temporária. |
| 12 | Tentar resetar a senha de caixa2 (outra loja) | gerente1 | ok (negado) | Pelo CPF e pelo celular, a função do servidor responde "Usuário não encontrado neste estabelecimento." |
| 13 | Nível de cargo: sem "Admin" para gerente1 | gerente1 | ok | O select de nível mostra só Gerente, Equipe e Entregador. |
| 14 | Mudar o nível de um cargo | gerente1 | ok | Atendente L1 foi de Equipe para Gerente (conferido no banco) e voltou para Equipe. |
| 15 | Nível de cargo: "Admin" para admin1 | admin1 | ok | O select mostra Admin. |
| 16 | Aceitar, iniciar e entregar na L1 e na L2 | entregador1 | ok | Pelo aviso aceitou a #1 da L1, a #1 da L2, a #6 e a #7, iniciou e entregou todas. No banco: `entregue` / `aceito`. Antes da correção, o aviso mostrava o endereço errado (ver Falhas). Depois dela, a entrega #8 mostrou "pedido #8 · Rua Popup, 123". A #8 foi recusada com "NÃO", e o banco ficou com `recusado` e sem entregador. |
| 17 | Com a L3 (só cliente) ativa, ainda vê "Minhas entregas" | entregador1 | ok | O portal e o menu mostram "Minhas entregas". `/portal/entregas` lista a #6, e ele a entregou com a L3 ativa. |
| 18 | Sair pelo portal | entregador1, clienteA, clienteAmbas | ok | Menu → Sair leva a `/auth` e as chaves `sb-` do localStorage somem. |
| 19 | Visitante identifica pelo celular | visitante (celular de clienteB) | ok | A resposta traz só `nome: "Cliente"` (primeiro nome) e `resumo: "Rua B · Centro"`. |
| 20 | Visitante envia o pedido; taxa mostrada = taxa gravada | visitante | ok (diferença forçada com realtime desligado; o aviso, que era toast, virou diálogo depois do teste, ver "Pendente") | <ul><li>A Rua Barata Ribeiro 200 mostrou R$ 5,00 e gravou R$ 5,00 (total R$ 15,00).</li><li>Com a faixa 1 mudada para R$ 6 com a tela aberta, o realtime atualizou a tela, que gravou R$ 6,00.</li><li>Forçando a diferença (realtime desligado e faixa em R$ 7,50), o servidor recusou com "A taxa de entrega para este endereço é R$ 7,50. Confira o total e envie de novo." No reenvio gravou R$ 7,50 (total R$ 17,50).</li><li>A geocodificação usou o Nominatim, que respondeu no navegador e no servidor. A taxa padrão não foi usada.</li><li>O endereço salvo "Rua B, Cidade/SP" foi recusado com "fora da área de entrega", igual à tela.</li></ul> |
| 21 | Fazer pedido logado | clienteA | ok | Pedido com Rua Barata Ribeiro 500, PIX. A tela mostrou taxa R$ 7,50 e total R$ 17,50, e o `pedidos_app` gravou 7.5 / 17.50. A equipe atendeu o pedido como a venda #7 e a taxa foi mantida. |
| 22 | Histórico com o nome do entregador | clienteA | ok | `/portal/pedidos` lista os pedidos do app e as vendas #7, #5 e #1. Com a #7 em rota, aparece "Seu pedido #7 saiu para a entrega e será entregue por Entregador." `cliente_historico` devolve `entregador_primeiro_nome: "Entregador"`. |
| 23 | Ver o fiado | clienteA | ok | `/portal/conta` mostra saldo R$ 20,00: fiado do seed R$ 10 + venda #5 R$ 10. |
| 24 | "Fale conosco" mostra o WhatsApp da loja | clienteA | ok | O link aponta para `https://wa.me/5521999990000?...`. Antes de configurar, aparecia "WhatsApp não configurado". |
| 25 | Abrir `/pedidos/loja-dois` com a L1 ativa e pedir | clienteAmbas | ok | Antes: `profiles.deposito_ativo_id` = loja-um. O pedido "Produto L2", R$ 10,00 foi gravado em `pedidos_app` da loja-dois. Depois: a loja ativa passou a ser loja-dois. O caixa da L2 recebeu o aviso "Novo pedido pelo App". |
| 26 | Trocar para a L2 e abrir o caixa | master | ok | Entrou pelo CPF e escolheu Loja Dois. Fechou a sessão do seed (Fiado R$ 20,00) e abriu outra com R$ 50,00. No banco: sessão da loja-dois `aberta` com `aberto_por` = master. |
| 27 | Cardápio `/loja-um` sem login | público | ok | A página carrega "Loja Um — Cardápio" com a categoria Bebidas e o Produto L1. O preço aparece como R$ 0,00 porque o cardápio usa o preço de loja e o seed não define `preco_loja`. É um dado do seed, não falha. |
| 28 | `/rastrear/<token>` sem login | público | ok | Com a entrega #7 em rota e a sessão encerrada, a página "Acompanhe sua entrega — Pedido #7" carrega com o endereço. Aparece "Entrega não rastreavel" porque não houve posição de GPS no navegador do teste. Depois da entrega, o rastreio ficou `ativo = false`. |

## Falhas encontradas e corrigidas

1. **A equipe não conseguia entrar no app local.** O erro era do seed:
   - os celulares levavam letras do id;
   - o e-mail do master não seguia o padrão `<cpf>@gestao.local`;
   - o celular de gerente1 era um CPF válido.

   - Teste: `reset.sh` seguido de `test.sh tests/acessos.sql`, e login real de cada pessoa.
   - Correção: `scripts/db-local/seed.sql`.
   - Commit: `6f8083d Seed local: equipe entra pelo celular e o master pelo CPF`.
2. **O aviso de nova entrega mostrava o número do pedido no lugar do número do endereço.**
   - O que acontecia: com a entrega #6 na Rua C, 3, o aviso dizia "Rua C, 6". A causa é que `listarAceitesPendentesEntregador` sobrescrevia `numero`.
   - Teste: `tests/tracking.test.ts`, bloco "aviso de nova entrega ao entregador". Ele falhou antes da correção e passou depois.
   - Correção: a função `aceitePendenteEntregador` em `src/lib/tracking.shared.ts` passou a devolver `pedidoNumero` à parte, e `EntregadorNotifier` usa esse campo.
   - Commit: `aa08cca Aviso ao entregador: número do pedido sem trocar o número do endereço`.

## Cliente que deixou de ver uma loja (D1)

Com o bloco, o CPF sozinho não prova mais quem é a pessoa. O cadastro de uma loja com o CPF de uma conta só é ligado a ela se ele não tem celular ou se o telefone ou o whatsapp dele é um celular da conta.

Os celulares da conta são o do login e os que o servidor gravou em `app_metadata.telefones`:
- no primeiro cadastro pelo app;
- no "criar acesso" da equipe, quando a conta foi criada ali;
- uma vez, na aplicação da `0052` (os dos cadastros já ligados);
- pelo botão "Adicionar celular ao acesso" (abaixo).

Editar um cadastro, pelo cliente ou pela equipe, não muda essa lista. **O celular que vale é o do primeiro cadastro, o do login ou um adicionado pelo botão. Não é o celular que aparece hoje no cadastro.** Se a pessoa trocou o número pelo app, os cadastros dela mostram o número novo, mas a conta continua com o antigo.

O efeito colateral: se a loja cadastrou a pessoa com um celular antigo ou digitado errado, ou se a pessoa trocou de número, ela deixa de ver essa loja no app, sem aviso nenhum. O app não diz nada porque, do lado dele, aquele cadastro pode ser de um estranho que usou o CPF dela.

**Como resolver** (gerente ou admin, com a loja ativa):

1. **A loja digitou o celular errado.** Na loja que a pessoa não vê, em Clientes, edite o cadastro dela. Ponha no telefone ou no whatsapp um celular da conta (o do primeiro cadastro dela ou o do login). Ao salvar, o cadastro é ligado à conta. A loja aparece para ela **no próximo acesso**, ou na hora se ela já tinha essa loja na lista (`usuario_depositos`).
2. **Ou "criar acesso".** Com esse celular já no cadastro, "criar acesso" liga a conta que já existe, sem trocar a senha dela.
3. **A pessoa trocou de número: "Adicionar celular ao acesso".**
   - Quem faz: o gerente ou admin de uma loja onde ela já é cliente (o cadastro dela ali está ligado à conta), ou o Master.
   - Como: em Clientes (ou em Equipe, para funcionário), edite esse cadastro ligado, confira o número novo com a pessoa, ponha-o no campo Telefone e clique em "Adicionar celular ao acesso".
   - O número entra nos celulares da conta, e a auditoria registra quem fez, qual conta e só os 4 últimos dígitos.
   - No próximo acesso dela, os cadastros com o CPF dela e o número novo nas outras lojas são ligados.
   - O gerente não altera a conta de quem é admin em alguma loja, e só o Master altera a conta do Master.
4. **Se aparecer "Este CPF já tem um acesso com outro celular; confira com a pessoa."**, o celular posto no cadastro não é nenhum dos celulares da conta. Nada foi ligado.
   - Confirme com a pessoa qual é o celular dela. Depois corrija pelo passo 1, ou use o passo 3 se ela trocou de número.
   - Se ela disser que não tem conta nenhuma, alguém pode ter criado uma com o CPF dela. Não ligue: chame o Ryan.
   - Editar o nome ou o endereço sem mexer no celular não dá essa mensagem: grava só o cadastro da loja.

Conferido no banco local, com o Auth real (contas criadas pelo cadastro público e alteradas pelas funções do servidor):
- o mesmo CPF com outro celular é recusado no cadastro público, no aviso (push), na sincronização e na edição da equipe;
- corrigir o celular para o da conta liga o cadastro;
- a edição da equipe não grava o celular em `app_metadata.telefones`;
- "Adicionar celular ao acesso":
  - recusado para a equipe (caixa1), para o próprio cliente e para o gerente de uma loja onde a conta não está ligada;
  - recusado ao gerente para a conta de um admin;
  - aceito para o gerente1 com um cliente ligado à L1, mesmo ligado também à L2;
  - não repete um número que já é da conta;
  - grava a auditoria só com o final do número;
  - depois dele, o próximo acesso liga o cadastro da L2 com o número novo;
  - no navegador, o botão aparece no diálogo "Editar cliente" e mostra "Celular adicionado ao acesso da pessoa.".

Testes automáticos:
- `tests/cadastro-identidade.test.ts`, bloco "I2";
- `tests/criar-acesso.test.ts`;
- `tests/celular-acesso.test.ts`;
- `tests/acesso.test.ts`, bloco "podeAdicionarCelular";
- `tests/vinculo-cliente.test.ts`, testes "I1";
- `tests/push-recipient.test.ts`, teste "C1";
- `tests/acessos.sql`, seção D1.

## Pendente — decisão do Ryan

- **Rastreamento aponta para o site publicado.** O link "Acompanhe sua entrega" sempre leva a `https://entregasrj.lovable.app/rastrear/...`, porque `TRACKING_ORIGIN` está fixo, mesmo rodando no localhost. Além disso, um `/rastrear/<token>` já encerrado e sem `de` redireciona para `https://entregas.net.br/portal/pedidos`, porque `APP_ORIGIN` também está fixo. No teste local o link não foi seguido. Decidir se a origem do rastreio deve vir da própria página ou do ambiente.
- ~~**Confirmação de taxa em toast ou diálogo.** Quando a taxa muda, o aviso sai como toast e o cliente precisa reenviar o pedido (item 20).~~ **Resolvido (decisão D2): diálogo.** Na tela do pedido (visitante pelo link e cliente logado), quando o servidor recusa porque a taxa mudou, abre o diálogo "A taxa de entrega mudou", com a taxa antiga → nova e o novo total, e os botões "Confirmar e enviar" (reenvia com a taxa nova como `taxa_esperada`) e "Voltar". O cartão do endereço novo passa a mostrar a taxa do servidor. A recusa "fora da área" de um endereço salvo também abre o diálogo "Fora da área de entrega" em vez do toast. Teste: `tests/taxa-mudou.test.ts`. Repetir o item 20 com o diálogo depois da sincronização.
- ~~**caixa1 (equipe) vê "Minhas entregas" na barra lateral**, e o card "Equipe" do painel leva a `/equipe`.~~ **Resolvido na revisão final** (spec §8): o card "Equipe" do painel segue o menu e só aparece para gerente, admin e Master; "Minhas entregas" só aparece no menu da equipe para quem também é entregador em alguma loja (`sou_entregador`), e a rota recusa os outros. Teste: `tests/acesso.test.ts`, bloco "menu da equipe: Equipe e Minhas entregas". Repetir o item 8 com o caixa1 depois da sincronização.

## Observações (sem mudança)

- **Aviso de taxa mudada:** ~~sai como toast~~ virou o diálogo "A taxa de entrega mudou" (D2, ver "Pendente").
- **Push no local:**
  - a chave VAPID fica vazia, então o push falha e aparece "não foi possível enviar o aviso ao entregador". É o esperado.
  - sem chave do Google Maps, o destino não é localizado no mapa e aparece "Não foi possível localizar o destino no mapa". Também é o esperado.
- **Carga de rede:** `/portal/pedido` faz uma rajada de GETs repetidos a `listarPortalPedidoDados`.
- **Traccar:** o diálogo reaparece várias vezes no portal do entregador.
- **Seed:** ainda tem tags órfãs do antigo "deposito-10".
- **Testes SQL que já falhavam antes da Task 10:**
  - `tests/cargos-defaults.sql` termina com "division by zero";
  - `tests/entrega-avisos.sql` termina com "No finalized delivery and subscribed courier available to verify reminders".
