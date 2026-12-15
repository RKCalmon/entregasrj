import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { imagemDaPrevia, LOGO_ENTREGAS } from '../src/lib/previa-link';
import { statusEntregaWhatsAppUrl } from '../src/lib/tracking.shared';

const ler = (caminho: string) => readFileSync(caminho, 'utf8');

describe('pedido pelo link: celular só ao finalizar', () => {
  const tela = ler('src/routes/portal.pedido.tsx');
  test('abrir o carrinho não pede o celular', () => {
    const abrir = tela.slice(tela.indexOf('function abrirCarrinho()'), tela.indexOf('const carrinhoInicialAberto'));
    expect(abrir).not.toContain('abrirIdentificacao');
  });
  test('a forma de pagamento aparece sem o celular e "Fazer o pedido" pede a identificação', () => {
    expect(tela).not.toContain('Informar meu celular');
    expect(tela).toContain('if (!user && !convidado) { abrirIdentificacao(); return; }');
  });
  test('identificado (ou cadastrado) pelo link, segue direto para o endereço', () => {
    const escolher = tela.slice(tela.indexOf('function escolherConvidado('), tela.indexOf('async function onSubmitLogin'));
    expect(escolher).toContain('seguirParaEndereco()');
    const cadastro = tela.slice(tela.indexOf('async function onSubmitCadastro'), tela.indexOf('// Login automático somente'));
    expect(cadastro).toContain('seguirParaEndereco()');
  });
});

describe('prévia do link do cardápio', () => {
  test('usa a logo https da loja e, sem ela, a logo do Entregas', () => {
    expect(imagemDaPrevia('https://x.supabase.co/storage/v1/object/public/a/logo.png')).toEqual([
      { property: 'og:image', content: 'https://x.supabase.co/storage/v1/object/public/a/logo.png' },
      { name: 'twitter:image', content: 'https://x.supabase.co/storage/v1/object/public/a/logo.png' },
    ]);
    expect(imagemDaPrevia(null)[0]?.content).toBe(LOGO_ENTREGAS);
    expect(imagemDaPrevia('http://inseguro/logo.png')[0]?.content).toBe(LOGO_ENTREGAS);
    expect(imagemDaPrevia('javascript:alert(1)')[0]?.content).toBe(LOGO_ENTREGAS);
  });
  test('o cardápio manda a imagem na prévia', () => {
    expect(ler('src/routes/$slug.tsx')).toContain('...imagemDaPrevia(loaderData?.logo)');
  });
});

describe('status da entrega pelo WhatsApp', () => {
  test('mensagem com o número do pedido e o status, para o celular do cliente', () => {
    const url = statusEntregaWhatsAppUrl({ numero: 12, status: 'Pedido sendo preparado', telefone: '(21) 98887-5050' });
    expect(url).toBe(`https://wa.me/5521988875050?text=${encodeURIComponent('Pedido #12: Pedido sendo preparado.')}`);
  });
  test('saiu para entrega leva o link do rastreio; sem telefone válido o usuário escolhe o contato', () => {
    const url = statusEntregaWhatsAppUrl({ numero: 7, status: 'Saiu para entrega', telefone: '123', rastreio: 'https://entregas.net.br/rastrear/abc' });
    expect(url).toBe(`https://wa.me/?text=${encodeURIComponent('Pedido #7: Saiu para entrega.\nAcompanhe sua entrega: https://entregas.net.br/rastrear/abc')}`);
  });
  test('sem número do pedido, só o status', () => {
    expect(statusEntregaWhatsAppUrl({ numero: null, status: 'Pedido cancelado', telefone: null }))
      .toBe(`https://wa.me/?text=${encodeURIComponent('Pedido cancelado.')}`);
  });
  test('a aba Entregas oferece o envio depois de mudar o status', () => {
    const tela = ler('src/routes/_authenticated/entregas.tsx');
    expect(tela).toContain('setStatusAlterado((atual) => ({ ...atual, [id]: status }))');
    expect(tela).toContain('statusAlterado[e.id] === e.status');
    expect(tela).toContain('Enviar status');
  });
});
