import { describe, expect, test } from 'bun:test';
import { chaveCarrinhoPedido, definirQuantidadeCarrinho, desfazerRemocaoCarrinho, incluirItemCarrinho, itensParaPedido, lerCarrinhoPedido, quantidadeItemCarrinho, removerAdicionalCarrinho, removerItemCarrinho, valorItemCarrinho } from '../src/lib/carrinho-pedido';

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
  test('um ou mais adicionais ficam vinculados ao produto principal e somam no total', () => {
    const carrinho = incluirItemCarrinho({}, { ...produto, descricao: 'Hambúrguer', preco: 20, adicionais: [
      { id: 'bacon', descricao: 'Bacon', unidade: 'UN', preco: 5, qtd: 1, subcategoria: 'Adicional' },
      { id: 'queijo', descricao: 'Queijo', unidade: 'UN', preco: 4, qtd: 1, subcategoria: 'Adicional' },
    ] });
    expect(carrinho['produto-1']?.adicionais?.map(item => item.id)).toEqual(['bacon', 'queijo']);
    expect(valorItemCarrinho(carrinho['produto-1']!)).toBe(29);
    expect(quantidadeItemCarrinho(carrinho['produto-1']!)).toBe(1);
  });
  test('adicionais persistem e são enviados ligados ao produto principal', () => {
    const salvo = incluirItemCarrinho({}, { ...produto, descricao: 'Hambúrguer', preco: 20, adicionais: [{ id: 'bacon', descricao: 'Bacon', unidade: 'UN', preco: 5, qtd: 1 }] });
    const itens = itensParaPedido(lerCarrinhoPedido(JSON.stringify(salvo)));
    expect(itens).toHaveLength(2);
    expect(itens[1]).toMatchObject({ produto_id: 'bacon', produto_principal_id: 'produto-1', produto_principal_descricao: 'Hambúrguer', preco: 5 });
  });
  test('excluir o produto principal remove também seus adicionais', () => {
    const carrinho = incluirItemCarrinho({}, { ...produto, adicionais: [{ id: 'bacon', descricao: 'Bacon', unidade: 'UN', preco: 5, qtd: 1 }] });
    expect(removerItemCarrinho(carrinho, 'produto-1')).toEqual({});
  });
  test('é possível excluir somente um adicional sem perder o produto principal', () => {
    const carrinho = incluirItemCarrinho({}, { ...produto, adicionais: [{ id: 'bacon', descricao: 'Bacon', unidade: 'UN', preco: 5, qtd: 1 }] });
    const atualizado = removerAdicionalCarrinho(carrinho, 'produto-1', 'bacon');
    expect(atualizado['produto-1']?.adicionais).toBeUndefined();
    expect(valorItemCarrinho(atualizado['produto-1']!)).toBe(5);
  });
});

describe('Quantidade digitada ou no contador do carrinho', () => {
  const comAdicional = { 'produto-1': { ...produto, qtd: 1, adicionais: [{ id: 'bacon', descricao: 'Bacon', unidade: 'UN', preco: 3, qtd: 1 }] } };
  test('qtd 3 muda só a quantidade e mantém os adicionais', () => {
    const atualizado = definirQuantidadeCarrinho(comAdicional, 'produto-1', 3);
    expect(atualizado['produto-1']).toEqual({ ...comAdicional['produto-1'], qtd: 3 });
    expect(atualizado['produto-1']?.adicionais).toBe(comAdicional['produto-1'].adicionais);
    expect(comAdicional['produto-1'].qtd).toBe(1);
  });
  test('qtd 0 e qtd -1 tiram o item', () => {
    expect(definirQuantidadeCarrinho(comAdicional, 'produto-1', 0)['produto-1']).toBeUndefined();
    expect(definirQuantidadeCarrinho(comAdicional, 'produto-1', -1)).toEqual({});
  });
  test('2.7 vira 2', () => {
    expect(definirQuantidadeCarrinho(comAdicional, 'produto-1', 2.7)['produto-1']?.qtd).toBe(2);
  });
  test('id ausente devolve o mesmo objeto', () => {
    expect(definirQuantidadeCarrinho(comAdicional, 'outro', 4)).toBe(comAdicional);
  });
});

describe('Desfazer a saída de um item do carrinho', () => {
  const agua = { ...produto, qtd: 2, adicionais: [{ id: 'gelo', descricao: 'Gelo', unidade: 'UN', preco: 1, qtd: 1 }] };
  test('devolve só o item que saiu e mantém o que entrou depois', () => {
    const atual = { 'produto-2': { ...produto, id: 'produto-2', qtd: 1 } };
    const desfeito = desfazerRemocaoCarrinho(atual, agua);
    expect(desfeito).toEqual({ 'produto-2': atual['produto-2'], 'produto-1': agua });
    expect(atual['produto-1']).toBeUndefined();
  });
  test('não traz de volta outros itens tirados depois', () => {
    const desfeito = desfazerRemocaoCarrinho({}, agua);
    expect(Object.keys(desfeito)).toEqual(['produto-1']);
  });
  test('se o item já voltou ao carrinho, nada muda', () => {
    const atual = { 'produto-1': { ...produto, qtd: 5 } };
    expect(desfazerRemocaoCarrinho(atual, agua)).toBe(atual);
  });
});
