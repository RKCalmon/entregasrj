import { describe, expect, test } from 'bun:test';
import { estadoDaFolha, podarEscolhas, retratoDaPrevia, rotuloAdicionar } from '../src/components/EscolhasSheet';
import { estadoDoCatalogo, montarCatalogoOpcoes, temEscolhas } from '../src/lib/opcoes-catalogo';
import { apararObservacao } from '../src/lib/venda-otimista';
import type { CatalogoOpcoes, EscolhaEnviada, GrupoOpcoes, Opcao } from '../src/lib/opcoes.shared';

// Parte do catálogo de teste da Task 2 (scripts/db-local/seed-bloco3.sql): massa e hambúrguer.
const id = (s: string) => `00000000-0000-0000-0000-${s}`;
const op = (s: string, nome: string, ordem: number, acrescimo = 0): Opcao => ({ id: id(s), nome, ordem, acrescimo, precos: [] });
const grupo = (s: string, nome: string, minimo: number, maximo: number, opcoes: Opcao[]): GrupoOpcoes => ({
  id: id(s), nome, instrucao: null, tipo: 'comum', minimo, maximo, permite_repetir: false, opcoes,
});
const acompanhamentos = ['Alho', 'Alho poró', 'Azeitona', 'Bacon', 'Calabresa', 'Cebola', 'Champignon']
  .map((nome, i) => op(`b3000000${1101 + i}`, nome, i + 1));

const catalogo: CatalogoOpcoes = {
  regra_sabores: 'maior',
  grupos: [
    grupo('b30000000101', 'Massa', 1, 1, [op('b30000001001', 'Espaguete', 1), op('b30000001005', 'Penne', 5)]),
    grupo('b30000000102', 'Acompanhamentos', 0, 6, [...acompanhamentos, op('b30000001115', 'Camarão', 15, 7)]),
    grupo('b30000000121', 'Transformar em trio?', 0, 1, [op('b30000003001', 'Sim', 1, 13)]),
    grupo('b30000000122', 'Sabor do refri', 1, 1, [op('b30000003101', 'Coca-Cola lata', 1)]),
  ],
  vinculos: [
    { produto_id: id('b30000000001'), grupo_id: id('b30000000101'), ordem: 1, depende_opcao_id: null },
    { produto_id: id('b30000000001'), grupo_id: id('b30000000102'), ordem: 2, depende_opcao_id: null },
    { produto_id: id('b30000000003'), grupo_id: id('b30000000121'), ordem: 1, depende_opcao_id: null },
    { produto_id: id('b30000000003'), grupo_id: id('b30000000122'), ordem: 2, depende_opcao_id: id('b30000003001') },
  ],
  embalagens: [{ id: id('b30000000006'), produto_id: id('b30000000005'), nome: 'Engradado 24', unidades: 24,
                 preco: 179.9, preco_loja: null }],
};
const MASSA = id('b30000000001');
const HAMBURGUER = id('b30000000003');
const esc = (...s: string[]): EscolhaEnviada[] => s.map((x) => ({ opcao_id: id(x), quantidade: 1 }));

