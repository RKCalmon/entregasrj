# Bloco 1 — Segurança e níveis de acesso

Data: 2026-12-14 · Branch: `seguranca-acessos` · Status: rascunho para aprovação

## Por que

O Entregas vai ser vendido para várias lojas (depósitos de bebidas, lanchonetes, restaurantes) no mesmo sistema. Hoje o banco não separa cliente de funcionário nem limita o cargo à loja, e por isso:

- um cliente cadastrado pelo link consegue ler e alterar vendas, preços, fiado e dados de outros clientes e da equipe da loja;
- qualquer usuário consegue virar Master trocando o próprio CPF no perfil (o Master é reconhecido pelo CPF);
- um gerente de uma loja consegue resetar a senha de qualquer pessoa de qualquer loja e recebe a senha nova;
- funções do banco que mexem em dinheiro podem ser chamadas sem login;
- as buscas públicas por celular devolvem nome, CPF e endereços.

O sistema ainda está em desenvolvimento e testes (dados de teste), então dá para mudar a base sem migração delicada de dados reais.

## Objetivos

1. Cada pessoa tem um **nível de acesso por loja**, e o banco aplica esse nível em todas as tabelas.
2. **Cliente só vê e faz o que é dele**: os próprios cadastros, endereços, pedidos, compras e fiado.
3. **Master** é definido numa tabela própria, não por CPF.
4. Funções do servidor com chave de administrador **conferem quem chama e em qual loja**.
5. Nada que mexe em dinheiro ou dados pessoais é chamável sem login, exceto o que é público por decisão (cardápio, pedido pelo link, rastreio).
6. Tudo testado num banco local antes de ir para o banco do Lovable.

## Não-objetivos (ficam para os próximos blocos)

- Mover lançamentos de caixa, fiado e estoque para funções atômicas no banco (Bloco 2). Neste bloco a equipe continua podendo gravar nessas tabelas como hoje; no Bloco 2 essa gravação direta é fechada.
- Recalcular no servidor a taxa de entrega por endereço e a nova estrutura de produtos (Bloco 3). Este bloco só tira do navegador do cliente logado a gravação direta do pedido.
- Correções de entregas, tempo real e visual.
- Verificação do celular por código (SMS/WhatsApp). A identificação só por celular continua como está, decidida no AGENTS.md; é uma limitação conhecida.

## Anti-objetivos (seria falha mesmo funcionando)

- Quebrar o que a loja usa hoje: caixa, PDV, comandas, entregas, pedido pelo link, portal do cliente e do entregador precisam continuar funcionando igual para quem tem permissão.
- Aplicar no banco do Lovable algo que não passou no teste local.
- Deixar o Lovable (quando seu pai pedir alterações) sem saber das regras novas e voltar a criar tabela com a política antiga.

## Abordagens consideradas

| | Abordagem | Troca |
|---|---|---|
| A | Tapar os furos um a um (travar CPF, tabela de Master, escopo do reset de senha, tirar cliente das tabelas da loja) | Menos mudança, mas o modelo continua frágil: cada tabela ou tela nova pode reabrir um furo. |
| **B (escolhida)** | **Corrigir a raiz: nível de acesso por loja, separando cliente, entregador e equipe, com políticas reescritas por nível** | Mais trabalho agora; é o que um sistema vendido para várias lojas precisa. |

Teste e aplicação: **banco local no Docker (Supabase CLI) para testar, depois aplicar no Lovable pelo SQL editor** (escolhido). Descartados: aplicar direto no Lovable testando na mão (arriscado com dezenas de políticas) e sair do Lovable Cloud para um Supabase próprio (grande demais agora; pode voltar quando o sistema for vendido).

## Como é hoje (o que muda)

- `user_roles` guarda papéis **globais** (`admin`, `manager`, `staff`, `cliente`): ser gerente numa loja vale para todas.
- `usuario_depositos` liga a pessoa às lojas, tanto equipe quanto cliente, sem dizer qual dos dois.
- A política `"Dep tenant all"` (`supabase/migrations/20260729001135…`) dá acesso total a 18 tabelas para qualquer pessoa ligada à loja ativa. Só `clientes` e `notificacoes` foram restringidas depois (0017).
- O cargo (Diretor, Gerente, Caixa, Atendente, Aux. Serviços Gerais, Entregador) fica em `funcionarios.cargo_id`, por loja, e o app decide telas pelo **nome** do cargo (`useAuth.tsx`).
- `is_super_admin` e `useAuth.tsx:105` reconhecem o Master pelo CPF.

## Desenho

### 1. Nível de acesso vem do cargo, por loja

