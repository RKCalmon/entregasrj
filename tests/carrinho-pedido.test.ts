import { describe, expect, test } from 'bun:test';
import {
  atualizarPrecoDoItemDoPedido,
  chaveDoItemCarrinho,
  completarModoDoCarrinho,
  precoMudouNoCarrinhoAtual,
  incluirItemCarrinho,
  itensParaPedido,
  lerCarrinhoPedido,
  observacaoDoPedido,
  quantidadeDoProdutoNoCarrinho,
  valorItemCarrinho,
} from '../src/lib/carrinho-pedido';
import { chaveLinha } from '../src/lib/opcoes.shared';

const MASSA = 'massa-1';
const CERVEJA = 'cerveja-1';
const ESPAGUETE = { opcao_id: 'espaguete', quantidade: 1 };
const PENNE = { opcao_id: 'penne', quantidade: 1 };
const CAMARAO = { opcao_id: 'camarao', quantidade: 1 };
const massa = (escolhas = [ESPAGUETE, CAMARAO], preco = 36.9) => ({
  produto_id: MASSA, descricao: 'Monte sua massa', unidade: 'UN', preco, modo_preco: 'deposito' as const,
  escolhas, linhas: ['Massa: Espaguete', '+ Camarão'],
});

describe('carrinho: linhas por escolha', () => {
  test('a mesma massa duas vezes vira 1 linha com qtd 2, mesmo com as escolhas em outra ordem', () => {
    const carrinho = incluirItemCarrinho(incluirItemCarrinho({}, massa()), massa([CAMARAO, ESPAGUETE]));
    const linhas = Object.values(carrinho);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ produto_id: MASSA, qtd: 2, preco: 36.9 });
    expect(linhas[0]!.id).toBe(chaveLinha({ produtoId: MASSA, modo: 'deposito', escolhas: [ESPAGUETE, CAMARAO] }));
  });

  test('outra escolha, outra observação ou outro modo viram linhas separadas', () => {
    let carrinho = incluirItemCarrinho({}, massa());
    carrinho = incluirItemCarrinho(carrinho, massa([PENNE, CAMARAO]));
    carrinho = incluirItemCarrinho(carrinho, { ...massa(), observacao: 'sem sal' });
    carrinho = incluirItemCarrinho(carrinho, { ...massa(), modo_preco: 'loja' });
    expect(Object.values(carrinho).map((l) => l.qtd)).toEqual([1, 1, 1, 1]);
    expect(quantidadeDoProdutoNoCarrinho(carrinho, MASSA)).toBe(4);
  });

  test('a quantidade da folha entra de uma vez', () => {
    const carrinho = incluirItemCarrinho({}, massa(), 3);
    expect(Object.values(carrinho)[0]!.qtd).toBe(3);
  });

  test('valorItemCarrinho usa a prévia (preço unitário com os acréscimos) em centavos', () => {
    const carrinho = incluirItemCarrinho({}, massa(undefined, 39.9), 3);
    expect(valorItemCarrinho(Object.values(carrinho)[0]!)).toBe(119.7);
  });

  test('carrinho: formato antigo', () => {
    const antigo = '{"cerveja-1":{"id":"cerveja-1","descricao":"Cerveja","unidade":"UN","preco":8,"qtd":2}}';
    const linhas = Object.values(lerCarrinhoPedido(antigo));
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ produto_id: CERVEJA, qtd: 2, preco: 8, descricao: 'Cerveja' });
    // Sem o produto conhecido, o modo fica ausente e o servidor tenta os dois (pedido antigo).
    expect(linhas[0]!.modo_preco).toBeUndefined();
    expect(itensParaPedido(lerCarrinhoPedido(antigo))[0]).toEqual({
      produto_id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', quantidade: 2, preco: 8,
    });
  });

  test('carrinho: formato antigo com o produto conhecido ganha o modo pelo preço', () => {
    const antigo = JSON.stringify({
      [CERVEJA]: { id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', preco: 8, qtd: 2, sem_gelo: true },
      agua: { id: 'agua', descricao: 'Água', unidade: 'UN', preco: 4, qtd: 1 },
    });
    const produtos = [{ id: CERVEJA, preco_venda: 7, preco_loja: 8 }, { id: 'agua', preco_venda: 4, preco_loja: 5 }];
    const carrinho = lerCarrinhoPedido(antigo, produtos);
    const cerveja = Object.values(carrinho).find((l) => l.produto_id === CERVEJA)!;
    const agua = Object.values(carrinho).find((l) => l.produto_id === 'agua')!;
    expect(cerveja).toMatchObject({ modo_preco: 'loja', qtd: 2, sem_gelo: true });
    expect(agua).toMatchObject({ modo_preco: 'deposito', qtd: 1, id: chaveLinha({ produtoId: 'agua', modo: 'deposito' }) });
    // O carrinho lido continua lido igual (a chave nova é estável).
    expect(lerCarrinhoPedido(JSON.stringify(carrinho), produtos)).toEqual(carrinho);
  });

  test('o carrinho novo persiste escolhas, embalagem, observação e linhas', () => {
    const item = { ...massa(), embalagem_id: null, observacao: 'sem sal' };
    const salvo = JSON.stringify(incluirItemCarrinho({}, item, 2));
    const [linha] = Object.values(lerCarrinhoPedido(salvo));
    expect(linha).toMatchObject({ produto_id: MASSA, modo_preco: 'deposito', escolhas: [ESPAGUETE, CAMARAO],
                                  observacao: 'sem sal', linhas: ['Massa: Espaguete', '+ Camarão'], qtd: 2 });
  });

  test('itensParaPedido leva modo, embalagem, escolhas e observação, e os adicionais com produto_principal_id', () => {
    const carrinho = incluirItemCarrinho({}, {
      ...massa(), observacao: '  sem sal ',
      adicionais: [{ id: 'bacon', descricao: 'Bacon', unidade: 'UN', preco: 5, qtd: 1 }],
    });
    const engradado = incluirItemCarrinho(carrinho, {
      produto_id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', preco: 179.9, modo_preco: 'deposito', embalagem_id: 'emb-24',
    });
    const itens = itensParaPedido(engradado);
    expect(itens).toEqual([
      { produto_id: MASSA, descricao: 'Monte sua massa', unidade: 'UN', quantidade: 1, preco: 36.9, modo_preco: 'deposito',
        escolhas: [ESPAGUETE, CAMARAO], observacao: 'sem sal' },
      { produto_id: 'bacon', descricao: 'Bacon', unidade: 'UN', quantidade: 1, preco: 5,
        produto_principal_id: MASSA, produto_principal_descricao: 'Monte sua massa' },
      { produto_id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', quantidade: 1, preco: 179.9, modo_preco: 'deposito',
        embalagem_id: 'emb-24' },
    ]);
  });

  test('"sem gelo" com observação: o "(sem gelo)" entra na observação enviada, e a linha fica separada', () => {
    const gelada = { produto_id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', preco: 8, modo_preco: 'deposito' as const };
    let carrinho = incluirItemCarrinho({}, gelada);
    carrinho = incluirItemCarrinho(carrinho, { ...gelada, sem_gelo: true });
    carrinho = incluirItemCarrinho(carrinho, { ...gelada, sem_gelo: true, observacao: 'copo' });
    expect(Object.keys(carrinho)).toHaveLength(3);
    const itens = itensParaPedido(carrinho);
    expect(itens[0]).not.toHaveProperty('observacao');
    // Só sem gelo: continua como o pedido antigo (o banco grava "(sem gelo)").
    expect(itens[1]).toMatchObject({ sem_gelo: true });
    expect(itens[1]).not.toHaveProperty('observacao');
    // Sem gelo + observação: o banco só grava a observação, então ela leva o "(sem gelo)".
    expect(itens[2]).toMatchObject({ sem_gelo: true, observacao: '(sem gelo) copo' });
    // Nunca passa de 140 letras.
    expect(observacaoDoPedido({ sem_gelo: true, observacao: 'x'.repeat(140) })!.length).toBe(140);
  });

  test('chave da linha: sem modo e sem escolhas continua o id do produto (carrinho antigo)', () => {
    expect(chaveDoItemCarrinho({ produto_id: 'p' })).toBe('p');
    expect(chaveDoItemCarrinho({ produto_id: 'p', modo_preco: 'loja' })).toBe(chaveLinha({ produtoId: 'p', modo: 'loja' }));
  });

  test('o preço mudou: a linha (ou o adicional) do item recusado recebe o preço do servidor', () => {
    let carrinho = incluirItemCarrinho({}, {
      ...massa(), adicionais: [{ id: 'bacon', descricao: 'Bacon', unidade: 'UN', preco: 5, qtd: 1 }],
    });
    carrinho = incluirItemCarrinho(carrinho, { produto_id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', preco: 8 });
    const massaNova = atualizarPrecoDoItemDoPedido(carrinho, 0, 39.9, 'deposito');
    expect(massaNova?.anterior).toBe(36.9);
    expect(massaNova?.descricao).toBe('Monte sua massa');
    expect(Object.values(massaNova!.carrinho)[0]!.preco).toBe(39.9);
    const bacon = atualizarPrecoDoItemDoPedido(carrinho, 1, 6, null);
    expect(Object.values(bacon!.carrinho)[0]!.adicionais![0]!.preco).toBe(6);
    // Linha antiga sem modo: ganha o modo em que o servidor precificou.
    const cerveja = atualizarPrecoDoItemDoPedido(carrinho, 2, 7, 'deposito');
    const linhaCerveja = Object.values(cerveja!.carrinho).find((l) => l.produto_id === CERVEJA)!;
    expect(linhaCerveja).toMatchObject({ preco: 7, modo_preco: 'deposito' });
    expect(atualizarPrecoDoItemDoPedido(carrinho, 9, 1, null)).toBeNull();
  });
});

describe('correções da revisão da Task 7', () => {
  const produtos = [{ id: CERVEJA, preco_venda: 7, preco_loja: 8 }];
  const antigo = { id: CERVEJA, produto_id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', preco: 8, qtd: 2 };
  test('I2: carrinho antigo lido antes dos produtos ganha o modo quando eles chegam, e junta com a linha nova', () => {
    // Lido sem produtos: a linha antiga fica sem modo.
    let carrinho = lerCarrinhoPedido(JSON.stringify({ [CERVEJA]: { id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', preco: 8, qtd: 2 } }));
    expect(Object.values(carrinho)[0]!.modo_preco).toBeUndefined();
    // O cliente põe mais uma cerveja do modo loja (linha nova, com modo).
    carrinho = incluirItemCarrinho(carrinho, { produto_id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', preco: 8, modo_preco: 'loja' });
    expect(Object.keys(carrinho)).toHaveLength(2);
    // Os produtos chegam: uma linha só, com 3.
    const convertido = completarModoDoCarrinho(carrinho, produtos);
    const linhas = Object.values(convertido);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ produto_id: CERVEJA, modo_preco: 'loja', qtd: 3 });
  });
  test('I2: sem produtos, ou sem linha sem modo, devolve o mesmo carrinho (sem render a mais)', () => {
    const c = { [CERVEJA]: antigo };
    expect(completarModoDoCarrinho(c, [])).toBe(c);
    const comModo = incluirItemCarrinho({}, { produto_id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', preco: 8, modo_preco: 'loja' });
    expect(completarModoDoCarrinho(comModo, produtos)).toBe(comModo);
  });
  test('M5: "o preço mudou" que leva a linha para uma chave que já existe soma as quantidades', () => {
    let carrinho: ReturnType<typeof lerCarrinhoPedido> = { [CERVEJA]: antigo };
    carrinho = incluirItemCarrinho(carrinho, { produto_id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', preco: 8, modo_preco: 'loja' });
    // A linha antiga (índice 0) ganha o modo loja: a chave nova é a da linha que já existe.
    const r = atualizarPrecoDoItemDoPedido(carrinho, 0, 8.5, 'loja')!;
    const linhas = Object.values(r.carrinho);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ modo_preco: 'loja', qtd: 3, preco: 8.5 });
  });
  test('M7: o preço do servidor entra no carrinho de AGORA (o índice é do carrinho enviado)', () => {
    const agua = { produto_id: 'agua', descricao: 'Água', unidade: 'UN', preco: 4, modo_preco: 'deposito' as const };
    const cerv = { produto_id: CERVEJA, descricao: 'Cerveja', unidade: 'UN', preco: 8, modo_preco: 'loja' as const };
    const enviado = incluirItemCarrinho(incluirItemCarrinho({}, agua), cerv);
    // Durante a requisição o cliente tirou a água e pôs mais uma cerveja.
    const aguaId = Object.values(enviado).find((l) => l.produto_id === 'agua')!.id;
    const { [aguaId]: _fora, ...semAgua } = enviado;
    const atual = incluirItemCarrinho(semAgua, cerv);
    // O servidor diz que o item 1 do envio (a cerveja) custa 8,50.
    const r = precoMudouNoCarrinhoAtual(atual, enviado, 1, 8.5, 'loja');
    expect(Object.values(r)).toHaveLength(1);
    expect(Object.values(r)[0]).toMatchObject({ produto_id: CERVEJA, qtd: 2, preco: 8.5 });
    // Linha que saiu do carrinho durante a requisição: nada muda.
    expect(precoMudouNoCarrinhoAtual(semAgua, enviado, 0, 4.5, 'deposito')).toBe(semAgua);
  });
});
