export interface ItemCarrinhoPedido {
  id: string;
  descricao: string;
  unidade: string;
  preco: number;
  qtd: number;
  sem_gelo?: boolean;
}

export function chaveCarrinhoPedido(estabelecimento: string) {
  return `carrinho_pedido_${estabelecimento}`;
}

export function incluirItemCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  item: Omit<ItemCarrinhoPedido, 'qtd'>,
): Record<string, ItemCarrinhoPedido> {
  const existente = carrinho[item.id];
  return { ...carrinho, [item.id]: existente ? { ...existente, qtd: existente.qtd + 1 } : { ...item, qtd: 1 } };
}

export function removerItemCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  id: string,
): Record<string, ItemCarrinhoPedido> {
  const restante = { ...carrinho };
  delete restante[id];
  return restante;
}

export function lerCarrinhoPedido(salvo: string | null): Record<string, ItemCarrinhoPedido> {
  if (!salvo) return {};
  const valor: unknown = JSON.parse(salvo);
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return {};
  return Object.fromEntries(Object.entries(valor).filter((entrada): entrada is [string, ItemCarrinhoPedido] => {
    const item = entrada[1];
    return item && typeof item === 'object' && item.id === entrada[0] && typeof item.descricao === 'string'
      && typeof item.unidade === 'string' && Number.isFinite(item.preco) && Number.isInteger(item.qtd) && item.qtd > 0;
  }));
}