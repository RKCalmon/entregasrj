import { describe, expect, test } from 'bun:test';
import { normalizarNomeCardapio, modosCardapio, caminhoDelivery } from '../src/lib/cardapio';
describe('Cardápio público da loja', () => {
  test('normaliza o nome escolhido no endereço', () => { expect(normalizarNomeCardapio('Mazoli')).toBe('mazoli'); });
  test('somente Venda Loja não oferece Venda Estoque', () => { expect(modosCardapio('loja')).toEqual(['loja']); });
  test('somente Venda Estoque não oferece Venda Loja', () => { expect(modosCardapio('estoque')).toEqual(['estoque']); });
  test('ambos oferece os dois cardápios', () => { expect(modosCardapio('ambos')).toEqual(['loja','estoque']); });
  test('DELIVERY do cardápio mazoli abre pedidos/mazoli', () => { expect(caminhoDelivery('mazoli')).toBe('/pedidos/mazoli'); });
});
