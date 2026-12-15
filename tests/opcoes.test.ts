import { describe, expect, test } from 'bun:test';
import {
  chaveEscolhas,
  chaveLinha,
  conferirEscolhas,
  descricaoFiscal,
  gruposDoProduto,
  linhasDasEscolhas,
  precoAPartirDe,
  precoBase,
  previaPreco,
  rotuloPrecoBalcao,
  sinalDoAcrescimo,
  type CatalogoOpcoes,
  type EscolhaEnviada,
  type GrupoOpcoes,
  type Opcao,
  type RetratoEscolhas,
} from '../src/lib/opcoes.shared';

// O mesmo catálogo dos dados de teste da Task 2 (scripts/db-local/seed-bloco3.sql), no formato de
// catalogo_opcoes: os casos abaixo são os da seção "preço" de tests/pedido-opcoes.sql.
const id = (s: string) => `00000000-0000-0000-0000-${s}`;
const op = (s: string, nome: string, ordem: number, acrescimo = 0, precos: [string, number][] = []): Opcao => ({
  id: id(s), nome, ordem, acrescimo,
  precos: precos.map(([quando, valor]) => ({ quando_opcao_id: id(quando), acrescimo: valor })),
});
const grupo = (s: string, nome: string, minimo: number, maximo: number, opcoes: Opcao[],
               tipo: GrupoOpcoes['tipo'] = 'comum', permite_repetir = false): GrupoOpcoes => ({
  id: id(s), nome, instrucao: null, tipo, minimo, maximo, permite_repetir, opcoes,
});
const acompanhamentos = ['Alho', 'Alho poró', 'Azeitona', 'Bacon', 'Calabresa', 'Cebola', 'Champignon', 'Ervilha', 'Milho',
  'Mix de pimentões', 'Mussarela', 'Ovo de codorna', 'Presunto', 'Tomate']
  .map((nome, i) => op(`b3000000${1101 + i}`, nome, i + 1));
const tam = (p: number, m: number, g: number): [string, number][] =>
  [['b30000002001', p], ['b30000002002', m], ['b30000002003', g]];

const catalogo: CatalogoOpcoes = {
  regra_sabores: 'maior',
  grupos: [
    grupo('b30000000101', 'Massa', 1, 1, ['Espaguete', 'Fetuccine', 'Nhoque', 'Fusilli', 'Penne']
      .map((nome, i) => op(`b3000000${1001 + i}`, nome, i + 1))),
    grupo('b30000000102', 'Acompanhamentos', 0, 6, [...acompanhamentos,
      op('b30000001115', 'Camarão', 15, 7), op('b30000001116', 'Tiras de carne', 16, 7),
      op('b30000001117', 'Frango desfiado', 17, 3)]),
    grupo('b30000000103', 'Molho', 1, 1, ['Branco', 'Bolonhesa', 'Quatro queijos', 'Sugo']
      .map((nome, i) => op(`b3000000${1201 + i}`, nome, i + 1))),
    grupo('b30000000104', 'Parmesão', 1, 1, [op('b30000001301', 'Sim', 1), op('b30000001302', 'Não', 2)]),
    grupo('b30000000111', 'Tamanho', 1, 1, [op('b30000002001', 'Pequena', 1), op('b30000002002', 'Média', 2),
      op('b30000002003', 'Grande', 3)]),
    grupo('b30000000112', 'Sabores', 1, 2, [
      op('b30000002101', 'Camarão com catupiry', 1, 0, tam(48.9, 54.9, 62.9)),
      op('b30000002102', 'Presunto', 2, 0, tam(34.9, 40.9, 46.9)),
      op('b30000002103', 'Teste A', 3, 0, [['b30000002003', 40.95]]),
      op('b30000002104', 'Teste B', 4, 0, [['b30000002003', 33.9]]),
    ], 'sabores'),
    grupo('b30000000113', 'Borda', 0, 1, [op('b30000002201', 'Catupiry', 1, 0, tam(8.9, 11.9, 14.9))]),
    grupo('b30000000121', 'Transformar em trio?', 0, 1, [op('b30000003001', 'Sim', 1, 13)]),
    grupo('b30000000122', 'Sabor do refri', 1, 1, [op('b30000003101', 'Coca-Cola lata', 1)]),
  ],
  vinculos: [
    ['b30000000001', 'b30000000101', 1], ['b30000000001', 'b30000000102', 2], ['b30000000001', 'b30000000103', 3],
    ['b30000000001', 'b30000000104', 4], ['b30000000002', 'b30000000111', 1], ['b30000000002', 'b30000000112', 2],
    ['b30000000002', 'b30000000113', 3], ['b30000000003', 'b30000000121', 1],
    ['b30000000003', 'b30000000122', 2, 'b30000003001'],
  ].map(([p, g, ordem, dep]) => ({
    produto_id: id(p as string), grupo_id: id(g as string), ordem: ordem as number,
    depende_opcao_id: dep ? id(dep as string) : null,
  })),
  embalagens: [{ id: id('b30000000006'), produto_id: id('b30000000005'), nome: 'Engradado 24', unidades: 24,
                 preco: 179.9, preco_loja: null }],
};
const MASSA = id('b30000000001');
const PIZZA = id('b30000000002');
const HAMBURGUER = id('b30000000003');
const esc = (...s: string[]): EscolhaEnviada[] => s.map((x) => ({ opcao_id: id(x), quantidade: 1 }));
const massaExemplo = esc('b30000001005', 'b30000001101', 'b30000001104', 'b30000001109', 'b30000001114',
                         'b30000001115', 'b30000001117', 'b30000001204', 'b30000001301');
