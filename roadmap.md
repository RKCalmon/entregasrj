# App do entregador

- [x] Exibir histórico das entregas realizadas, separado das entregas ativas; 26 entregas reais conferidas, inclusive após recarregar, sem ações de início/conclusão.
- [x] Compartilhar identificação do entregador entre menu e início; Minhas entregas confirmado e menu fecha ao selecionar; 23 testes passaram.
- [x] Logomarca confirmada no topo do conteúdo (posição 0); título inicial alterado para Entregas.net.br. A faixa com X não foi reproduzida: provável barra do navegador externo, que o site não pode ocultar; instalação já usa modo standalone.
- [x] Botão "Voltar ao início" na tela Minhas entregas do app do entregador, igual às outras telas; conferido no celular do entregador — leva à inicial do app.

# Sincronização imediata

- [x] Corrigir conexão Realtime: remover assinatura da tabela inexistente mesas que rejeitava o canal geral, publicar tabelas operacionais faltantes e recuperar reconexões; 14 testes passaram, duas telas autenticadas atualizaram o status em 2,1 segundos, sem erros; status original restaurado.
- [ ] Conferir início/conclusão no celular do entregador e atualização no celular do cliente; depende das sessões/aparelhos reais e da publicação desta versão.

# Atualização e exclusão de cadastros

- [x] Corrigir login por telefone/WhatsApp da equipe usando a conta vinculada, sem criar conta de cliente; oito testes passaram e Entregador teste 1 entrou pelo 21988875050, chegando à troca obrigatória de senha.

- [x] Confirmar e corrigir avisos de status para clientes sem vínculo; vincular seis cadastros antigos com identidade atual, papel de cliente e depósito verificados; dez testes passaram. Recebimento em celular fechado depende de aparelho real.

- [x] Corrigir telefone/WhatsApp e sincronizar dados de acesso nas edições de Clientes e Equipe; salvamento real do Cliente teste 1 conferido.
- [x] Resolver exclusão pela conta realmente vinculada e verificar todos os erros, preservando outros depósitos. Contas com abertura de caixa são bloqueadas antes de excluir, preservando registros financeiros.
- [x] Corrigir Cliente teste 1, manter Entregador teste 1 no telefone anterior e testar atualização dos contatos e vínculo de acesso.

# Rastreamento de entregas

- [x] Implementar atribuição com aviso ao entregador, início/conclusão e GPS a cada 10 segundos.
- [x] Criar mapa público temporário, botão nos avisos do cliente e expiração ao concluir.
- [x] Testar início, GPS, autenticação, posição antiga, expiração/conclusão/cancelamento em transação desfeita; nove testes unitários passaram. Tela autenticada e link expirado conferidos.
- [ ] Validar entrega completa no app com sessão de entregador e cliente, GPS/avisos em celulares reais; sessão disponível é da equipe, sem entrega atribuída.
- [ ] Publicar o endereço entregasrj.lovable.app solicitado e conferir o Google Maps nele; aguarda publicação, sem alteração de DNS.

# Cupom pelo WhatsApp

- [x] Gerar PDF a partir do mesmo cupom térmico e incluir WhatsApp na tela do cupom.
- [x] Usar WhatsApp do cliente ou solicitar número; abrir conversa com a mensagem solicitada e oferecer compartilhamento do PDF.
- [x] Validar geração de PDF de 80 mm, conteúdo e conversa com número informado usando venda existente; nove testes passaram.
- [ ] Confirmar compartilhamento nativo e envio no WhatsApp em aparelho real; depende da seleção e envio pelo operador.

# Autorização dos avisos

- [x] Exibir autorização a cada acesso e reavaliar ao voltar ao app; só ocultar após inscrição confirmada.
- [x] Testar regras de autorização e falha de inscrição; verificar opção e bloqueio no navegador com sessão disponível.
- [ ] Confirmar ativação e recebimento no Android com uma sessão de cliente; sessão disponível é da equipe.

# Disponibilidade de entregas

- [x] Guardar controle de entregas por depósito, habilitado por padrão.
- [x] Incluir controle ao lado de Nova entrega e aviso no app quando indisponível.
- [x] Validar caixa fechado, pausa de entregas e isolamento por depósito.

# Produtos por tag

- [x] Vincular produto a uma Tag antes de Categoria no cadastro.
- [x] Filtrar categorias, subcategorias e produtos do pedido pela tag escolhida.
- [x] Validar vínculos salvos, isolamento e navegação do pedido.

