import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

describe('depois de enviar o pedido', () => {
  test('a loja do pedido vira a ativa antes de abrir Meus pedidos', () => {
    const tela = readFileSync('src/routes/portal.pedido.tsx', 'utf8');
    const corpo = tela.slice(tela.indexOf('async function fecharPedidoEnviado'), tela.indexOf('const enviarMut'));
    expect(corpo).toContain('lojaAtiva.trocar(lojaDoPedido)');
    expect(corpo.indexOf('lojaAtiva.trocar')).toBeLessThan(corpo.indexOf('navigate({ to: "/portal/pedidos" })'));
  });
});