const pizzaExemplo = esc('b30000002003', 'b30000002101', 'b30000002102', 'b30000002201');
const comMedia: CatalogoOpcoes = { ...catalogo, regra_sabores: 'media' };

describe('previaPreco: a mesma conta do banco', () => {
  test('massa do exemplo 1: 29,90 + 7 + 3', () => {
    expect(previaPreco({ precoBase: 29.9, catalogo, produtoId: MASSA, escolhas: massaExemplo })).toBe(39.9);
  });
  test('pizza grande meio a meio com borda: maior 77,80 e media 69,80', () => {
    expect(previaPreco({ precoBase: 0, catalogo, produtoId: PIZZA, escolhas: pizzaExemplo })).toBe(77.8);
    expect(previaPreco({ precoBase: 0, catalogo: comMedia, produtoId: PIZZA, escolhas: pizzaExemplo })).toBe(69.8);
  });
  test('pizza média inteira de Presunto: 40,90 nas duas regras', () => {
    const e = esc('b30000002002', 'b30000002102');
    expect(previaPreco({ precoBase: 0, catalogo, produtoId: PIZZA, escolhas: e })).toBe(40.9);
    expect(previaPreco({ precoBase: 0, catalogo: comMedia, produtoId: PIZZA, escolhas: e })).toBe(40.9);
  });
  test('média 37,425 arredonda para 37,43', () => {
    const e = esc('b30000002003', 'b30000002103', 'b30000002104');
    expect(previaPreco({ precoBase: 0, catalogo: comMedia, produtoId: PIZZA, escolhas: e })).toBe(37.43);
  });
  test('combo com trio e Coca: 40,90; sem trio: 27,90', () => {
    expect(previaPreco({ precoBase: 27.9, catalogo, produtoId: HAMBURGUER, escolhas: esc('b30000003001', 'b30000003101') }))
      .toBe(40.9);
    expect(previaPreco({ precoBase: 27.9, catalogo, produtoId: HAMBURGUER, escolhas: [] })).toBe(27.9);
  });
});

