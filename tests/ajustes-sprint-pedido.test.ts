import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { imagemDaPrevia, LOGO_ENTREGAS } from '../src/lib/previa-link';
import { mensagemStatusEntrega, statusEntregaWhatsAppUrl } from '../src/lib/tracking.shared';

const ler = (caminho: string) => readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n');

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
  const url = (texto: string, num = '') => `https://wa.me/${num}?text=${encodeURIComponent(texto)}`;
  test('pedido recebido agradece pelo primeiro nome', () => {
    expect(mensagemStatusEntrega({ status: 'recebido', nome: 'maria da silva' }))
      .toBe('Obrigado Maria, recebemos o seu pedido.');
  });
  test('sendo preparado', () => {
    expect(statusEntregaWhatsAppUrl({ status: 'preparando', nome: 'João Souza', telefone: '(21) 98887-5050' }))
      .toBe(url('Olá João, seu pedido está sendo preparado.', '5521988875050'));
  });
  test('saiu para entrega leva o link do rastreio; sem telefone válido o usuário escolhe o contato', () => {
    expect(statusEntregaWhatsAppUrl({ status: 'em_rota', nome: 'Ana', telefone: '123', rastreio: 'https://entregas.net.br/rastrear/abc' }))
      .toBe(url('Ana, seu pedido saiu para entrega. Caso queira acompanhar o rastreamento, é só clicar nesse link https://entregas.net.br/rastrear/abc. Obrigado!'));
  });
  test('saiu para entrega sem rastreio disponível não fala do link', () => {
    expect(mensagemStatusEntrega({ status: 'em_rota', nome: 'Ana', rastreio: null }))
      .toBe('Ana, seu pedido saiu para entrega. Obrigado!');
  });
  test('entregue pede a opinião do cliente', () => {
    expect(mensagemStatusEntrega({ status: 'entregue', nome: 'Ana' }))
      .toBe('Ana, seu pedido foi entregue. Ficaremos felizes em saber se ficou satisfeito e se tem algum comentário a fazer.');
  });
  test('sem nome, a mensagem não fica com vírgula solta', () => {
    expect(mensagemStatusEntrega({ status: 'recebido', nome: null })).toBe('Obrigado, recebemos o seu pedido.');
    expect(mensagemStatusEntrega({ status: 'preparando', nome: '  ' })).toBe('Olá, seu pedido está sendo preparado.');
    expect(mensagemStatusEntrega({ status: 'entregue', nome: undefined })).toBe('Seu pedido foi entregue. Ficaremos felizes em saber se ficou satisfeito e se tem algum comentário a fazer.');
  });
  test('sem emoji: o WhatsApp mostra "\uFFFD" quando o link quebra o caractere', () => {
    for (const status of ['recebido', 'preparando', 'em_rota', 'entregue', 'cancelada']) {
      const texto = mensagemStatusEntrega({ status, nome: 'Ana', rastreio: 'https://entregas.net.br/rastrear/abc' }) ?? '';
      expect(/[^\u0000-\u00ff]/.test(texto)).toBe(false);
    }
  });
  test('pendente não gera mensagem', () => {
    expect(mensagemStatusEntrega({ status: 'pendente', nome: 'Ana' })).toBeNull();
  });
  test('a aba Entregas oferece o envio depois de mudar o status', () => {
    const tela = ler('src/routes/_authenticated/entregas.tsx');
    expect(tela).toContain('setStatusAlterado((atual) => ({ ...atual, [id]: status }))');
    expect(tela).toContain('statusAlterado[e.id] === e.status');
    expect(tela).toContain('Enviar status');
  });
  test('pedido recebido abre o recibo em PDF com a mensagem para compartilhar', () => {
    const tela = ler('src/routes/_authenticated/entregas.tsx');
    expect(tela).toContain('setReciboStatus({ vendaId: e.venda.id');
    const recibo = ler('src/components/ReciboDialog.tsx');
    expect(recibo).toContain('const textoWhatsApp = whatsapp?.texto ?? RECEIPT_WHATSAPP_MESSAGE;');
    expect(recibo).toContain('text: textoWhatsApp');
  });
});
