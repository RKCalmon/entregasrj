import { expect, test } from 'bun:test';
import { caminhoDaImagemDaLoja } from '../src/lib/imagens-loja';

/** I4 (revisão final): toda imagem enviada pelas telas fica na pasta da loja ativa. */
const LOJA = '00000000-0000-4000-8000-0000000000a1';

test('I4: logo, categoria e produto vão para <deposito_id>/<pasta>/<instante>.<extensão>', () => {
  expect(caminhoDaImagemDaLoja(LOJA, 'logo', 'logo.PNG', 1700000000000)).toBe(`${LOJA}/logo/1700000000000.png`);
  expect(caminhoDaImagemDaLoja(LOJA, 'categorias', 'foto.jpeg', 1)).toBe(`${LOJA}/categorias/1.jpeg`);
  expect(caminhoDaImagemDaLoja(LOJA, 'produtos', 'sem-extensao', 2)).toBe(`${LOJA}/produtos/2.jpg`);
});

test('I4: sem loja ativa não há caminho (o envio é recusado antes do storage)', () => {
  expect(() => caminhoDaImagemDaLoja(null, 'produtos', 'a.jpg', 1)).toThrow('Selecione a loja antes de enviar a imagem.');
  expect(() => caminhoDaImagemDaLoja('../outra', 'produtos', 'a.jpg', 1)).toThrow('Selecione a loja antes de enviar a imagem.');
});

test('I4: a extensão não escapa da pasta', () => {
  expect(caminhoDaImagemDaLoja(LOJA, 'produtos', 'x./../../y', 3)).toBe(`${LOJA}/produtos/3.jpg`);
});