describe('conferirEscolhas: as mesmas recusas do banco', () => {
  test('7 acompanhamentos', () => {
    expect(conferirEscolhas(catalogo, MASSA, [...massaExemplo, ...esc('b30000001106')]))
      .toBe('Acompanhamentos: escolha até 6.');
  });
  test('Coca sem o trio', () => {
    expect(conferirEscolhas(catalogo, HAMBURGUER, esc('b30000003101'))).toBe('Sabor do refri não vale para esta escolha.');
  });
  test('trio sem Coca', () => {
    expect(conferirEscolhas(catalogo, HAMBURGUER, esc('b30000003001'))).toBe('Sabor do refri: escolha 1.');
  });
  test('repetição, mínimo e opção indisponível', () => {
    expect(conferirEscolhas(catalogo, MASSA, [...esc('b30000001005', 'b30000001204', 'b30000001301'),
      { opcao_id: id('b30000001115'), quantidade: 2 }])).toBe('Acompanhamentos: não pode repetir Camarão.');
    expect(conferirEscolhas(catalogo, PIZZA, esc('b30000002003', 'b30000002102', 'b30000002102')))
      .toBe('Sabores: não pode repetir Presunto.');
    expect(conferirEscolhas(catalogo, MASSA, esc('b30000001101', 'b30000001204', 'b30000001301'))).toBe('Massa: escolha 1.');
    expect(conferirEscolhas(catalogo, PIZZA, esc('b30000002003'))).toBe('Sabores: escolha pelo menos 1.');
    expect(conferirEscolhas(catalogo, PIZZA, [])).toBe('Tamanho: escolha 1.');
    expect(conferirEscolhas(catalogo, HAMBURGUER, esc('b30000001005'))).toBe('Penne não está disponível.');
    expect(conferirEscolhas(catalogo, HAMBURGUER, [{ opcao_id: id('b30000003001'), quantidade: 0 }]))
      .toBe('Escolhas inválidas.');
  });
  test('tudo certo', () => {
    expect(conferirEscolhas(catalogo, MASSA, massaExemplo)).toBeNull();
    expect(conferirEscolhas(catalogo, PIZZA, pizzaExemplo)).toBeNull();
    expect(conferirEscolhas(catalogo, HAMBURGUER, [])).toBeNull();
    expect(conferirEscolhas(catalogo, HAMBURGUER, esc('b30000003001', 'b30000003101'))).toBeNull();
  });
  test('condição que não pode ser cumprida: o grupo nunca vale', () => {
    const semTrio: CatalogoOpcoes = {
      ...catalogo, vinculos: catalogo.vinculos.filter((v) => v.grupo_id !== id('b30000000121')),
    };
    expect(conferirEscolhas(semTrio, HAMBURGUER, [])).toBeNull();
    expect(conferirEscolhas(semTrio, HAMBURGUER, esc('b30000003101'))).toBe('Sabor do refri não vale para esta escolha.');
    expect(gruposDoProduto(semTrio, HAMBURGUER, esc('b30000003001')).map((g) => g.nome)).toEqual([]);
  });
});

describe('gruposDoProduto', () => {
  test('hambúrguer sem trio não mostra o sabor do refri', () => {
    expect(gruposDoProduto(catalogo, HAMBURGUER, []).map((g) => g.nome)).toEqual(['Transformar em trio?']);
  });
  test('com o trio, o sabor do refri aparece depois', () => {
    expect(gruposDoProduto(catalogo, HAMBURGUER, esc('b30000003001')).map((g) => g.nome))
      .toEqual(['Transformar em trio?', 'Sabor do refri']);
  });
  test('massa: os 4 grupos na ordem', () => {
    expect(gruposDoProduto(catalogo, MASSA, []).map((g) => g.nome))
      .toEqual(['Massa', 'Acompanhamentos', 'Molho', 'Parmesão']);
  });
});