- Nova coluna `cargos.nivel` com os valores `admin`, `gerente`, `equipe`, `entregador`.
  - Padrões: Diretor → `admin`; Gerente → `gerente`; Caixa, Atendente, Aux. Serviços Gerais → `equipe`; Entregador → `entregador`.
  - O gatilho que cria os cargos padrão de cada loja nova passa a preencher o nível.
  - Na tela Cargos, o dono escolhe o nível de cada cargo, inclusive dos cargos que ele criar.
- **Cliente** é quem tem um cadastro em `clientes` com `portal_usuario_id` igual ao seu usuário naquela loja, e nenhum vínculo de funcionário ativo nela.
- Uma função `meu_nivel()` (sem parâmetros, `STABLE`, `SECURITY DEFINER`, `search_path` fixo) devolve o nível do usuário logado na loja ativa: `admin`, `gerente`, `equipe`, `entregador`, `cliente` ou nulo. Funcionário ativo vence cliente. As políticas a chamam como `(select public.meu_nivel())`, para o banco calcular uma vez por consulta.
- Funções auxiliares: `sou_equipe()` (admin, gerente ou equipe), `sou_gerente()` (admin ou gerente), `sou_master()`.
- `usuario_depositos` continua dizendo para quais lojas a pessoa pode trocar, mas deixa de dar acesso por si só.
- `user_roles` deixa de ser usado para autorização e o servidor para de gravar nela. **Todos os leitores passam para o nível neste mesmo bloco**, para não ficar meio migrado. Entre eles:
  - `has_role`, `is_admin_or_manager` e as políticas que as usam;
  - `atualizar_meu_cadastro` (exige cliente);
  - as funções do entregador e do GPS (0025, 0032, que exigem "não cliente");
  - `traccar.server.ts`, a checagem de destinatário de aviso;
  - no app, `route.tsx` (`isCliente`) e `useAuth` (`isAdminOrManager`).
  
  A tabela fica no banco até um bloco futuro removê-la.

### 2. Master

- Nova tabela `super_admins(user_id)`, preenchida uma vez na migração com o usuário que hoje bate com o CPF do Master.
- `is_super_admin` passa a consultar essa tabela.
- O app pergunta ao banco (`sou_master()`) em vez de comparar CPF; o CPF sai do código.

### 3. Perfil

- O usuário só pode alterar no próprio perfil `nome` e `deposito_ativo_id`, por permissão de coluna.
- Um gatilho recusa mudança de `cpf`, `email` e `must_change_password` que não venha do servidor (chave de serviço).
- Gerente e admin não editam perfis diretamente; a edição de cadastro da equipe passa pelas funções do servidor já existentes.

### 4. Quem acessa o quê (sempre só na loja ativa)

| Grupo de tabelas | admin / gerente | equipe | entregador | cliente | sem login |
|---|---|---|---|---|---|
| Operação: vendas, itens, comandas, caixa, movimentos, estoque, cortesias, produtos, categorias, subcategorias, tags, fornecedores, clientes e endereços, fiado, entregas, pedidos do app, NFC-e | lê e grava | lê e grava | só pelas funções do entregador | só as próprias linhas (abaixo) | nada |
| Gestão: funcionários, cargos, configurações da loja (`empresa_config`) | lê e grava | **só lê** o necessário (abaixo) | não | não | nada |
| Contas a pagar e anexos, auditoria | lê e grava | não | não | não | nada |
| Próprio cliente: seus `clientes`, `cliente_enderecos`, compras (`vendas`/`venda_itens` com seu `cliente_id`), `pedidos_app`, `cliente_lancamentos`, `entregas` das suas compras | — | — | — | **lê**; endereços também grava | nada |
| Próprias inscrições de aviso no celular (`push_subscriptions`) | sim | sim | sim | sim | nada |
| Lojas (`depositos`) | lê a própria; Master tudo | lê a própria | lê as suas | lê as suas | só o que o cardápio público já expõe |

