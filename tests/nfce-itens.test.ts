import { describe, expect, test } from 'bun:test';
import { itemFiscal, UNIDADE_FISCAL_EMBALAGEM } from '../src/lib/nfce.functions';
import { retratoEngradado, retratoMassa } from './escolhas-fixtures';

describe('NFC-e: o item com as escolhas', () => {
  test('a massa: xProd com as escolhas (até 120 caracteres) e o preço com o acréscimo', () => {
    const f = itemFiscal({ descricao: 'Monte sua massa', unidade: 'UN', quantidade: 2, preco_unitario: 39.9, escolhas: retratoMassa });
    expect(f.xProd.startsWith('Monte sua massa, Massa: Penne')).toBe(true);
    expect(f.xProd).toContain('Camarão');
    expect(f.xProd.length).toBeLessThanOrEqual(120);
    expect(f).toMatchObject({ uCom: 'UN', qCom: 2, vUnCom: 39.9 });
  });
  test('o engradado sai como 1 "CX" com "Engradado 24" na descrição', () => {
    const f = itemFiscal({ descricao: 'Brahma 350ml', unidade: 'UN', quantidade: 1, preco_unitario: 179.9, escolhas: retratoEngradado });
    expect(UNIDADE_FISCAL_EMBALAGEM).toBe('CX');
    expect(f).toEqual({ xProd: 'Brahma 350ml, Engradado 24', uCom: 'CX', qCom: 1, vUnCom: 179.9 });
  });
  test('a massa real com nome de grupo e cortada: sem "…", sem vírgula no fim, tudo em Latin-1', () => {
    const f = itemFiscal({ descricao: 'Monte sua massa especial da casa', unidade: 'UN', quantidade: 1, preco_unitario: 39.9, escolhas: retratoMassa });
    expect(f.xProd.length).toBeLessThanOrEqual(120);
    expect(f.xProd.startsWith('Monte sua massa especial da casa, Massa: Penne, Acompanhamentos: Alho, Bacon')).toBe(true);
    expect(f.xProd.includes('…')).toBe(false);
    expect(/[,\s]$/.test(f.xProd)).toBe(false);
    for (const ch of f.xProd) expect(ch.codePointAt(0)!).toBeLessThanOrEqual(0xff);
  });
  test('item sem escolhas (venda antiga) fica como antes', () => {
    expect(itemFiscal({ descricao: 'Água', unidade: '', quantidade: 3, preco_unitario: 2.5, escolhas: null }))
      .toEqual({ xProd: 'Água', uCom: 'UN', qCom: 3, vUnCom: 2.5 });
  });
});