# Padronização térmica

- [x] Unificar cabeçalho, rodapé e layout de todas as impressões térmicas.
- [x] Aplicar o modelo aos relatórios, extratos e documentos de caixa.
- [x] Conferir testes e impressão no navegador.

# Correções autorizadas no caixa

- [x] Incluir editar/excluir e seleção do responsável com senha.
- [x] Aplicar correções atômicas em vendas, caixa, estoque e fiado, mantendo auditoria e isolamento.
- [x] Testar permissões, recálculos e fluxo na tela.

# Auditoria geral do sistema

- [x] Registrar automaticamente inclusões, alterações e exclusões de todas as tabelas operacionais.
- [x] Registrar ações privilegiadas (usuários, senhas, correções de caixa) via função dedicada.
- [x] Criar aba Auditoria com busca por texto, tipo de registro, ação, usuário, período e faixa de valor.
- [x] Exportar auditoria em impressão térmica, Excel e PDF; validar no navegador.

# Login de quem é cliente em mais de um depósito

- [x] Permitir entrar quando o mesmo celular tem mais de um cadastro, escolhendo qual é o seu.
- [x] Mostrar, ao entrar, todos os depósitos do cliente com a distância de cada um.
# CPF opcional para clientes

- [x] Cliente sem CPF usa o celular como acesso (conta própria); equipe continua exigindo CPF.
- [x] Cadastro interno, cadastro público e portal aceitam cliente sem CPF.
- [x] Reset de senha do cliente vale para todos os depósitos (mesma senha no sistema todo).

# Cadastro de clientes

- [x] Unificar e reforçar atualização das permissões de Minha conta, mantendo autorização por depósito; testes passaram e cadastro de Beto conferido na tela.
- [x] Autorização explícita de fiado, desmarcada por padrão, com limite condicional.
- [x] Minha conta no app somente para clientes autorizados no depósito.
- [x] Validar valor padrão, regras em testes e alternância do campo na tela de cadastro.
- [ ] Conferir Minha conta no app com sessão de cliente; acesso solicitado ao Beto não foi autorizado, e a sessão disponível é da equipe.

- [x] Aviso de "selecione o depósito" mantém o cadastro aberto com os dados e rola até a lista.
- [x] Tela de seleção de depósito mostra distância e ordena do mais próximo ao mais distante (inclusive cliente sem CPF).
- [x] Marcar o campo de e-mail como "(opcional)" no cadastro de clientes.
- [x] Cliente não deve ver a tela da equipe piscando após o cadastro/login — ir direto para a tela de cliente.

# Avisos por depósito

- [x] Permitir editar os próprios dados em Meus dados.
- [x] Sincronizar dados pessoais e emitir aviso em todos os depósitos do cliente, preservando regras financeiras locais.
- [ ] Validar salvamento e aviso na tela com uma sessão de cliente (sessão disponível é da equipe); validação de dados e permissões concluída.

- [x] Aviso de novo cliente só aparece para o depósito escolhido no cadastro.
- [x] Aviso de novo pedido do app também filtrado pelo depósito ativo.

# Portal do cliente sem CPF

- [x] "Meus dados", "Meus pedidos", "Minha conta" e telas do portal buscam o cliente por CPF ou pelo celular da conta, no depósito ativo.

# Portal e produtos

- [x] Botão "Trocar de Depósito" na tela inicial do app para clientes com mais de um depósito.
- [x] Cadastro de produto: "Produto" no lugar de "Descrição"; chave "Descrição do Produto" (desmarcada) com texto e imagem exibidos no app.

# Boas-vindas pelo WhatsApp

- [x] Mensagem padrão editável por depósito no topo da aba Clientes, com marcador {cliente}.
- [x] Botão "Boas Vindas" em cada cadastro abre o WhatsApp do cliente com a mensagem preenchida.
- [x] Testes do texto padrão, substituição do nome e montagem do link.

# Voltar na tela do cupom

- [x] Botão "Voltar" no cupom de venda finalizada, ao lado de "Fechar" e "Imprimir".
- [x] Reabertura exige autorização única de gestor, diretor ou gerente e desfaz estoque, caixa e fiado em uma transação, mantendo os itens para edição.
- [x] Venda com entrega concluída ou com NFC-e emitida não pode voltar; a autorização fica registrada na auditoria.
- [x] Testes: tests/reabrir-venda.sql (autorização de uso único, reversões e bloqueios) e conferência na tela do cupom no navegador.