describe('preço base e "a partir de"', () => {
  const brahma = { preco_venda: 7.99, preco_loja: 8.5 };
  test('produto e embalagem nos dois modos', () => {
    expect(precoBase(brahma, 'deposito')).toBe(7.99);
    expect(precoBase(brahma, 'loja')).toBe(8.5);
    expect(precoBase({ preco_venda: 7.99, preco_loja: null }, 'loja')).toBe(7.99);
    expect(precoBase(brahma, 'loja', catalogo.embalagens[0])).toBe(179.9);
    expect(precoBase(brahma, 'loja', { ...catalogo.embalagens[0], preco_loja: 189.9 })).toBe(189.9);
  });
  test('o menor preço possível', () => {
    expect(precoAPartirDe(catalogo, { id: MASSA, preco_venda: 29.9, preco_loja: null })).toBe(29.9);
    expect(precoAPartirDe(catalogo, { id: HAMBURGUER, preco_venda: 27.9, preco_loja: null })).toBe(27.9);
    // Pizza: o tamanho decide o preço do sabor; o menor que dá um preço válido é Grande + Teste B.
    expect(precoAPartirDe(catalogo, { id: PIZZA, preco_venda: 0, preco_loja: null })).toBe(33.9);
    const semTestes: CatalogoOpcoes = {
      ...catalogo,
      grupos: catalogo.grupos.map((g) => g.tipo === 'sabores'
        ? { ...g, opcoes: g.opcoes.filter((o) => !o.nome.startsWith('Teste')) } : g),
    };
    expect(precoAPartirDe(semTestes, { id: PIZZA, preco_venda: 0, preco_loja: null })).toBe(34.9);
  });
});

describe('chaves do carrinho', () => {
  test('chaveEscolhas independe da ordem', () => {
    expect(chaveEscolhas(esc('b30000001005', 'b30000001101'))).toBe(chaveEscolhas(esc('b30000001101', 'b30000001005')));
    expect(chaveEscolhas([{ opcao_id: 'b', quantidade: 1 }, { opcao_id: 'a', quantidade: 2 }])).toBe('ax2|bx1');
    expect(chaveEscolhas([])).toBe('');
  });
  test('chaveLinha muda com a observação, as escolhas e a embalagem', () => {
    const base = { produtoId: MASSA, modo: 'deposito', escolhas: massaExemplo };
    expect(chaveLinha(base)).not.toBe(chaveLinha({ ...base, observacao: 'sem cebola' }));
    expect(chaveLinha(base)).toBe(chaveLinha({ ...base, observacao: '  ' }));
    expect(chaveLinha(base)).not.toBe(chaveLinha({ ...base, escolhas: esc('b30000001004') }));
    expect(chaveLinha({ produtoId: 'x', modo: 'deposito' })).not.toBe(chaveLinha({ produtoId: 'x', modo: 'deposito', embalagemId: 'e' }));
  });
});

const retratoPizza: RetratoEscolhas = {
  v: 1, preco_base: 0, embalagem: null, regra_sabores: 'maior', acrescimo: 77.8,
  grupos: [
    { grupo_id: id('b30000000111'), nome: 'Tamanho', tipo: 'comum', valor: 0,
      opcoes: [{ opcao_id: id('b30000002003'), nome: 'Grande', quantidade: 1, acrescimo: 0, produto_id: null }] },
    { grupo_id: id('b30000000112'), nome: 'Sabores', tipo: 'sabores', valor: 62.9, opcoes: [
      { opcao_id: id('b30000002101'), nome: 'Camarão com catupiry', quantidade: 1, acrescimo: 62.9, produto_id: null },
      { opcao_id: id('b30000002102'), nome: 'Presunto', quantidade: 1, acrescimo: 46.9, produto_id: null }] },
    { grupo_id: id('b30000000113'), nome: 'Borda', tipo: 'comum', valor: 14.9,
      opcoes: [{ opcao_id: id('b30000002201'), nome: 'Catupiry', quantidade: 1, acrescimo: 14.9, produto_id: null }] },
  ],
};

