import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { carregarCardapio } from '@/lib/cardapio.functions';
import { listarPortalPedidoDados } from '@/lib/portal-publico.functions';
import { chaveCarrinhoPedido, definirQuantidadeCarrinho, desfazerRemocaoCarrinho, incluirItemCarrinho, lerCarrinhoPedido, quantidadeItemCarrinho, removerAdicionalCarrinho, valorItemCarrinho, type ItemCarrinhoPedido, rotuloDoItemCarrinho, limiteDaObservacao } from '@/lib/carrinho-pedido';
import { ehTagSemGelo } from '@/lib/sem-gelo';
import { useCatalogoRefresh } from '@/hooks/useRealtimeRefresh';
import { useDisponibilidadeEntregas } from '@/hooks/useDisponibilidadeEntregas';
import { useScrollSpy } from '@/hooks/useScrollSpy';
import { useCampoEmFoco } from '@/hooks/useCampoEmFoco';
import { estiloDaCategoria, fatosDaLoja, filtrarCardapio } from '@/lib/loja-visual';
import { CorDaLoja, TemaLoja, headLoja } from '@/components/loja/TemaLoja';
import { imagemDaPrevia } from '@/lib/previa-link';
import { CabecalhoLoja } from '@/components/loja/CabecalhoLoja';
import { BuscaCardapio } from '@/components/loja/BuscaCardapio';
import { AbasCategorias } from '@/components/loja/AbasCategorias';
import { LinhaProduto } from '@/components/loja/LinhaProduto';
import { ListaBebidas } from '@/components/loja/ListaBebidas';
import { BarraCarrinho } from '@/components/loja/BarraCarrinho';
import { FolhaCarrinho } from '@/components/loja/FolhaCarrinho';
import { adicionaisDoProdutoCardapio, categoriasDoCardapio, modoPrecoDoCardapio, modosCardapio, precoCobradoDoCardapio, precoDoCardapio, precoVariaComEscolhas, produtosPrincipaisCardapio, type ProdutoCardapio } from '@/lib/cardapio';
import { linhasDasEscolhas, precoAPartirDe } from '@/lib/opcoes.shared';
import { temEscolhas } from '@/lib/opcoes-catalogo';
import { EscolhasSheet, retratoDaPrevia, type ResultadoEscolhas } from '@/components/EscolhasSheet';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

