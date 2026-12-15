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

describe('lista compacta do cardápio no celular', () => {
  const lista = ler('src/components/loja/ListaBebidas.tsx');
  test('o nome quebra em até duas linhas, nunca vira reticências', () => {
    expect(lista).not.toContain('truncate');
    expect(lista).not.toContain('max-w-[62%]');
    expect(lista).toContain('line-clamp-2');
  });
  test('"a partir de" fica sobre o valor, não ao lado do nome', () => {
    expect(lista).toContain('flex shrink-0 flex-col items-end');
  });
});

describe('telas no celular (375px)', () => {
  test('botões do cabeçalho das páginas quebram linha em vez de sair da tela', () => {
    expect(ler('src/components/PageHeader.tsx')).toContain('flex w-full flex-wrap gap-2');
  });
  test('rodapé dos diálogos empilha os botões com espaço entre eles', () => {
    for (const p of ['src/components/ui/dialog.tsx', 'src/components/ui/alert-dialog.tsx']) {
      expect(ler(p)).toContain('flex flex-col-reverse gap-2 sm:flex-row');
    }
  });
  test('nomes de produto no carrinho, na venda e em Meus pedidos não viram reticências', () => {
    expect(ler('src/routes/portal.pedido.tsx')).toContain('<p className="font-medium text-sm break-words">{it.descricao}</p>');
    expect(ler('src/components/VendaEditor.tsx')).toContain('<p className="text-sm font-medium break-words">{i.produto?.descricao}</p>');
    expect(ler('src/routes/_authenticated/portal.pedidos.tsx')).not.toContain('<span className="truncate">');
  });
  test('ação principal da venda ganha a linha inteira no celular', () => {
    expect(ler('src/components/VendaEditor.tsx')).toContain('<Button onClick={finalizar} disabled={finalizando || taxaPendente} className="h-12 basis-full');
  });
  test('Nova entrega rola dentro do diálogo', () => {
    expect(ler('src/routes/_authenticated/entregas.tsx')).toContain('<DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">');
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
