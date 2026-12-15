import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compartilharPeloAparelho, nomeArquivoCupom } from '../src/lib/receipt-whatsapp.shared';

const ler = (caminho: string) => readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n');

describe('nome do PDF do cupom', () => {
  test('leva o nome do cliente e o número do pedido', () => {
    expect(nomeArquivoCupom({ numero: 12, cliente: 'Beto Calmon' })).toBe('Cupom Beto Calmon - Pedido 12.pdf');
  });
  test('sem cliente, só o pedido', () => {
    expect(nomeArquivoCupom({ numero: 7, cliente: null })).toBe('Cupom - Pedido 7.pdf');
    expect(nomeArquivoCupom({ numero: 7, cliente: '   ' })).toBe('Cupom - Pedido 7.pdf');
  });
  test('tira caracteres proibidos em nome de arquivo e mantém acentos', () => {
    expect(nomeArquivoCupom({ numero: 3, cliente: 'João / "Zé" <bar>: 2*?' })).toBe('Cupom João Zé bar 2 - Pedido 3.pdf');
  });
  test('nome muito longo é cortado', () => {
    const nome = nomeArquivoCupom({ numero: 1, cliente: 'A'.repeat(200) });
    expect(nome).toBe(`Cupom ${'A'.repeat(60)} - Pedido 1.pdf`);
  });
});

describe('onde compartilhar o PDF', () => {
  test('celular usa o menu de compartilhar do aparelho', () => {
    expect(compartilharPeloAparelho({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/150 Mobile Safari' })).toBe(true);
    expect(compartilharPeloAparelho({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })).toBe(true);
    expect(compartilharPeloAparelho({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 })).toBe(true);
  });
  test('computador baixa o PDF e abre a conversa (o Windows recusa o compartilhamento)', () => {
    expect(compartilharPeloAparelho({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/158', userAgentData: { mobile: false } })).toBe(false);
    expect(compartilharPeloAparelho({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 })).toBe(false);
    expect(compartilharPeloAparelho(undefined)).toBe(false);
  });
  test('a dica do navegador (userAgentData) vence o texto do agente', () => {
    expect(compartilharPeloAparelho({ userAgent: 'Mobile', userAgentData: { mobile: false } })).toBe(false);
  });
});

describe('recibo pelo WhatsApp', () => {
  const recibo = ler('src/components/ReciboDialog.tsx');
  test('o PDF recebe o nome do cliente', () => {
    expect(recibo).toContain('nomeArquivoCupom({ numero: v.numero, cliente: v.cliente?.nome ?? entrega?.destinatario })');
  });
  test('no computador um botão baixa o PDF e abre a conversa no mesmo clique', () => {
    expect(recibo).toContain('Baixar PDF e abrir WhatsApp');
    expect(recibo).toContain('window.open(whatsAppMensagemUrl(textoWhatsApp, telefoneWhatsApp), "_blank", "noopener,noreferrer")');
  });
});