describe('estadoDaFolha', () => {
  test('massa com 6 acompanhamentos: Acompanhamentos fica cheio', () => {
    const e = esc('b30000001005', 'b30000001101', 'b30000001102', 'b30000001103', 'b30000001104', 'b30000001105', 'b30000001115');
    const estado = estadoDaFolha(catalogo, MASSA, e, 29.9);
    expect(estado.cheios).toContain(id('b30000000102'));
    expect(estado.mensagem).toBeNull();
    expect(estado.previa).toBe(36.9);
    expect(estado.grupos.map((g) => g.nome)).toEqual(['Massa', 'Acompanhamentos']);
  });
  test('massa com 5 acompanhamentos: ainda não está cheio', () => {
    const e = esc('b30000001005', 'b30000001101', 'b30000001102', 'b30000001103', 'b30000001104', 'b30000001105');
    expect(estadoDaFolha(catalogo, MASSA, e, 29.9).cheios).not.toContain(id('b30000000102'));
  });
  test('hambúrguer: marcar o trio faz aparecer o Sabor do refri, e ele é obrigatório', () => {
    const sem = estadoDaFolha(catalogo, HAMBURGUER, [], 27.9);
    expect(sem.grupos.map((g) => g.nome)).toEqual(['Transformar em trio?']);
    expect(sem.mensagem).toBeNull();
    expect(sem.previa).toBe(27.9);
    const com = estadoDaFolha(catalogo, HAMBURGUER, esc('b30000003001'), 27.9);
    expect(com.grupos.map((g) => g.nome)).toEqual(['Transformar em trio?', 'Sabor do refri']);
    expect(com.mensagem).toBe('Sabor do refri: escolha 1.');
    expect(com.previa).toBe(40.9);
    expect(estadoDaFolha(catalogo, HAMBURGUER, esc('b30000003001', 'b30000003101'), 27.9).mensagem).toBeNull();
  });
  test('sem preço base, a prévia é só o acréscimo', () => {
    expect(estadoDaFolha(catalogo, HAMBURGUER, esc('b30000003001', 'b30000003101')).previa).toBe(13);
  });
});

describe('podarEscolhas', () => {
  test('desmarcar o trio tira a Coca escolhida', () => {
    expect(podarEscolhas(catalogo, HAMBURGUER, esc('b30000003101'))).toEqual([]);
    expect(podarEscolhas(catalogo, HAMBURGUER, esc('b30000003001', 'b30000003101'))).toEqual(esc('b30000003001', 'b30000003101'));
  });
});

describe('retratoDaPrevia', () => {
  test('grupos que valem, com nomes e acréscimos, para o texto da linha provisória', () => {
    const r = retratoDaPrevia(catalogo, HAMBURGUER, esc('b30000003001', 'b30000003101'), null);
    expect(r?.grupos.map((g) => g.nome)).toEqual(['Transformar em trio?', 'Sabor do refri']);
    expect(r?.grupos[0].opcoes[0]).toMatchObject({ nome: 'Sim', acrescimo: 13, quantidade: 1 });
    expect(retratoDaPrevia(catalogo, HAMBURGUER, [], null)).toBeNull();
    expect(retratoDaPrevia(catalogo, id('b30000000005'), [], catalogo.embalagens[0])?.embalagem)
      .toEqual({ id: id('b30000000006'), nome: 'Engradado 24', unidades: 24 });
  });
});