- **O que a equipe lê da gestão.** A equipe não lê a tabela inteira de funcionários (CPF, endereço, salário), mas precisa dela para escolher o entregador, imprimir o recibo, ver quem está online e saber o próprio cargo. Por isso ganha uma visão resumida (id, nome, cargo, nível, ativo, `user_id`) da loja ativa. Também lê `cargos` e `empresa_config` (identidade do recibo, faixas de taxa, bloqueio do sistema); só admin e gerente gravam.
- **`empresa_config` para cliente e público.** Hoje existe uma política `anon` que deixa qualquer pessoa ler todas as linhas (CNPJ, configuração de NF-e, `data_limite_acesso`). Ela sai. Cliente e visitante leem só os campos públicos (nome, logo, endereço, taxas, aviso de bloqueio) por uma função ou visão pública, que também atende o `SystemBlockGate`.
- **Atualização ao vivo do catálogo para cliente e visitante.** Cliente e visitante não leem as tabelas de produtos, tags, caixa e configuração, então o tempo real do Supabase não lhes enviaria nada. Por isso, gatilhos nessas tabelas mandam um aviso sem dados no canal da loja (o mesmo padrão do GPS no AGENTS.md), e a tela busca de novo pelas funções públicas. Isso preserva o `useRealtimeRefresh` nas telas públicas.
- **Nome do entregador no histórico do cliente:** vem pela função que monta o histórico (só o primeiro nome), não por leitura de `funcionarios`.
- O cliente altera o próprio cadastro só pela função já existente `atualizar_meu_cadastro`.
- **Funcionário e entregador continuam podendo pedir para si mesmos** na própria loja, com o endereço do cadastro da equipe, como hoje (`portal.pedido.tsx:325`). A função de pedido aceita quem é cliente com permissão de pedir naquela loja ou funcionário ativo dela.
- O pedido do cliente logado deixa de ser gravado pelo navegador: passa por uma função do servidor que reaproveita as conferências do pedido pelo link (preço, loja, permissão, disponibilidade e taxa entre as faixas configuradas) e grava o pedido e a notificação para a loja. O cliente perde a permissão de inserir direto em `pedidos_app` e `notificacoes`.
- O entregador não precisa de acesso direto a tabela nenhuma: o portal dele usa funções (`entregador_minhas_entregas`, `entregador_responder_entrega`, `entregador_alterar_status` e as do GPS). O construtor confere que essas funções verificam o cargo de entregador e não o papel global antigo.
- Master acessa qualquer loja, sempre pela loja ativa, como hoje.

### 5. Funções do servidor com chave de administrador

Cada uma confere, antes de agir, o nível de quem chama na loja ativa e se o alvo pertence a essa loja:

- `resetarSenhaUsuario`, `criarUsuarioAuth` e edição/exclusão de usuários (`usuarios.functions.ts`): só admin ou gerente, e só pessoas da própria loja. Gerente não reseta admin. Ninguém reseta o Master, exceto o próprio Master.
- `editarCadastroEConta` (`cadastro-identidade.server.ts`): não pode cair na busca pelo e-mail derivado do CPF para alcançar uma conta que não é da loja.
- `sincronizarDepositosCliente` (`depositos.functions.ts`): passa a ligar a pessoa a outras lojas só como **cliente**, nunca como equipe. Continua usando o CPF do perfil, que agora ela não consegue mais trocar.
- Criação de loja: só Master. A pessoa indicada como dona é cadastrada como funcionário com cargo Diretor (`admin`).
- `cash-corrections`, `push`, `tracking` (`listarEntregasEquipe`), `traccar` e `emitirNfce`: só equipe da loja. Contas a pagar: só gerente.
- O cadastro de novo usuário no banco (`handle_new_user`) passa a **ignorar** `role` e `deposito_id` vindos nos metadados. Quem cria equipe ou cliente grava os vínculos explicitamente no servidor.

### 6. O que continua público, mas com menos dados

- **Busca por celular no pedido pelo link** (`identificarCelularPedido`): devolve só o primeiro nome e os endereços resumidos (rua e bairro, sem número e sem complemento), cada um com um identificador opaco. O endereço completo só é usado no servidor, quando o pedido é enviado.
- **Busca de login por celular** (`resolverLoginIdentificador`): não devolve CPF nem e-mail derivado do CPF. Devolve uma escolha opaca (nome da loja e primeiro nome) e o login termina no servidor. Sugestão: uma função que recebe a escolha e a senha, faz o login no servidor e devolve a sessão para o navegador.
- As duas buscas ganham **limite de tentativas** por IP e por celular, numa tabela pequena no banco. Os números exatos ficam com o construtor; sugestão: 10 por minuto por IP e 5 por minuto por celular.
- Continuam públicos e sem mudança: cardápio (`cardapio_publico`), rastreio por token, disponibilidade de entrega, avisos de entrega e Traccar (já bem protegidos).

### 7. Funções do banco e auditoria

- Uma migração **revoga a execução por `anon` e `PUBLIC`** de todas as funções `SECURITY DEFINER` do schema `public`.
  - Para `anon`, devolve a execução só a uma lista explícita de funções públicas. O construtor monta a lista a partir do que o app chama sem login.
  - Para `authenticated`, devolve só às funções que hoje já são chamadas pelo navegador.
  - As que hoje são exclusivas do servidor continuam exclusivas, sem ganhar acesso de usuário logado. Exemplos: `caixa_corrigir_autorizado` (confia no `_operador_id` recebido), `caixa_registro_versao`, `traccar_receber`, `entrega_aviso_consumir`, `entrega_avisos_tick`.
