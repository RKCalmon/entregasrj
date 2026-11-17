export function pedidoAppSemVendaVisivel(pedido: { status: string; venda_id?: string | null }, vendas: readonly { id: string }[]) {
  return !pedido.venda_id || !vendas.some(venda => venda.id === pedido.venda_id);
}