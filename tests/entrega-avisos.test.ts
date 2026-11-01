import { expect, test } from 'bun:test';
import { aguardaAceite, INTERVALO_AVISO_MS } from '../src/lib/entrega-avisos.shared';

const entrega = { aceite: 'pendente', status: 'recebido', entregador_id: 'courier-1' };
test('reenvia a cada 30 segundos', () => expect(INTERVALO_AVISO_MS).toBe(30_000));
test('mantém avisos enquanto aguarda resposta', () => expect(aguardaAceite(entrega, 'courier-1')).toBe(true));
test('envia aviso de pedido finalizado com entrega Pendente, como o pedido 152', () => expect(aguardaAceite({ ...entrega, status: 'pendente' }, 'courier-1')).toBe(true));
test('para ao aceitar', () => expect(aguardaAceite({ ...entrega, aceite: 'aceito' }, 'courier-1')).toBe(false));
test('para ao recusar', () => expect(aguardaAceite({ ...entrega, aceite: 'recusado', entregador_id: null }, 'courier-1')).toBe(false));
test('para após trocar entregador', () => expect(aguardaAceite({ ...entrega, entregador_id: 'courier-2' }, 'courier-1')).toBe(false));
test('para após cancelar ou concluir', () => {
  expect(aguardaAceite({ ...entrega, status: 'cancelada' }, 'courier-1')).toBe(false);
  expect(aguardaAceite({ ...entrega, status: 'entregue' }, 'courier-1')).toBe(false);
});