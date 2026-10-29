# Roadmap

## Em andamento
- [ ] Corrigir pedido do cliente 21999891560 oculto em Meus pedidos quando a venda ainda está aberta; verificar pedido #136 e atualizações.
- [x] Corrigir abertura do acompanhamento: remover retorno repetido ao link, abrir na mesma aba, enviar apenas origem autorizada ao Google e permitir nova tentativa; 13 testes passaram, página pública sem login validada sem chamadas Google.
- [ ] Liberar mapa publicado: responsável deve desmarcar www.entregas.net.br como domínio principal em Configurações → Domínios (o link entregasrj.lovable.app recebe 302 para o domínio não autorizado); publicar alterações e validar entrega ativa no iPhone. Google Maps ao vivo não é verificável neste ambiente.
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



