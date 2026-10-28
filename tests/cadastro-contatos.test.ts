import { expect, test } from 'bun:test';
import { atualizarTelefone } from '../src/lib/cadastro-contatos.shared';

test('trocar 21988875050 por 21988875052 substitui o WhatsApp que repetia o telefone', () => {
  expect(atualizarTelefone({ telefone: '21988875050', whatsapp: '21988875050' }, '21988875052'))
    .toEqual({ telefone: '21988875052', whatsapp: '21988875052' });
});

test('WhatsApp independente não é substituído ao editar telefone', () => {
  expect(atualizarTelefone({ telefone: '21988875050', whatsapp: '21999891560' }, '21988875052').whatsapp)
    .toBe('21999891560');
});

test('apagar telefone também apaga o WhatsApp que o repetia', () => {
  expect(atualizarTelefone({ telefone: '21988875050', whatsapp: '(21) 98887-5050' }, '').whatsapp).toBe('');
});