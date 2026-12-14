/**
 * Resposta imediata da tela da venda (Bloco 2, Task 3): o item entra no cache antes da
 * chamada a venda_item_adicionar, pela mesma regra de preço do banco. O banco decide o preço
 * de verdade; a consulta é recarregada depois de cada chamada.
 */
export type ModoPreco = "deposito" | "loja";

export type ItemVenda = {
  id: string;
  produto_id: string;
  quantidade: number;
  preco_unitario: number;
  produto?: { descricao: string; codigo: string | null; estoque_atual: number };
};

export type ProdutoVenda = {
  id: string;
  descricao: string;
  codigo: string | null;
  estoque_atual: number;
  preco_venda: number;
  preco_loja: number | null;
};

/** Prefixo do id de uma linha que ainda não voltou do banco. */
export const PREFIXO_OTIMISTA = "otimista:";

/** Mesma regra de venda_item_adicionar: preco_loja no modo loja quando > 0, senão preco_venda. */
export function precoDoItem(p: { preco_venda: number; preco_loja: number | null }, modo: ModoPreco): number {
  const loja = Number(p.preco_loja ?? 0);
  return modo === "loja" && loja > 0 ? loja : Number(p.preco_venda);
}

/** Soma 1 na linha do mesmo produto e preço, ou acrescenta uma linha provisória. */
export function adicionarItemOtimista(itens: ItemVenda[], produto: ProdutoVenda, modo: ModoPreco): ItemVenda[] {
  const preco = precoDoItem(produto, modo);
  const i = itens.findIndex((x) => x.produto_id === produto.id && Number(x.preco_unitario) === preco);
  if (i >= 0) return itens.map((x, k) => (k === i ? { ...x, quantidade: Number(x.quantidade) + 1 } : x));
  return [...itens, {
    id: `${PREFIXO_OTIMISTA}${produto.id}:${preco}`,
    produto_id: produto.id,
    quantidade: 1,
    preco_unitario: preco,
    produto: { descricao: produto.descricao, codigo: produto.codigo, estoque_atual: Number(produto.estoque_atual) },
  }];
}

/** Aviso (sem bloquear) quando a venda pede mais do que o estoque do sistema. */
export function avisoEstoque(quantidadeNaVenda: number, estoqueSistema: number): string | null {
  return Number(quantidadeNaVenda) > Number(estoqueSistema) ? `estoque do sistema: ${Number(estoqueSistema)}` : null;
}