const menuQuery = (slug: string) => queryOptions({ queryKey: ['cardapio-publico', slug], queryFn: () => carregarCardapio({ data: { slug } }), staleTime: 60_000 });
export const Route = createFileRoute('/$slug')({
  loader: async ({ params, context }) => {
    const menu = await context.queryClient.ensureQueryData(menuQuery(params.slug));
    if (!menu) throw notFound();
    return menu;
  },
  head: ({ loaderData }) => {
    const title = loaderData ? `${loaderData.nome} — Cardápio` : 'Cardápio indisponível — Entregas.net.br';
    const description = loaderData ? `Consulte o cardápio de ${loaderData.nome} e adicione os produtos ao seu pedido de entrega.` : 'Cardápio do estabelecimento.';
    const loja = headLoja('cardapio');
    // A prévia do link (WhatsApp) mostra a logomarca da loja.
    return { meta: [{ title }, { name: 'description', content: description }, { property: 'og:title', content: title }, { property: 'og:description', content: description }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, ...imagemDaPrevia(loaderData?.logo), ...loja.meta], links: loja.links };
  },
  component: CardapioPage,
  notFoundComponent: () => <TemaLoja estilo="cardapio"><main className="mx-auto max-w-lg px-5 py-20 text-center"><h1 className="text-2xl">Cardápio não encontrado</h1><p className="mt-3 text-muted-foreground">Confira o endereço da loja.</p></main></TemaLoja>,
  errorComponent: ({ reset }) => <TemaLoja estilo="cardapio"><main className="mx-auto max-w-lg px-5 py-20 text-center"><h1 className="text-2xl">Não foi possível carregar o cardápio</h1><Button className="mt-5" onClick={reset}>Tentar novamente</Button></main></TemaLoja>,
});
function CardapioPage() {
  const { slug } = Route.useParams();
  const { data: menu } = useSuspenseQuery(menuQuery(slug));
  const [modoSelecionado, setModo] = useState<'loja' | 'estoque'>('loja');
  const [busca, setBusca] = useState('');
  const queryClient = useQueryClient();
  const adicionando = useRef(false);
  const [carrinhoAberto, setCarrinhoAberto] = useState(false);
  const [carrinho, setCarrinho] = useState<Record<string, ItemCarrinhoPedido>>({});
  // Último item que saiu pela folha: só o "Desfazer" de dentro dela o devolve, e some ao fechar ou sair da página.
  const [removido, setRemovido] = useState<{ chave: string; item: ItemCarrinhoPedido } | null>(null);
  const barraRef = useRef<HTMLButtonElement>(null);
  const [produtoComAdicionais, setProdutoComAdicionais] = useState<ProdutoCardapio | null>(null);
  const [adicionaisSelecionados, setAdicionaisSelecionados] = useState<string[]>([]);
  const [salvandoProduto, setSalvandoProduto] = useState(false);
  // Folha de escolhas (produto com grupo ou embalagem) e as escolhas feitas antes dos adicionais.
  const [folha, setFolha] = useState<ProdutoCardapio | null>(null);
  const [escolhasPendentes, setEscolhasPendentes] = useState<ResultadoEscolhas | null>(null);
  const { data: catalogo, status: statusCatalogo, refetch: recarregarCatalogo } = useQuery({
    queryKey: ['portal-pedido-publico', menu?.slug],
    queryFn: () => listarPortalPedidoDados({ data: { slug: menu?.slug } }),
    enabled: !!menu,
    staleTime: 30_000,
  });
  // Cardápio ao vivo: aviso sem dados do canal catalogo:<loja> (0051) busca de novo.
  useCatalogoRefresh(catalogo?.deposito?.id, [['cardapio-publico', slug], ['portal-pedido-publico', menu?.slug], ['disponibilidade-entregas', catalogo?.deposito?.id]]);
  useEffect(() => {
    if (!catalogo?.deposito) return;
    try {
      // Carrinho antigo (chave = produto): ganha o modo pelo preço quando o produto é conhecido.
      setCarrinho(lerCarrinhoPedido(window.localStorage.getItem(chaveCarrinhoPedido(catalogo.deposito.id)), catalogo.produtos));
    } catch {
      setCarrinho({});
    }
  }, [catalogo?.deposito?.id]);
  // Sem useRealtimeSync nesta página pública: o "Recebendo pedidos" se refaz a cada 60s.
  const { data: disponivel } = useDisponibilidadeEntregas(catalogo?.deposito?.id, 60_000);
  const buscando = busca.trim().length > 0;
  const produtos = filtrarCardapio(produtosPrincipaisCardapio(menu?.produtos ?? []), busca);
  const categorias = categoriasDoCardapio(produtos);
  const idsCategorias = buscando ? [] : categorias.map((_, i) => `categoria-${i}`);
  const ativa = useScrollSpy(idsCategorias, 72);
  const campoEmFoco = useCampoEmFoco();
  if (!menu) return null;
  const modos = modosCardapio(menu.precos);
  const modo = modos.includes(modoSelecionado) ? modoSelecionado : modos[0] ?? 'loja';
  const fatos = fatosDaLoja({ disponivel, taxaPadrao: catalogo?.taxaEntrega ?? 0, faixas: catalogo?.faixasEntrega ?? [] });
  function irParaCategoria(id: string) {
    const suave = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: suave ? 'smooth' : 'auto', block: 'start' });
  }
  function escolherPorId(id: string) {
    const produto = produtos.find(p => p.id === id);
    if (produto) selecionarProduto(produto);
  }
  // Os produtos só são escolhidos com o catálogo de opções carregado: sem ele não dá para saber se o
  // produto abre a folha de escolhas, e um produto com grupo não pode entrar pelo clique simples.
  // Com dados já carregados, um erro de refetch em segundo plano não bloqueia (fica o que havia).
  const opcoes = catalogo ? catalogo.opcoes : undefined;
  const modoPreco = modoPrecoDoCardapio(menu.precos, modo);
  const produtoDaFolha = folha ? catalogo?.produtos.find(p => p.id === folha.id) : undefined;
  // O preço da linha é o cobrado: o do modo do cardápio pelo produto do pedido (preço de loja vazio
  // cai no normal, como no banco); sem ele, o valor do cardápio. "a partir de" quando as escolhas mudam o preço.
  // O preço cobrado de um produto (principal ou adicional), o mesmo do servidor; null enquanto carrega.
  const precoCobrado = (p: ProdutoCardapio) => precoCobradoDoCardapio(p, catalogo?.produtos, menu!.precos, modo);
  function precoDaLinha(p: ProdutoCardapio): { preco: number | null; aPartirDe: boolean } {
    const base = precoCobrado(p);
    if (base === null || !opcoes || !precoVariaComEscolhas(opcoes, p.id)) return { preco: base, aPartirDe: false };
    return { preco: precoAPartirDe(opcoes, { id: p.id, preco_venda: base }), aPartirDe: true };
  }
  const linha = (p: ProdutoCardapio) => <LinhaProduto key={p.id} nome={p.descricao} descricao={p.detalhes} {...precoDaLinha(p)} imagem={p.imagem} desligado={!opcoes} onEscolher={() => selecionarProduto(p)} />;
  const tituloSecao = 'm-0 text-[30px] uppercase leading-[.95] tracking-[.01em] [font-stretch:66%] [font-weight:900]';
  const contagem = (n: number) => `${n} ${n === 1 ? 'item' : 'itens'}`;
  const adicionaisAbertos = produtoComAdicionais ? adicionaisDoProdutoCardapio(menu.produtos, produtoComAdicionais) : [];
  const itensCarrinho = Object.values(carrinho);
  const quantidadeTotal = itensCarrinho.reduce((s, p) => s + quantidadeItemCarrinho(p), 0);
  const subtotal = itensCarrinho.reduce((s, item) => s + valorItemCarrinho(item), 0);
  const dinheiro = (valor: number | null) => Number(valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  function selecionarProduto(produto: ProdutoCardapio) {
    if (!opcoes) return;
    if (temEscolhas(opcoes, produto.id)) {
      if (!catalogo?.deposito || !catalogo.produtos.some(p => p.id === produto.id)) {
        toast.error('Este produto não está disponível para delivery no momento.');
        return;
      }
      setFolha(produto);
      return;
    }
    abrirAdicionaisOuAdicionar(produto, null);
  }
  function abrirAdicionaisOuAdicionar(produto: ProdutoCardapio, escolhas: ResultadoEscolhas | null) {
    if (adicionaisDoProdutoCardapio(menu?.produtos ?? [], produto).length) {
      setProdutoComAdicionais(produto);
      setAdicionaisSelecionados([]);
      setEscolhasPendentes(escolhas);
      return;
    }
    void adicionarProduto(produto, [], escolhas);
  }
  // O carrinho salvo, lido com os produtos da loja: o carrinho antigo ganha as mesmas chaves da tela.
  function lerSalvo(chave: string, produtosDaLoja = catalogo?.produtos) {
    return lerCarrinhoPedido(window.localStorage.getItem(chave), produtosDaLoja);
  }
  async function adicionarProduto(produto: ProdutoCardapio, adicionais: ProdutoCardapio[] = [], escolhas: ResultadoEscolhas | null = null) {
    if (!menu || adicionando.current) return;
    adicionando.current = true;
    setSalvandoProduto(true);
    try {
      const dados = await queryClient.ensureQueryData({
        queryKey: ['portal-pedido-publico', menu.slug],
        queryFn: () => listarPortalPedidoDados({ data: { slug: menu.slug } }),
        staleTime: 30_000,
      });
      const disponivel = dados.produtos.find(p => p.id === produto.id);
      if (!dados.deposito || !disponivel) {
        toast.error('Este produto não está disponível para delivery no momento.');
        return;
      }
      const chave = chaveCarrinhoPedido(dados.deposito.id);
      const carrinho = lerSalvo(chave, dados.produtos);
      const tag = dados.tags.find(t => disponivel.tags.includes(t.id) && t.modo_preco === (modo === 'loja' ? 'loja' : 'deposito'));
      // O preço da linha: a prévia da folha, ou o preço do modo do cardápio (o mesmo que o banco cobra).
      const preco = escolhas ? escolhas.previa : precoDoCardapio(disponivel, menu.precos, modo);
      const embalagem = escolhas ? dados.opcoes.embalagens.find(e => e.id === escolhas.embalagemId) ?? null : null;
      const itensAdicionais: NonNullable<ItemCarrinhoPedido['adicionais']> = [];
      for (const adicional of adicionais) {
        const disponivelAdicional = dados.produtos.find(p => p.id === adicional.id);
        if (!disponivelAdicional) {
          toast.error(`O adicional ${adicional.descricao} não está disponível para delivery no momento.`);
          return;
        }
        itensAdicionais.push({
          id: disponivelAdicional.id,
          descricao: disponivelAdicional.descricao,
          unidade: disponivelAdicional.unidade,
          // O mesmo preço do card e do servidor (preço de loja vazio cai no normal).
          preco: precoCobradoDoCardapio(adicional, dados.produtos, menu.precos, modo) ?? 0,
          qtd: 1,
          ...(adicional.subcategoria ? { subcategoria: adicional.subcategoria } : {}),
        });
      }
      const atualizado = incluirItemCarrinho(carrinho, {
        produto_id: disponivel.id, descricao: disponivel.descricao, unidade: disponivel.unidade, preco,
        modo_preco: modoPrecoDoCardapio(menu.precos, modo), sem_gelo: ehTagSemGelo(tag), adicionais: itensAdicionais,
        ...(escolhas ? {
          embalagem_id: escolhas.embalagemId, escolhas: escolhas.escolhas, observacao: escolhas.observacao,
          linhas: linhasDasEscolhas(retratoDaPrevia(dados.opcoes, disponivel.id, escolhas.escolhas, embalagem), escolhas.observacao),
        } : {}),
      }, escolhas?.quantidade ?? 1);
      window.localStorage.setItem(chave, JSON.stringify(atualizado));
      setCarrinho(atualizado);
      setProdutoComAdicionais(null);
      setAdicionaisSelecionados([]);
      setEscolhasPendentes(null);
      toast.success(`${produto.descricao} adicionado ao carrinho.`);
    } catch {
      toast.error('Não foi possível adicionar o produto ao carrinho. Tente novamente.');
    } finally {
      adicionando.current = false;
      setSalvandoProduto(false);
    }
  }
  function gravarCarrinho(chave: string, atualizado: Record<string, ItemCarrinhoPedido>) {
    if (Object.keys(atualizado).length) window.localStorage.setItem(chave, JSON.stringify(atualizado));
    else window.localStorage.removeItem(chave);
    setCarrinho(atualizado);
  }
  function mudarQuantidade(id: string, qtd: number) {
    const depositoId = catalogo?.deposito?.id;
    if (!depositoId) return;
    const chave = chaveCarrinhoPedido(depositoId);
    const anterior = lerSalvo(chave);
    const atualizado = definirQuantidadeCarrinho(anterior, id, qtd);
    if (atualizado === anterior) return;
    gravarCarrinho(chave, atualizado);
    const saiu = anterior[id];
    if (saiu && !atualizado[id]) setRemovido({ chave, item: saiu });
  }
  function desfazerRemocao() {
    const depositoId = catalogo?.deposito?.id;
    const alvo = removido;
    setRemovido(null);
    if (!alvo || !depositoId || alvo.chave !== chaveCarrinhoPedido(depositoId)) return;
    // Lê o carrinho de agora: devolve só o item que saiu, sem desfazer o que mudou depois.
    gravarCarrinho(alvo.chave, desfazerRemocaoCarrinho(lerSalvo(alvo.chave), alvo.item));
  }
  function fecharCarrinho() {
    setCarrinhoAberto(false);
    setRemovido(null);
  }
  function focoAoFecharCarrinho(evento: Event) {
    evento.preventDefault();
    if (quantidadeTotal > 0) barraRef.current?.focus();
    // Sem itens, o foco vai ao nome da loja: a busca abriria o teclado no celular.
    else document.querySelector<HTMLElement>('.loja header h1')?.focus({ preventScroll: true });
  }
  function removerAdicional(produtoId: string, adicionalId: string) {
    const depositoId = catalogo?.deposito?.id;
    if (!depositoId) return;
    const chave = chaveCarrinhoPedido(depositoId);
    const atualizado = removerAdicionalCarrinho(lerSalvo(chave), produtoId, adicionalId);
    window.localStorage.setItem(chave, JSON.stringify(atualizado));
    setCarrinho(atualizado);
  }
  return <TemaLoja estilo="cardapio"><CorDaLoja cor={menu.corDestaque} estilo="cardapio" /><main className="min-h-dvh bg-background pb-[calc(96px+env(safe-area-inset-bottom))]">
    <div className="mx-auto max-w-[680px]">
      <CabecalhoLoja estilo="cardapio" nome={menu.nome} logo={menu.logo} slogan={menu.slogan} fatos={fatos} />
      {modos.length > 1 && <div role="group" aria-label="Escolha o cardápio" className="mx-[18px] mt-2 flex w-fit gap-1 rounded-full bg-[var(--loja-poco)] p-1">
        {(['loja', 'estoque'] as const).map((m, i) => <button key={m} type="button" aria-pressed={modo === m} onClick={() => setModo(m)} className={'min-h-10 rounded-full px-4 text-[15px] font-semibold ' + (modo === m ? 'bg-[var(--loja-tinta)] text-[var(--loja-papel)]' : 'text-[var(--loja-apagado)]')}>Cardápio {i + 1}</button>)}
      </div>}
      <BuscaCardapio valor={busca} onMudar={setBusca} />
      {statusCatalogo === 'error' && !catalogo && <div role="alert" className="mx-[18px] mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--loja-linha)] bg-[var(--loja-poco)] px-3.5 py-3 text-[15px]"><span className="min-w-0 flex-1">Os produtos não carregaram e ficam bloqueados.</span><button type="button" onClick={() => void recarregarCatalogo()} className="min-h-11 shrink-0 rounded-xl bg-[var(--loja-tinta)] px-4 font-semibold text-[var(--loja-papel)]">Tentar de novo</button></div>}
      {!buscando && categorias.length > 1 && <AbasCategorias categorias={categorias.map((nome, i) => ({ id: `categoria-${i}`, nome }))} ativa={ativa} onEscolher={irParaCategoria} />}
      {buscando && produtos.length > 0 && <section aria-label="Resultados da busca" className="px-[18px] pb-1.5 pt-[22px]">
        <div className="mb-1.5 flex items-end justify-between gap-3"><h2 className={tituloSecao}>Resultados</h2><span className="pb-[3px] text-[13px] text-[var(--loja-apagado)]">{contagem(produtos.length)}</span></div>
        {produtos.map(linha)}
      </section>}
      {!buscando && categorias.map((categoria, i) => {
        const lista = produtos.filter(p => p.categoria === categoria);
        const banner = lista.find(p => p.categoriaImagem)?.categoriaImagem;
        return <section key={categoria} id={`categoria-${i}`} aria-labelledby={`categoria-${i}-titulo`} className="scroll-mt-16 px-[18px] pb-1.5 pt-[22px]">
          <div className="mb-1.5 flex items-end justify-between gap-3"><h2 id={`categoria-${i}-titulo`} className={tituloSecao}>{categoria}</h2><span className="pb-[3px] text-[13px] text-[var(--loja-apagado)]">{contagem(lista.length)}</span></div>
          {banner && <img src={banner} alt="" loading="lazy" decoding="async" className="mb-1 mt-2.5 block h-28 w-full rounded-2xl bg-[var(--loja-poco)] object-cover" />}
          {estiloDaCategoria(lista) === 'lista'
            ? <ListaBebidas itens={lista.map(p => ({ id: p.id, nome: p.descricao, ...precoDaLinha(p) }))} desligado={!opcoes} onEscolher={escolherPorId} />
            : lista.map(linha)}
        </section>;
      })}
      {!produtos.length && <div className="px-6 py-10 text-center text-[15px] leading-normal text-[var(--loja-apagado)]">
        {buscando ? <><p className="m-0">Nada encontrado para <b className="text-[var(--loja-tinta)]">"{busca.trim()}"</b>.</p><button type="button" onClick={() => setBusca('')} className="mt-3 min-h-11 rounded-xl bg-[var(--loja-tinta)] px-4 font-semibold text-[var(--loja-papel)]">Limpar busca</button></> : <p className="m-0">Nenhum produto disponível no cardápio.</p>}
      </div>}
    </div>
    <BarraCarrinho ref={barraRef} estilo="cardapio" quantidade={quantidadeTotal} valor={subtotal} visivel={quantidadeTotal > 0 && !carrinhoAberto && !campoEmFoco} onAbrir={() => setCarrinhoAberto(true)} />
    <FolhaCarrinho aberta={carrinhoAberto} onFechar={fecharCarrinho} onCloseAutoFocus={focoAoFecharCarrinho} removido={removido ? rotuloDoItemCarrinho(removido.item) : null} onDesfazer={desfazerRemocao} titulo="Seu pedido" descricao={menu.nome} itens={itensCarrinho} subtotal={subtotal} onQuantidade={mudarQuantidade} onRemoverAdicional={removerAdicional} rodape={<div className="flex gap-2.5">
      <Button variant="outline" className="h-[52px] flex-1 whitespace-normal rounded-[14px] border-[1.5px] border-[var(--loja-linha)] px-3 text-[15px] font-semibold leading-tight" onClick={fecharCarrinho}>Continuar comprando</Button>
      {itensCarrinho.length ? <Button asChild className="h-[52px] flex-[1.3] whitespace-normal rounded-[14px] px-3 text-base leading-tight [font-weight:750]"><Link to="/pedidos/$slug" params={{ slug: menu.slug }} search={{ carrinho: true }} onClick={() => setRemovido(null)}>Finalizar pedido</Link></Button> : <Button disabled className="h-[52px] flex-[1.3] rounded-[14px] text-base [font-weight:750]">Finalizar pedido</Button>}
    </div>} />
    <Dialog open={!!produtoComAdicionais} onOpenChange={aberto => { if (!aberto && !salvandoProduto) { setProdutoComAdicionais(null); setEscolhasPendentes(null); } }}>
      <DialogContent className="max-h-[90dvh] gap-0 overflow-y-auto rounded-[22px] border-0 bg-[var(--loja-papel)] p-[18px] text-[var(--loja-tinta)] [&>button:last-child]:grid [&>button:last-child]:h-11 [&>button:last-child]:w-11 [&>button:last-child]:place-items-center [&>button:last-child]:right-2.5 [&>button:last-child]:top-2.5 [&>button:last-child]:rounded-full [&>button:last-child]:opacity-100">
        <DialogTitle className="mb-0.5 mt-2.5 pr-11 text-[28px] uppercase leading-none [font-stretch:70%] [font-weight:900]">{produtoComAdicionais?.descricao}</DialogTitle>
        <DialogDescription className="mt-1 text-[15px] leading-[1.45] text-[var(--loja-apagado)]">Escolha um ou mais adicionais, ou adicione o produto sem eles.</DialogDescription>
        {[...new Set(adicionaisAbertos.map(item => item.subcategoria ?? 'Adicionais'))].map(nome => <section key={nome} aria-label={nome} className="mt-[18px] overflow-hidden rounded-2xl border border-[var(--loja-linha)] bg-[var(--loja-papel)]">
          <div className="flex items-center justify-between gap-2.5 bg-[var(--loja-poco)] px-3.5 py-3"><h3 className="m-0 text-base font-bold">{nome}</h3><span className="whitespace-nowrap rounded-md border border-[var(--loja-linha)] px-2 py-1 text-xs font-bold text-[var(--loja-apagado)]">Opcional</span></div>
          <div>{adicionaisAbertos.filter(item => (item.subcategoria ?? 'Adicionais') === nome).map(adicional => {
            const id = `adicional-${adicional.id}`;
            const selecionado = adicionaisSelecionados.includes(adicional.id);
            return <div key={adicional.id} className="flex min-h-[54px] items-center border-t border-[var(--loja-linha)] pl-3.5 first:border-t-0"><Checkbox id={id} checked={selecionado} onCheckedChange={() => setAdicionaisSelecionados(atual => selecionado ? atual.filter(item => item !== adicional.id) : [...atual, adicional.id])} className="h-[22px] w-[22px] rounded-md border-2 border-[#BDAF98] shadow-none data-[state=checked]:border-[var(--loja-destaque)] data-[state=checked]:bg-[var(--loja-destaque)] data-[state=checked]:text-[var(--loja-sobre-destaque)]" /><Label htmlFor={id} className="flex min-h-[54px] min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch whitespace-normal py-2 pl-3 pr-3.5 text-[15px] font-normal leading-snug"><span className="min-w-0 flex-1 break-words">{adicional.descricao}</span><span className="num shrink-0 text-sm text-[var(--loja-apagado)]">+ {dinheiro(precoCobrado(adicional))}</span></Label></div>;
          })}</div>
        </section>)}
        <Button disabled={salvandoProduto} className="mt-[18px] h-[52px] w-full justify-between rounded-[14px] px-4 text-base [font-weight:750]" onClick={() => { if (produtoComAdicionais) void adicionarProduto(produtoComAdicionais, adicionaisAbertos.filter(item => adicionaisSelecionados.includes(item.id)), escolhasPendentes); }}><span>{salvandoProduto ? 'Adicionando...' : 'Adicionar ao carrinho'}</span><span className="num"><span className="sr-only">Total com adicionais: </span>{dinheiro((escolhasPendentes ? escolhasPendentes.previa * escolhasPendentes.quantidade : produtoComAdicionais ? precoCobrado(produtoComAdicionais) ?? 0 : 0) + adicionaisAbertos.filter(item => adicionaisSelecionados.includes(item.id)).reduce((total, item) => total + (precoCobrado(item) ?? 0), 0))}</span></Button>
      </DialogContent>
    </Dialog>
    {folha && produtoDaFolha && catalogo && <EscolhasSheet
      produto={{ id: produtoDaFolha.id, descricao: produtoDaFolha.descricao, preco_venda: Number(produtoDaFolha.preco_venda), preco_loja: Number(produtoDaFolha.preco_loja) }}
      catalogo={catalogo.opcoes}
      modo={modoPreco}
      aparencia="loja"
      observacaoMax={limiteDaObservacao(ehTagSemGelo(catalogo.tags.find(t => produtoDaFolha.tags.includes(t.id) && t.modo_preco === modoPreco)))}
      onClose={() => setFolha(null)}
      onConfirmar={(r) => { const produto = folha; setFolha(null); abrirAdicionaisOuAdicionar(produto, r); }}
    />}
  </main></TemaLoja>;
}
