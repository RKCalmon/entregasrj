# Roadmap

## Em andamento
- [x] Pedido da Déborah localizado (17/11 16h21, R$ 63, Pix, pendente); lista permanente de pedidos do app em Entregas independente de avisos fechados. Pedido real aberto e preservado após recarregar; celular sem excesso horizontal; 11 testes passaram, sem conversão ou alteração do pedido. Publicação pendente.
- [x] Conferir todos os fluxos de senha: cadastros administrativos e Diretor inicial usam senha provisória individual; reset preserva senha única e troca obrigatória; login não cria conta; troca pede senha atual. 15 testes passaram e cadastro/reset/login/troca administrativa foram exercitados com conta temporária removida. Equipe/Diretor, login legado, mensagens, função de perfil e autorização do caixa conferidos por leitura; configurações e histórico preservados. Publicação pendente.
- [x] Corrigir cadastro público recusado por senha vazada: senha escolhida e confirmação nos dois formulários; oito testes passaram. Cadastro real de teste recusou senha vazada, aceitou nova senha, entrou em /portal e gravou um único cliente vinculado; dados de teste removidos.
- [x] Renomear Venda Estabelecimento para Venda Estoque e separar preços/totais de venda estoque e venda loja no relatório; oito testes passaram e tela conferida com dados reais do CALMON, build OK.
- [x] Relatório de estoque: coluna CUSTO após Mínimo, coluna VENDA e total em estoque a custo à esquerda do total de venda; três testes passaram, tela conferida com estoque real do CALMON e build OK.
- [x] Corrigir remoção do produto 0201: retirado do catálogo na conta real; cinco itens de vendas e cinco movimentos preservados. 14 testes passaram; tela e build OK conferidos.
- [x] Preparar ferramentas Android: Flutter 3.41.9/Dart 3.11.5, Java 17 e SDK Android instalados diretamente, contornando falha de personalidade do Nix.
- [x] Receber google-services.json e gerar APK Android de teste com pacote br.net.entregas.rastreador e Firebase entregas-a310e; arquivo Entregas-Traccar-Android-teste.apk disponível em Files. Compilação debug concluída; arquivo, projeto Firebase, permissões de GPS em segundo plano e assinatura verificados. Não é uma versão de produção; instalação/execução no aparelho ainda não verificadas.
- [ ] Validar APK no Android e preparar versão assinada de produção; comandos de início/parada e GPS com tela bloqueada só podem ser confirmados no aparelho após publicar o receptor. APK usa SDK Traccar 1.0.12, Android 36, Kotlin 2.2.20 e dependências compatíveis com Dart 3.11.5; ajuste local de managed_configurations adiciona plugin Kotlin e análise de uso não utilizada foi removida.
- [ ] Restaurar comandos Traccar: chamada autenticada na conta real reproduziu Firebase 403 PERMISSION_DENIED / SENDER_ID_MISMATCH. Comandos continuam conectados aos botões; bloqueio exige Firebase correspondente ao aplicativo instalado ou aplicativo preparado com o Firebase conectado. Não reintroduzir avisos manuais.
- [x] Corrigir filtro que excluía status Pendente (pedido 152): envio imediato e três funções da fila incluem o status inicial. 18 testes passaram e teste transacional confirmou inclusão/parada sem alterar dados reais; recebimento no celular depende de publicação e validação.
- [x] Implementar reenvio de avisos a cada 30 segundos, sem depender do navegador; fila privada para ao responder/trocar entregador/cancelar, agenda para sem pendências. 17 testes passaram, testes transacionais com entrega real confirmaram fila/parada e chamada sem autorização retornou 401.
- [ ] Publicar e validar avisos repetidos no celular em segundo plano; publicação não solicitada e som/banner são controlados pelo celular.
- [x] Orientar geração da chave de conta de serviço do Firebase pelo formulário seguro.
- [x] Preparar receptor Traccar, credencial revogável por entregador e GPS restrito à entrega ativa; configuração e retorno ao GPS anterior conferidos na conta real; 31 testes passaram. Firebase conectado e credenciais verificadas.
- [x] Adicionar aviso no primeiro acesso, link oficial e configuração individual em Configurar Traccar; tela e geração/restauração conferidas na conta real.
- [ ] Concluir automação no celular: envio de comandos já ligado aos botões da equipe/entregador, mas falta aplicativo nativo preparado com o mesmo Firebase e validação de recebimento/execução. Aplicativo comum das lojas não usa nosso Firebase. Publicação do receptor e teste GPS real também pendentes.
- [x] Manter a última localização da entrega ativa e distinguir GPS antigo do ao vivo; 24 testes passaram e pedido real #150 retornou a posição antiga identificada. Transmissor permanece entre telas do portal e recupera no retorno.
- [ ] Validar recuperação de GPS e marcador no celular em entrega ativa após publicação; navegador do sandbox não reproduz suspensão pelo celular e não carrega Maps no endereço local. GPS contínuo em segundo plano exige aplicativo nativo.
- [x] Reparar ativação dos avisos: usa worker ativo, renova inscrição local em conflito com conta anterior sem alterar RLS e diferencia bloqueio do navegador de falha de gravação; 7 testes passaram e build OK.
- [ ] Validar ativação de avisos no celular após publicação: navegador do sandbox recusa inscrição push com AbortError (permission denied); sucesso real ainda não verificado. Tela autenticada mostra orientação correta e mantém opção disponível.
- [x] Implementar escolha Google Maps/Waze após iniciar entrega e botão para reabrir escolha em rota; links com destino completo e navegação, 3 testes passaram, build OK e histórico preservado na conta do entregador.
- [ ] Validar abertura dos aplicativos no celular após publicação e nova entrega ativa; a entrega disponível foi concluída durante a verificação, sem alterar registros reais para testar. Navegação externa e Google Maps não verificáveis no sandbox.
- [x] Corrigir pedido do cliente 21999891560 oculto em Meus pedidos: pedido #136 aparece na conta real com itens, status em rota e acompanhamento, inclusive após recarregar; 4 testes de pedidos e 5 de atualização passaram. Disponível na pré-visualização; publicação não solicitada.
- [x] Corrigir abertura do acompanhamento: remover retorno repetido ao link, abrir na mesma aba, enviar apenas origem autorizada ao Google e permitir nova tentativa; 13 testes passaram, página pública sem login validada sem chamadas Google.
- [ ] Validar mapa ao vivo no iPhone em entrega ativa: domínio principal já desmarcado e fim do redirecionamento confirmado; teste no aparelho ainda depende do responsável.
- [x] Corrigir taxa de entrega no pedido e carrinho — 5 testes passaram; acesso atual exibe "Fora da área de entrega" na linha da taxa, sem os R$ 5 antigos.
- [x] Histórico das entregas do entregador agrupado por data com total por dia — validado no app (9 dias, totais corretos).
- [x] Endereço da equipe em "Meus dados" — validado (Rua Dias da Cruz aparece).
- [x] Pedido do entregador com endereço do cadastro da equipe — validado: endereço exibido na confirmação e pedido gravado.
- [x] Carrinho do pedido persiste ao sair da tela; só limpa ao excluir item ou finalizar a compra — validado: item some do carrinho ao reabrir a tela (selo "Carrinho 1"), some ao excluir (mensagem de carrinho vazio e registro apagado).
- [x] 3 faixas de distância/taxa na aba Entregas; pedido fora da maior faixa mostra "fora da área de entrega" — configurado (TESTE: até 3 km R$ 4, até 10 km R$ 7, até 20 km R$ 9), taxa da faixa validada no app (pedido gravado com taxa R$ 4). Falta validar o aviso de fora-da-área no navegador.
- [x] Janela "Taxa de entrega por distância": as 3 faixas lado a lado em uma única linha — validado no navegador.
- [x] Botão "Continuar comprando": o texto excede o botão; quebrar o texto para caber dentro dele — validado no celular (390 px): texto quebra em duas linhas e não estoura mais.
- [x] Campo de distância das faixas: largura aumentada (w-14 → w-20) para caber 4 dígitos — medido no navegador (4 dígitos cabem).
- [x] Tela "Fazer pedido": botão "ver carrinho" na linha abaixo do título, canto direito, ícone 22 px e texto 18 px; clique abre o carrinho — validado nas duas telas no celular (nada cortado, sem rolagem lateral).



- [x] Link de pedido sem cadastro (www.entregas.net.br/pedidos/<depósito>): celular localizado abre confirmação de endereço; não localizado abre cadastro com telefone/WhatsApp e envia o pedido. Telas verificadas; envio real não testado para não criar pedidos.
- [x] Nova logomarca + favicon
- [x] Subtítulo NATURAL (SEM GELO) em pedidos/cupom
- [x] Ocultar estabelecimentos bloqueados no cadastro público