- `exigir_deposito_ativo` recusa quando não há usuário logado.
- `registrar_auditoria`:
  - quando chamada por usuário logado, usa sempre o próprio usuário e ignora o parâmetro;
  - quando chamada pelo servidor (chave de serviço), continua aceitando o usuário informado, para as ações privilegiadas manterem o autor no registro (regra de auditoria do AGENTS.md).
  
  Ninguém insere direto em `auditoria`, só os gatilhos e essa função.
- `registrar_pagamento_fiado`, `finalizar_venda` e `fechar_caixa` passam a exigir equipe da loja.

### 8. App

- `useAuth` passa a expor o nível na loja ativa (vindo de `meu_nivel()`) e `isMaster` (de `sou_master()`). Somem as comparações por nome de cargo, por CPF e pelos papéis globais (`roles`).
- O menu e as rotas escondem o que o nível não permite. Equipe deixa de ver Equipe, Cargos, Configurações, Contas a pagar e Auditoria. Relatórios continuam para equipe.
- Ao sair, o app apaga a inscrição de aviso daquele aparelho, para outra conta no mesmo celular não receber os avisos da anterior.
- A tela Cargos ganha o campo "Nível de acesso".

### 9. Dados que já existem (são de teste)

Para cada pessoa e cada loja ligada a ela:

- funcionário com `user_id` (ou CPF igual ao do perfil, preenchendo o `user_id`) → nível do cargo;
- senão, cadastro de cliente ligado (`portal_usuario_id`, ou CPF/celular igual) → cliente;
- senão → nenhum acesso. A migração gera uma lista desses casos para revisão.

Quem hoje tem `admin` ou `manager` global e não tem cadastro de funcionário na loja **não** ganha acesso de gerente por isso. Essas pessoas aparecem na mesma lista.

### 10. Como testar

- **Banco local:** Supabase CLI no Docker, aplicando `supabase/migrations` e depois `drizzle/migrations` em ordem, mais a migração nova.
- **Dados de teste locais:** duas lojas e estas pessoas: Master; admin, gerente, caixa e entregador da loja 1; caixa da loja 2; cliente A e cliente B da loja 1; cliente cadastrado nas duas lojas; e sem login.
- **Matriz de acesso automática** (`tests/acessos.sql`): para cada pessoa e cada tabela, testar ler, inserir, alterar e apagar, e comparar com a tabela da seção 4. Testar também as funções sensíveis: troca de CPF, reset de senha entre lojas, chamada sem login, auditoria forjada e pagamento de fiado por cliente.
- **Regressão:** os testes SQL e os testes do app que já existem continuam passando.
- **Teste de uso real:** o app rodando apontado para o banco local, percorrendo:
  - caixa: abrir, venda no balcão, comanda, fiado, fechar;
  - entrega: criar, entregador aceitar, iniciar e entregar;
  - pedido pelo link como visitante;
  - pedido, histórico e fiado como cliente logado;
  - trocar de loja como Master.

### 11. Como aplicar no Lovable

1. Antes, pelo SQL editor do Lovable Cloud, exportar as políticas, os grants e as definições de função atuais e comparar com o banco local. O que existir lá e não no repositório é tratado antes de seguir.
2. A migração vai em `drizzle/migrations/0049_<nome>.sql`, com entrada no `meta/_journal.json`. Ela é **idempotente**: rodar duas vezes não estraga nada, caso o Lovable também a aplique sozinho.
3. Fica pronto também um script de volta, que recria as políticas antigas.
4. Aplicar pelo SQL editor numa transação e repetir o teste de uso real em entregasrj.lovable.app.
5. Só depois juntar o branch na `main`. Assim o código novo não chega ao Lovable antes do banco estar pronto. Entre o banco e o código, o pedido de cliente logado pelo app antigo fica fora do ar por alguns minutos, o que é aceitável em fase de testes.
6. O AGENTS.md ganha a regra nova: toda tabela nova usa as políticas por nível, nunca uma política só pela loja. Assim o Lovable segue o modelo quando o seu pai pedir alterações.

### 12. Ações fora do código (você)

- Trocar já as senhas do Master e do outro CPF que aparecem fixas nas migrações antigas.
- Conferir no Lovable (Users → configurações) se o cadastro público de contas está ligado. Com a mudança em `handle_new_user` isso deixa de ser perigoso, mas é bom saber.

## Deixado para o construtor

- Nomes exatos das funções e da migração, divisão em mais de um arquivo de migração, e números do limite de tentativas.
- O mecanismo de login no servidor sem expor CPF, desde que cumpra a seção 6.
- A lista exata de funções públicas para `anon`, montada a partir do código.
- Índices necessários para as novas políticas (por exemplo `funcionarios(user_id, deposito_id)` e `clientes(portal_usuario_id, deposito_id)`).