describe('texto das escolhas', () => {
  test('pizza meio a meio, sem valor em reais', () => {
    const linhas = linhasDasEscolhas(retratoPizza, 'bem passada');
    expect(linhas).toContain('1/2 Camarão com catupiry / 1/2 Presunto');
    expect(linhas).toContain('Tamanho: Grande');
    expect(linhas).toContain('+ Catupiry');
    expect(linhas[linhas.length - 1]).toBe('OBS: bem passada');
    expect(linhas.some((l) => l.includes('R$'))).toBe(false);
  });
  test('três sabores, embalagem e sem retrato', () => {
    const tres: RetratoEscolhas = { ...retratoPizza, grupos: [{ ...retratoPizza.grupos[1], opcoes: [
      ...retratoPizza.grupos[1].opcoes,
      { opcao_id: 'x', nome: 'Teste A', quantidade: 1, acrescimo: 40.95, produto_id: null }] }] };
    expect(linhasDasEscolhas(tres)).toEqual(['1/3 Camarão com catupiry / 1/3 Presunto / 1/3 Teste A']);
    const engradado: RetratoEscolhas = { v: 1, preco_base: 179.9, embalagem: { id: 'e', nome: 'Engradado 24', unidades: 24 },
      regra_sabores: null, grupos: [], acrescimo: 0 };
    expect(linhasDasEscolhas(engradado)).toEqual(['Engradado 24 (24 un)']);
    expect(linhasDasEscolhas(null)).toEqual([]);
    expect(linhasDasEscolhas(null, 'sem gelo')).toEqual(['OBS: sem gelo']);
  });
  test('descricaoFiscal junta e corta em 120 sem reticências (o "…" está fora do Latin-1 da SEFAZ)', () => {
    expect(descricaoFiscal('Pizza', retratoPizza)).toBe('Pizza, Grande, 1/2 Camarão com catupiry / 1/2 Presunto, Catupiry');
    expect(descricaoFiscal('Coca lata', null)).toBe('Coca lata');
    const longa = descricaoFiscal('x'.repeat(200), null);
    expect(longa).toBe('x'.repeat(120));
    expect(longa.includes('…')).toBe(false);
  });
  test('descricaoFiscal: corte sem vírgula nem espaço no fim', () => {
    // O corte em 120 cai logo depois de ", ": sai sem a vírgula e sem o espaço.
    const d = descricaoFiscal('a'.repeat(118) + ', bbbb', null);
    expect(d).toBe('a'.repeat(118));
    const d2 = descricaoFiscal('a'.repeat(119) + ', bbbb', null);
    expect(d2).toBe('a'.repeat(119));
  });
  test('descricaoFiscal: normaliza para Latin-1 e não parte par substituto', () => {
    expect(descricaoFiscal('Pizza – “especial” … ok', null)).toBe('Pizza - "especial" ... ok');
    // Emoji (par substituto) no ponto do corte: some inteiro, nada de meio caractere.
    const e = descricaoFiscal('x'.repeat(119) + '😀yy', null);
    expect(e).toBe('x'.repeat(119) + 'y');
    for (const ch of e) expect(ch.codePointAt(0)!).toBeLessThanOrEqual(0xff);
    // Acentos do português (já em Latin-1) ficam.
    expect(descricaoFiscal('Pão de açúcar, Ñandú', null)).toBe('Pão de açúcar, Ñandú');
    // Letra fora do Latin-1 com acento decomposto vira a letra base.
    expect(descricaoFiscal('Crème brûlée ŝ', null)).toBe('Crème brûlée s');
  });
});

