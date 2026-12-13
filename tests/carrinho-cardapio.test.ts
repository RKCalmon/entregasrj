import { describe, expect, test } from 'bun:test';
import { chaveCarrinhoPedido, incluirItemCarrinho, lerCarrinhoPedido, removerItemCarrinho } from '../src/lib/carrinho-pedido';

const produto = { id: 'produto-1', descricao: 'Água', unidade: 'UN', preco: 5 };
describe('Produtos do cardápio no carrinho do delivery', () => {
  test('um clique inclui uma unidade no carrinho persistido', () => {
    const carrinho = lerCarrinhoPedido(JSON.stringify(incluirItemCarrinho({}, produto)));
    expect(carrinho['produto-1']).toEqual({ ...produto, qtd: 1 });
  });
  test('cliques repetidos aumentam a quantidade sem perder outros itens', () => {
    const anterior = incluirItemCarrinho({}, { ...produto, id: 'produto-2' });
    const carrinho = incluirItemCarrinho(incluirItemCarrinho(anterior, produto), produto);
    expect(carrinho['produto-1']?.qtd).toBe(2);
    expect(carrinho['produto-2']?.qtd).toBe(1);
  });
  test('estabelecimentos diferentes nunca compartilham o carrinho', () => {
    expect(chaveCarrinhoPedido('mazoli-id')).toBe('carrinho_pedido_mazoli-id');
    expect(chaveCarrinhoPedido('outra-id')).not.toBe(chaveCarrinhoPedido('mazoli-id'));
  });
  test('o preço escolhido e os itens anteriores são preservados', () => {
    const carrinho = incluirItemCarrinho(incluirItemCarrinho({}, produto), { ...produto, preco: 4 });
    expect(carrinho['produto-1']?.preco).toBe(5);
    expect(carrinho['produto-1']?.qtd).toBe(2);
  });
  test('excluir um item do carrinho mantém os demais', () => {
    const carrinho = incluirItemCarrinho(incluirItemCarrinho({}, produto), { ...produto, id: 'produto-2' });
    const removido = removerItemCarrinho(carrinho, 'produto-1');
    expect(removido['produto-1']).toBeUndefined();
    expect(removido['produto-2']?.qtd).toBe(1);
  });
  test('excluir o último item deixa o carrinho vazio', () => {
    const carrinho = incluirItemCarrinho({}, produto);
    expect(removerItemCarrinho(carrinho, 'produto-1')).toEqual({});
  });
});