describe('montarCatalogoOpcoes: as linhas das tabelas no formato de catalogo_opcoes', () => {
  const dep = 'dep';
  const linhas = {
    regra_sabores: 'media' as const,
    grupos: [
      { id: 'g1', deposito_id: dep, nome: 'Tamanho', instrucao: null, tipo: 'comum', minimo: 1, maximo: 1, permite_repetir: false, ativo: true },
      { id: 'g2', deposito_id: dep, nome: 'Sabores', instrucao: 'Até 2', tipo: 'sabores', minimo: 1, maximo: 2, permite_repetir: false, ativo: true },
      { id: 'g3', deposito_id: dep, nome: 'Desligado', instrucao: null, tipo: 'comum', minimo: 0, maximo: 1, permite_repetir: false, ativo: false },
    ],
    opcoes: [
      { id: 'o1', deposito_id: dep, grupo_id: 'g1', nome: 'Grande', ordem: 2, ativo: true, acrescimo: '0' },
      { id: 'o0', deposito_id: dep, grupo_id: 'g1', nome: 'Pequena', ordem: 1, ativo: true, acrescimo: '0' },
      { id: 'o9', deposito_id: dep, grupo_id: 'g1', nome: 'Inativa', ordem: 3, ativo: false, acrescimo: '0' },
      { id: 'o2', deposito_id: dep, grupo_id: 'g2', nome: 'Presunto', ordem: 1, ativo: true, acrescimo: '1.50' },
      { id: 'o3', deposito_id: dep, grupo_id: 'g3', nome: 'X', ordem: 1, ativo: true, acrescimo: '0' },
    ],
    precos: [
      { opcao_id: 'o2', quando_opcao_id: 'o1', acrescimo: '46.90', deposito_id: dep },
      { opcao_id: 'o2', quando_opcao_id: 'o9', acrescimo: '99', deposito_id: dep },
    ],
    vinculos: [
      { produto_id: 'p1', grupo_id: 'g2', ordem: 2, depende_opcao_id: null, deposito_id: dep },
      { produto_id: 'p1', grupo_id: 'g1', ordem: 1, depende_opcao_id: null, deposito_id: dep },
      { produto_id: 'p1', grupo_id: 'g3', ordem: 3, depende_opcao_id: null, deposito_id: dep },
    ],
    embalagens: [
      { id: 'e1', deposito_id: dep, produto_id: 'p2', nome: 'Engradado', unidades: 24, preco: '179.90', preco_loja: null, ativo: true, ordem: 0 },
      { id: 'e2', deposito_id: dep, produto_id: 'p2', nome: 'Velho', unidades: 12, preco: '90', preco_loja: null, ativo: false, ordem: 0 },
    ],
  };
  const c = montarCatalogoOpcoes(linhas);
  test('só ativos, opções em ordem, valores numéricos', () => {
    expect(c.regra_sabores).toBe('media');
    expect(c.grupos.map((g) => g.id)).toEqual(['g2', 'g1']);
    expect(c.grupos.find((g) => g.id === 'g1')?.opcoes.map((o) => o.id)).toEqual(['o0', 'o1']);
    const presunto = c.grupos.find((g) => g.id === 'g2')!.opcoes[0];
    expect(presunto.acrescimo).toBe(1.5);
    expect(presunto.precos).toEqual([{ quando_opcao_id: 'o1', acrescimo: 46.9 }]);
    expect(c.vinculos.map((v) => v.grupo_id)).toEqual(['g1', 'g2']);
    expect(c.embalagens).toEqual([{ id: 'e1', produto_id: 'p2', nome: 'Engradado', unidades: 24, preco: 179.9, preco_loja: null }]);
  });
  test('temEscolhas: produto com grupo ligado ou embalagem', () => {
    expect(temEscolhas(c, 'p1')).toBe(true);
    expect(temEscolhas(c, 'p2')).toBe(true);
    expect(temEscolhas(c, 'p3')).toBe(false);
    expect(temEscolhas(undefined, 'p1')).toBe(false);
  });
});

describe('estadoDoCatalogo: só o catálogo pronto libera os botões de produto', () => {
  test('sucesso, carregando, consulta desligada e erro', () => {
    expect(estadoDoCatalogo({ status: 'success', fetchStatus: 'idle' }, 'dep')).toBe('pronto');
    expect(estadoDoCatalogo({ status: 'success', fetchStatus: 'fetching' }, 'dep')).toBe('pronto');
    expect(estadoDoCatalogo({ status: 'pending', fetchStatus: 'fetching' }, 'dep')).toBe('carregando');
    expect(estadoDoCatalogo({ status: 'pending', fetchStatus: 'idle' }, null)).toBe('sem-loja');
    expect(estadoDoCatalogo({ status: 'pending', fetchStatus: 'idle' }, undefined)).toBe('sem-loja');
    expect(estadoDoCatalogo({ status: 'error', fetchStatus: 'idle' }, 'dep')).toBe('erro');
  });
});

describe('botão de confirmar e observação', () => {
  test('o botão mostra o total da linha (prévia × quantidade)', () => {
    expect(rotuloAdicionar(36.9, 1).replace(/\s/g, ' ')).toBe('Adicionar · R$ 36,90');
    expect(rotuloAdicionar(36.9, 3).replace(/\s/g, ' ')).toBe('Adicionar · R$ 110,70');
    expect(rotuloAdicionar(0.1, 3).replace(/\s/g, ' ')).toBe('Adicionar · R$ 0,30');
  });
  test('a observação é aparada como no banco', () => {
    expect(apararObservacao('  sem cebola \n')).toBe('sem cebola');
    expect(apararObservacao(null)).toBe('');
  });
});