describe('ajustes do uso real', () => {
  const trio = (nome: string, acrescimo: number): RetratoEscolhas => ({
    v: 1, preco_base: 30, embalagem: null, regra_sabores: null, acrescimo,
    grupos: [{ grupo_id: id('c00000000001'), nome: 'Transformar em trio?', tipo: 'comum', valor: acrescimo,
      opcoes: [{ opcao_id: id('c00000000002'), nome, quantidade: 1, acrescimo, produto_id: null }] }],
  });
  test('opção Sim/Não com acréscimo sai com o nome do grupo, não "+ Sim"', () => {
    expect(linhasDasEscolhas(trio('Sim', 12))).toEqual(['Transformar em trio?: Sim']);
    expect(linhasDasEscolhas(trio('sim', 12))).toEqual(['Transformar em trio?: sim']);
    expect(linhasDasEscolhas(trio('Não', 0))).toEqual(['Transformar em trio?: Não']);
    expect(linhasDasEscolhas(trio('NAO', 1))).toEqual(['Transformar em trio?: NAO']);
    // Outras opções com acréscimo seguem como "+ <Opção>".
    expect(linhasDasEscolhas(retratoPizza)).toContain('+ Catupiry');
  });
  test('descricaoFiscal: Sim/Não sai com o grupo mesmo sem comGrupo', () => {
    expect(descricaoFiscal('Hambúrguer', trio('Sim', 12))).toBe('Hambúrguer, Transformar em trio?: Sim');
  });
  test('descricaoFiscal: corta na fronteira da palavra dentro do limite', () => {
    const d = descricaoFiscal('a'.repeat(115) + ' Parmesão', null);
    expect(d).toBe('a'.repeat(115));
    const d2 = descricaoFiscal('Pizza, ' + 'b'.repeat(100) + ', Parmesão ralado', null, 115);
    expect(d2).toBe('Pizza, ' + 'b'.repeat(100));
    // Sem espaço por dentro (só no começo): nunca vazio, corte seco.
    expect(descricaoFiscal(' ' + 'x'.repeat(200), null)).toBe(' ' + 'x'.repeat(119));
    expect(descricaoFiscal(', ' + 'y'.repeat(200), null, 10)).toBe(', ' + 'y'.repeat(8));
    // Palavra que acaba exatamente no limite fica inteira.
    expect(descricaoFiscal('a'.repeat(115) + ' bbbb ccc', null)).toBe('a'.repeat(115) + ' bbbb');
  });
});

describe('preço no balcão (produto que só tem preço nas opções)', () => {
  test('base 0 com opções: "a partir de" o menor total obrigatório', () => {
    expect(rotuloPrecoBalcao(catalogo, { id: PIZZA, preco_venda: 0 })).toBe('a partir de R$\u00a033,90');
  });
  test('base 0 com opções que não dão preço: "escolher"', () => {
    const vazio: CatalogoOpcoes = { ...catalogo, grupos: catalogo.grupos.map((g) => ({ ...g, opcoes: g.opcoes.map((o) => ({ ...o, acrescimo: 0, precos: [] })) })) };
    expect(rotuloPrecoBalcao(vazio, { id: PIZZA, preco_venda: 0 })).toBe('escolher');
  });
  test('com preço base: o preço', () => {
    expect(rotuloPrecoBalcao(catalogo, { id: MASSA, preco_venda: 29.9 })).toBe('R$\u00a029,90');
    expect(rotuloPrecoBalcao(undefined, { id: 'x', preco_venda: 5 })).toBe('R$\u00a05,00');
    expect(rotuloPrecoBalcao(catalogo, { id: 'sem-opcoes', preco_venda: 0 })).toBe('R$\u00a00,00');
  });
  test('sinal do acréscimo: sem "+" no grupo obrigatório de produto com base 0', () => {
    expect(sinalDoAcrescimo(0, { minimo: 1 })).toBe('');
    expect(sinalDoAcrescimo(0, { minimo: 0 })).toBe('+ ');
    expect(sinalDoAcrescimo(29.9, { minimo: 1 })).toBe('+ ');
  });
});
