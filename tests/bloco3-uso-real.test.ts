import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const ler = (caminho: string) => readFileSync(new URL('../' + caminho, import.meta.url), 'utf8');

// Bloco 3, Task 11: o que o teste de uso real no navegador achou.
describe('/opcoes a 375 px', () => {
  test('a grade de grupos encolhe até a tela (a tabela de preços rola dentro do card)', () => {
    const tela = ler('src/routes/_authenticated/opcoes.tsx');
    expect(tela).toContain('grid grid-cols-1 gap-4 md:grid-cols-[280px_minmax(0,1fr)]');
  });
});

describe('estoque do sistema conta em unidades (spec §3)', () => {
  test('2 Engradado 24 + 3 soltas pedem 51 unidades do produto: avisa com estoque 48', async () => {
    const { unidadesNaVenda, avisoEstoque } = await import('../src/lib/venda-otimista');
    const brahma = 'b305';
    const itens = [
      { id: 'e', produto_id: brahma, quantidade: 2, preco_unitario: 179.9,
        escolhas: { v: 1, preco_base: 179.9, embalagem: { id: 'x', nome: 'Engradado 24', unidades: 24 }, regra_sabores: null, grupos: [], acrescimo: 0 } },
      { id: 's', produto_id: brahma, quantidade: 3, preco_unitario: 7.99, escolhas: null },
      { id: 'c', produto_id: 'outro', quantidade: 9, preco_unitario: 1 },
    ];
    expect(unidadesNaVenda(itens as never, brahma)).toBe(51);
    expect(avisoEstoque(unidadesNaVenda(itens as never, brahma), 48)).toBe('estoque do sistema: 48');
    expect(avisoEstoque(unidadesNaVenda(itens as never, brahma), 51)).toBeNull();
  });
  test('a tela da venda usa as unidades do produto na venda, não a quantidade da linha', () => {
    const tela = ler('src/components/VendaEditor.tsx');
    expect(tela).toContain('avisosEstoqueDaLinha(i, unidadesDaVenda, estoqueDosProdutos)');
    expect(tela.includes('avisoEstoque(Number(i.quantidade)')).toBe(false);
  });
});

describe('tela da venda: a lista de produtos não cobre o Desconto', () => {
  test('a grade de produtos e itens não encolhe abaixo do conteúdo (quem rola é o diálogo)', () => {
    const tela = ler('src/components/VendaEditor.tsx');
    expect(tela).toContain('max-h-[92vh] p-3 overflow-y-auto flex flex-col');
    expect(tela).toContain('<div className="grid md:grid-cols-2 gap-3 mt-2 shrink-0">');
    expect(tela).not.toContain('gap-3 mt-2 flex-1 min-h-0');
  });
});
