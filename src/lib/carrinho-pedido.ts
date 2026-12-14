export interface AdicionalCarrinhoPedido {
  id: string;
  descricao: string;
  unidade: string;
  preco: number;
  qtd: number;
  subcategoria?: string;
}

export interface ItemCarrinhoPedido {
  id: string;
  descricao: string;
  unidade: string;
  preco: number;
  qtd: number;
  sem_gelo?: boolean;
  adicionais?: AdicionalCarrinhoPedido[];
}

export interface ItemPedidoCarrinho {
  produto_id: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  preco: number;
  sem_gelo?: boolean;
  produto_principal_id?: string;
  produto_principal_descricao?: string;
}

export function chaveCarrinhoPedido(estabelecimento: string) {
  return `carrinho_pedido_${estabelecimento}`;
}

function juntarAdicionais(
  atuais: AdicionalCarrinhoPedido[] = [],
  novos: AdicionalCarrinhoPedido[] = [],
): AdicionalCarrinhoPedido[] {
  const itens = new Map(atuais.map(item => [item.id, item]));
  for (const novo of novos) {
    const atual = itens.get(novo.id);
    itens.set(novo.id, atual ? { ...atual, qtd: atual.qtd + novo.qtd } : novo);
  }
  return [...itens.values()];
}

export function incluirItemCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  item: Omit<ItemCarrinhoPedido, 'qtd'>,
): Record<string, ItemCarrinhoPedido> {
  const existente = carrinho[item.id];
  if (!existente) {
    const adicionais = juntarAdicionais([], item.adicionais);
    return { ...carrinho, [item.id]: { ...item, qtd: 1, ...(adicionais.length ? { adicionais } : {}) } };
  }
  const adicionais = juntarAdicionais(existente.adicionais, item.adicionais);
  return {
    ...carrinho,
    [item.id]: { ...existente, qtd: existente.qtd + 1, ...(adicionais.length ? { adicionais } : {}) },
  };
}

export function removerItemCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  id: string,
): Record<string, ItemCarrinhoPedido> {
  const restante = { ...carrinho };
  delete restante[id];
  return restante;
}

/** Contador do carrinho: grava a quantidade inteira; zero ou menos tira o item; os adicionais ficam como estão. */
export function definirQuantidadeCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  id: string,
  qtd: number,
): Record<string, ItemCarrinhoPedido> {
  const item = carrinho[id];
  if (!item) return carrinho;
  const inteira = Math.floor(qtd);
  if (!(inteira > 0)) return removerItemCarrinho(carrinho, id);
  return { ...carrinho, [id]: { ...item, qtd: inteira } };
}

/** "Desfazer" no carrinho: devolve só o item que saiu, sobre o carrinho lido agora, e só se ele não voltou. */
export function desfazerRemocaoCarrinho(
  atual: Record<string, ItemCarrinhoPedido>,
  removido: ItemCarrinhoPedido,
): Record<string, ItemCarrinhoPedido> {
  if (atual[removido.id]) return atual;
  return { ...atual, [removido.id]: removido };
}

export function removerAdicionalCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  produtoId: string,
  adicionalId: string,
): Record<string, ItemCarrinhoPedido> {
  const produto = carrinho[produtoId];
  if (!produto?.adicionais) return carrinho;
  const adicionais = produto.adicionais.filter(item => item.id !== adicionalId);
  const { adicionais: _adicionais, ...semAdicionais } = produto;
  return {
    ...carrinho,
    [produtoId]: adicionais.length ? { ...produto, adicionais } : semAdicionais,
  };
}

export function valorItemCarrinho(item: ItemCarrinhoPedido) {
  return item.preco * item.qtd + (item.adicionais ?? []).reduce((total, adicional) => total + adicional.preco * adicional.qtd, 0);
}

export function quantidadeItemCarrinho(item: ItemCarrinhoPedido) {
  return item.qtd;
}

export function itensParaPedido(carrinho: Record<string, ItemCarrinhoPedido>): ItemPedidoCarrinho[] {
  return Object.values(carrinho).flatMap(item => [
    {
      produto_id: item.id,
      descricao: item.descricao,
      unidade: item.unidade,
      quantidade: item.qtd,
      preco: item.preco,
      ...(item.sem_gelo !== undefined ? { sem_gelo: item.sem_gelo } : {}),
    },
    ...(item.adicionais ?? []).map(adicional => ({
      produto_id: adicional.id,
      descricao: adicional.descricao,
      unidade: adicional.unidade,
      quantidade: adicional.qtd,
      preco: adicional.preco,
      produto_principal_id: item.id,
      produto_principal_descricao: item.descricao,
    })),
  ]);
}

function lerAdicionais(valor: unknown): AdicionalCarrinhoPedido[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const adicional = item as Record<string, unknown>;
    if (typeof adicional['id'] !== 'string' || typeof adicional['descricao'] !== 'string'
      || typeof adicional['unidade'] !== 'string' || typeof adicional['preco'] !== 'number'
      || !Number.isFinite(adicional['preco']) || typeof adicional['qtd'] !== 'number'
      || !Number.isInteger(adicional['qtd']) || adicional['qtd'] <= 0) return [];
    return [{
      id: adicional['id'],
      descricao: adicional['descricao'],
      unidade: adicional['unidade'],
      preco: adicional['preco'],
      qtd: adicional['qtd'],
      ...(typeof adicional['subcategoria'] === 'string' ? { subcategoria: adicional['subcategoria'] } : {}),
    }];
  });
}

export function lerCarrinhoPedido(salvo: string | null): Record<string, ItemCarrinhoPedido> {
  if (!salvo) return {};
  const valor: unknown = JSON.parse(salvo);
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return {};
  return Object.fromEntries(Object.entries(valor).flatMap(entrada => {
    if (!entrada[1] || typeof entrada[1] !== 'object' || Array.isArray(entrada[1])) return [];
    const item = entrada[1] as Record<string, unknown>;
    if (item['id'] !== entrada[0] || typeof item['descricao'] !== 'string' || typeof item['unidade'] !== 'string'
      || typeof item['preco'] !== 'number' || !Number.isFinite(item['preco'])
      || typeof item['qtd'] !== 'number' || !Number.isInteger(item['qtd']) || item['qtd'] <= 0) return [];
    const adicionais = lerAdicionais(item['adicionais']);
    const normalizado: ItemCarrinhoPedido = {
      id: item['id'],
      descricao: item['descricao'],
      unidade: item['unidade'],
      preco: item['preco'],
      qtd: item['qtd'],
      ...(typeof item['sem_gelo'] === 'boolean' ? { sem_gelo: item['sem_gelo'] } : {}),
      ...(adicionais.length ? { adicionais } : {}),
    };
    return [[entrada[0], normalizado]];
  }));
}
