type Pedido = {
  status: string;
  total: number | string | null;
  taxa_entrega?: number | string | null;
  taxa_servico?: number | string | null;
  desconto?: number | string | null;
  itens?: { quantidade: number | string; preco_unitario: number | string }[] | null;
  entrega?: unknown;
};

// Uma entrega em andamento existe antes da finalização financeira da venda.
export function pedidoVisivel(pedido: Pedido): boolean {
  const temEntrega = Array.isArray(pedido.entrega) ? pedido.entrega.length > 0 : !!pedido.entrega;
  return Number(pedido.total || 0) > 0 || !!pedido.itens?.length || temEntrega;
}

export function totalExibidoPedido(pedido: Pedido): number {
  if (pedido.status !== "aberta") return Number(pedido.total || 0);
  const subtotal = (pedido.itens ?? []).reduce(
    (soma, item) => soma + Number(item.quantidade) * Number(item.preco_unitario), 0,
  );
  return Math.max(0, subtotal + Number(pedido.taxa_entrega || 0)
    + Number(pedido.taxa_servico || 0) - Number(pedido.desconto || 0));
}