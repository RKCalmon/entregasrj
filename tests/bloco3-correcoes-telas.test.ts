import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { precoCobradoDoCardapio } from '../src/lib/cardapio';

const ler = (caminho: string) => readFileSync(new URL('../' + caminho, import.meta.url), 'utf8');

// Bloco 3, onda de correções: os achados das revisões das Tasks 7 a 10 que vivem nas telas.
describe('/$slug: o preço do adicional é o cobrado (T7 I1)', () => {
  const adicional = { id: 'a1', loja: null, estoque: 4 };
  const doPedido = [{ id: 'a1', preco_venda: 4, preco_loja: null }];
  test('preço de loja vazio cai no normal, como o card e o servidor', () => {
    expect(precoCobradoDoCardapio(adicional, doPedido, 'loja', 'loja')).toBe(4);
    expect(precoCobradoDoCardapio(adicional, [{ id: 'a1', preco_venda: 4, preco_loja: 5 }], 'loja', 'loja')).toBe(5);
    expect(precoCobradoDoCardapio(adicional, doPedido, 'estoque', 'estoque')).toBe(4);
  });
  test('sem o catálogo do pedido (carregando), não há preço: nada de R$ 0,00 (M8)', () => {
    expect(precoCobradoDoCardapio(adicional, undefined, 'loja', 'loja')).toBeNull();
    // Produto fora do catálogo do pedido: a mesma regra sobre os preços do cardápio.
    expect(precoCobradoDoCardapio(adicional, [], 'loja', 'loja')).toBe(4);
  });
  test('o diálogo de adicionais mostra, guarda e soma o preço cobrado nos três lugares', () => {
    const slug = ler('src/routes/$slug.tsx');
    expect(slug.includes('adicional[modo]')).toBe(false);
    expect(slug.includes('produtoComAdicionais?.[modo]')).toBe(false);
    expect(slug.includes('Number(item[modo]')).toBe(false);
    expect(slug.match(/precoCobrado\(/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
  });
  test('erro de refetch em segundo plano com dados presentes não bloqueia os produtos (M8)', () => {
    const slug = ler('src/routes/$slug.tsx');
    expect(slug.includes("statusCatalogo === 'success' ? catalogo.opcoes")).toBe(false);
    expect(slug).toContain("statusCatalogo === 'error' && !catalogo");
  });
  test('card sem preço (carregando) não mostra R$ 0,00 (M8)', () => {
    expect(ler('src/components/loja/LinhaProduto.tsx')).toContain('preco !== null');
    expect(ler('src/components/loja/ListaBebidas.tsx')).toContain('item.preco !== null');
  });
});

describe('carrinho: nomes acessíveis com as escolhas (T7 I3)', () => {
  test('rotuloDoItemCarrinho inclui as linhas das escolhas', async () => {
    const { rotuloDoItemCarrinho } = await import('../src/lib/carrinho-pedido');
    const base = { id: 'x', produto_id: 'm', descricao: 'Monte sua massa', unidade: 'UN', preco: 30, qtd: 1 };
    expect(rotuloDoItemCarrinho(base)).toBe('Monte sua massa');
    expect(rotuloDoItemCarrinho({ ...base, linhas: ['Massa: Penne', '+ Camarão'] })).toBe('Monte sua massa (Massa: Penne, + Camarão)');
  });
  test('Contador, "Tirar X de …" e "saiu do carrinho" usam o rótulo com as escolhas', () => {
    const folha = ler('src/components/loja/FolhaCarrinho.tsx');
    expect(folha).toContain('rotulo={rotuloDoItemCarrinho(item)}');
    expect(folha).toContain("' de ' + rotuloDoItemCarrinho(item)");
    expect(ler('src/routes/$slug.tsx')).toContain('removido={removido ? rotuloDoItemCarrinho(removido.item) : null}');
    expect(ler('src/routes/portal.pedido.tsx')).toContain('rotulo={rotuloDoItemCarrinho(it)}');
  });
});

describe('/portal/pedido: carrinho antigo e "o preço mudou" (T7 I2, M7)', () => {
  test('a conversão roda de novo quando os produtos chegam', () => {
    const pedido = ler('src/routes/portal.pedido.tsx');
    expect(pedido).toContain('completarModoDoCarrinho(s.items, produtosDoPedido)');
    expect(pedido).toContain('}, [cartKey, produtosDoPedido]);');
  });
  test('erroDePrecoMudou usa a forma com função do setCart', () => {
    expect(ler('src/routes/portal.pedido.tsx')).toContain('setCart((atual) => precoMudouNoCarrinhoAtual(atual, enviado,');
  });
});

describe('observação com "(sem gelo)" (T7 M4)', () => {
  test('o limite da folha desconta o "(sem gelo) " e a observação inteira chega ao pedido', async () => {
    const { limiteDaObservacao, observacaoDoPedido } = await import('../src/lib/carrinho-pedido');
    expect(limiteDaObservacao(false)).toBe(140);
    expect(limiteDaObservacao(true)).toBe(129);
    const obs = 'x'.repeat(limiteDaObservacao(true));
    expect(observacaoDoPedido({ sem_gelo: true, observacao: obs })).toBe('(sem gelo) ' + obs);
  });
  test('a folha recebe o limite nas duas telas do cliente', () => {
    expect(ler('src/components/EscolhasSheet.tsx')).toContain('maxLength={observacaoMax}');
    expect(ler('src/routes/portal.pedido.tsx')).toContain('observacaoMax={limiteDaObservacao(');
    expect(ler('src/routes/$slug.tsx')).toContain('observacaoMax={limiteDaObservacao(');
  });
});

describe('comanda da cozinha na tela da venda (T9 M3, M4)', () => {
  const editor = ler('src/components/VendaEditor.tsx');
  test('a impressão automática não pula por a configuração estar carregando: lê na hora', () => {
    expect(editor).toContain('comandaAgora().then((ligada)');
    expect(editor.includes('if (comandaLigada && (vendaTipo === "balcao" || vendaTipo === "entrega"))')).toBe(false);
  });
  test('finalizar uma mesa com itens que não foram para a cozinha avisa', () => {
    expect(editor).toContain('Esta mesa tem itens que não foram para a cozinha.');
  });
  test('"Enviar para a cozinha" sem nada novo (outro aparelho já enviou) avisa', () => {
    expect(editor).toContain('Nada novo para a cozinha');
  });
});

describe('telas: sem gelo, entregador e grade de preços (T8 I2, I3; T10 M6)', () => {
  test('aviso de pedido novo destaca "(sem gelo)" como antes, sem "OBS:"', () => {
    const aviso = ler('src/components/NovoPedidoAppNotifier.tsx');
    expect(aviso).toContain('{semGelo && <p className="text-xs font-semibold text-primary">(sem gelo)</p>}');
  });
  test('o entregador desenha as linhas que vieram do servidor, sem o retrato', () => {
    const notifier = ler('src/components/EntregadorNotifier.tsx');
    expect(notifier.includes('linhasDasEscolhas')).toBe(false);
    expect(notifier).toContain('i.linhas');
    expect(ler('src/lib/tracking.functions.ts')).toContain('itemDoPedidoEntregador(');
  });
  test('trocar a outra escolha da grade avisa que apaga os preços atuais', () => {
    expect(ler('src/routes/_authenticated/opcoes.tsx')).toContain('Trocar a outra escolha apaga os preços atuais');
  });
});
