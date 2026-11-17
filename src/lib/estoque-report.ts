type ProdutoEstoque = {
  estoque_atual: number | string | null;
  estoque_minimo: number | string | null;
  preco_custo: number | string | null;
  preco_venda: number | string | null;
  preco_loja: number | string | null;
};

export function calcularTotaisEstoque(produtos: readonly ProdutoEstoque[]) {
  return produtos.reduce((totais, produto) => {
    const quantidade = Number(produto.estoque_atual ?? 0);
    totais.valorCusto += quantidade * Number(produto.preco_custo ?? 0);
    totais.valorEstoque += quantidade * Number(produto.preco_venda ?? 0);
    totais.valorLoja += quantidade * Number(produto.preco_loja ?? 0);
    if (quantidade <= Number(produto.estoque_minimo ?? 0)) totais.abaixo += 1;
    return totais;
  }, { valorCusto: 0, valorEstoque: 0, valorLoja: 0, abaixo: 0 });
}