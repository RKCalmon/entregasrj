import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ShoppingCart, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { carregarCardapio } from '@/lib/cardapio.functions';
import { listarPortalPedidoDados } from '@/lib/portal-publico.functions';
import { chaveCarrinhoPedido, incluirItemCarrinho, lerCarrinhoPedido, quantidadeItemCarrinho, removerAdicionalCarrinho, removerItemCarrinho, valorItemCarrinho, type ItemCarrinhoPedido } from '@/lib/carrinho-pedido';
import { ehTagSemGelo } from '@/lib/sem-gelo';
import { useCatalogoRefresh } from '@/hooks/useRealtimeRefresh';
import { useDisponibilidadeEntregas } from '@/hooks/useDisponibilidadeEntregas';
import { useScrollSpy } from '@/hooks/useScrollSpy';
import { estiloDaCategoria, fatosDaLoja, filtrarCardapio } from '@/lib/loja-visual';
import { CorDaLoja, TemaLoja, headLoja } from '@/components/loja/TemaLoja';
import { CabecalhoLoja } from '@/components/loja/CabecalhoLoja';
import { BuscaCardapio } from '@/components/loja/BuscaCardapio';
import { AbasCategorias } from '@/components/loja/AbasCategorias';
import { LinhaProduto } from '@/components/loja/LinhaProduto';
import { ListaBebidas } from '@/components/loja/ListaBebidas';
import { adicionaisDoProdutoCardapio, modosCardapio, ordenarCategoriasCardapio, produtosPrincipaisCardapio, type ProdutoCardapio } from '@/lib/cardapio';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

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
    return { meta: [{ title }, { name: 'description', content: description }, { property: 'og:title', content: title }, { property: 'og:description', content: description }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, ...loja.meta], links: loja.links };
  },
  component: CardapioPage,
  notFoundComponent: () => <main className="mx-auto max-w-lg px-5 py-20 text-center"><h1 className="text-2xl">Cardápio não encontrado</h1><p className="mt-3 text-muted-foreground">Confira o endereço da loja.</p></main>,
  errorComponent: ({ reset }) => <main className="mx-auto max-w-lg px-5 py-20 text-center"><h1 className="text-2xl">Não foi possível carregar o cardápio</h1><Button className="mt-5" onClick={reset}>Tentar novamente</Button></main>,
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
  const [produtoComAdicionais, setProdutoComAdicionais] = useState<ProdutoCardapio | null>(null);
  const [adicionaisSelecionados, setAdicionaisSelecionados] = useState<string[]>([]);
  const [salvandoProduto, setSalvandoProduto] = useState(false);
  const { data: catalogo } = useQuery({
    queryKey: ['portal-pedido-publico', menu?.slug],
    queryFn: () => listarPortalPedidoDados({ data: { slug: menu?.slug } }),
    enabled: !!menu,
    staleTime: 30_000,
  });
  // Cardápio ao vivo: aviso sem dados do canal catalogo:<loja> (0051) busca de novo.
  useCatalogoRefresh(catalogo?.deposito?.id, [['cardapio-publico', slug], ['portal-pedido-publico', menu?.slug]]);
  useEffect(() => {
    if (!catalogo?.deposito) return;
    try {
      setCarrinho(lerCarrinhoPedido(window.localStorage.getItem(chaveCarrinhoPedido(catalogo.deposito.id))));
    } catch {
      setCarrinho({});
    }
  }, [catalogo?.deposito?.id]);
  const { data: disponivel } = useDisponibilidadeEntregas(catalogo?.deposito?.id);
  const buscando = busca.trim().length > 0;
  const produtos = filtrarCardapio(produtosPrincipaisCardapio(menu?.produtos ?? []), busca);
  const categorias = ordenarCategoriasCardapio([...new Set(produtos.map(p => p.categoria))]);
  const idsCategorias = buscando ? [] : categorias.map((_, i) => `categoria-${i}`);
  const ativa = useScrollSpy(idsCategorias, 72);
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
  const linha = (p: ProdutoCardapio) => <LinhaProduto key={p.id} nome={p.descricao} descricao={p.detalhes} preco={p[modo]} imagem={p.imagem} onEscolher={() => selecionarProduto(p)} />;
  const tituloSecao = 'm-0 text-[30px] uppercase leading-[.95] tracking-[.01em] [font-stretch:66%] [font-weight:900]';
  const contagem = (n: number) => `${n} ${n === 1 ? 'item' : 'itens'}`;
  const adicionaisAbertos = produtoComAdicionais ? adicionaisDoProdutoCardapio(menu.produtos, produtoComAdicionais) : [];
  const dinheiro = (valor: number | null) => Number(valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  function selecionarProduto(produto: ProdutoCardapio) {
    if (adicionaisDoProdutoCardapio(menu?.produtos ?? [], produto).length) {
      setProdutoComAdicionais(produto);
      setAdicionaisSelecionados([]);
      return;
    }
    void adicionarProduto(produto);
  }
  async function adicionarProduto(produto: ProdutoCardapio, adicionais: ProdutoCardapio[] = []) {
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
      const carrinho = lerCarrinhoPedido(window.localStorage.getItem(chave));
      const tag = dados.tags.find(t => disponivel.tags.includes(t.id) && t.modo_preco === (modo === 'loja' ? 'loja' : 'deposito'));
      const preco = Number(produto[modo] ?? (modo === 'loja' ? disponivel.preco_loja : disponivel.preco_venda));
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
          preco: Number(adicional[modo] ?? (modo === 'loja' ? disponivelAdicional.preco_loja : disponivelAdicional.preco_venda)),
          qtd: 1,
          ...(adicional.subcategoria ? { subcategoria: adicional.subcategoria } : {}),
        });
      }
      const atualizado = incluirItemCarrinho(carrinho, { id: disponivel.id, descricao: disponivel.descricao, unidade: disponivel.unidade, preco, sem_gelo: ehTagSemGelo(tag), adicionais: itensAdicionais });
      window.localStorage.setItem(chave, JSON.stringify(atualizado));
      setCarrinho(atualizado);
      setProdutoComAdicionais(null);
      setAdicionaisSelecionados([]);
      toast.success(`${produto.descricao} adicionado ao carrinho.`);
    } catch {
      toast.error('Não foi possível adicionar o produto ao carrinho. Tente novamente.');
    } finally {
      adicionando.current = false;
      setSalvandoProduto(false);
    }
  }
  function removerProduto(id: string) {
    const depositoId = catalogo?.deposito?.id;
    if (!depositoId) return;
    const chave = chaveCarrinhoPedido(depositoId);
    const atualizado = removerItemCarrinho(lerCarrinhoPedido(window.localStorage.getItem(chave)), id);
    if (Object.keys(atualizado).length) window.localStorage.setItem(chave, JSON.stringify(atualizado));
    else window.localStorage.removeItem(chave);
    setCarrinho(atualizado);
  }
  function removerAdicional(produtoId: string, adicionalId: string) {
    const depositoId = catalogo?.deposito?.id;
    if (!depositoId) return;
    const chave = chaveCarrinhoPedido(depositoId);
    const atualizado = removerAdicionalCarrinho(lerCarrinhoPedido(window.localStorage.getItem(chave)), produtoId, adicionalId);
    window.localStorage.setItem(chave, JSON.stringify(atualizado));
    setCarrinho(atualizado);
  }
  return <TemaLoja estilo="cardapio"><CorDaLoja cor={menu.corDestaque} estilo="cardapio" /><main className="min-h-dvh bg-background pb-32">
    <div className="mx-auto max-w-[680px]">
      <CabecalhoLoja estilo="cardapio" nome={menu.nome} logo={menu.logo} slogan={menu.slogan} fatos={fatos} />
      {modos.length > 1 && <div role="group" aria-label="Escolha o cardápio" className="mx-[18px] mt-2 flex w-fit gap-1 rounded-full bg-[var(--loja-poco)] p-1">
        {(['loja', 'estoque'] as const).map((m, i) => <button key={m} type="button" aria-pressed={modo === m} onClick={() => setModo(m)} className={'min-h-10 rounded-full px-4 text-[15px] font-semibold ' + (modo === m ? 'bg-[var(--loja-tinta)] text-[var(--loja-papel)]' : 'text-[var(--loja-apagado)]')}>Cardápio {i + 1}</button>)}
      </div>}
      <BuscaCardapio valor={busca} onMudar={setBusca} placeholder="Buscar: pizza, água, lanche…" />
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
            ? <ListaBebidas itens={lista.map(p => ({ id: p.id, nome: p.descricao, preco: p[modo] }))} onEscolher={escolherPorId} />
            : lista.map(linha)}
        </section>;
      })}
      {!produtos.length && <div className="px-6 py-10 text-center text-[15px] leading-normal text-[var(--loja-apagado)]">
        {buscando ? <><p className="m-0">Nada encontrado para <b className="text-[var(--loja-tinta)]">"{busca.trim()}"</b>.</p><button type="button" onClick={() => setBusca('')} className="mt-3 min-h-11 rounded-xl bg-[var(--loja-tinta)] px-4 font-semibold text-[var(--loja-papel)]">Limpar busca</button></> : <p className="m-0">Nenhum produto disponível no cardápio.</p>}
      </div>}
    </div>
    <footer className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"><div className="mx-auto max-w-4xl"><Button size="lg" className="w-full gap-3" onClick={() => setCarrinhoAberto(true)}><ShoppingCart className="h-5 w-5" />Ver carrinho{Object.values(carrinho).length > 0 && <span>({Object.values(carrinho).reduce((s, p) => s + quantidadeItemCarrinho(p), 0)})</span>}</Button></div></footer>
    <Dialog open={carrinhoAberto} onOpenChange={setCarrinhoAberto}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Seu carrinho</DialogTitle><DialogDescription>{menu.nome}</DialogDescription></DialogHeader>
        <div className="divide-y divide-border">
          {Object.values(carrinho).map(item => <div key={item.id} className="py-3">
            <div className="flex items-start justify-between gap-4"><div className="min-w-0"><p className="break-words font-semibold">{item.descricao}</p><p className="mt-1 text-sm text-muted-foreground">{item.qtd} {item.unidade} × {dinheiro(item.preco)}</p></div><div className="flex shrink-0 items-center gap-1"><p className="font-semibold">{dinheiro(valorItemCarrinho(item))}</p><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Remover ${item.descricao} do carrinho`} onClick={() => removerProduto(item.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button></div></div>
            {item.adicionais?.map(adicional => <div key={adicional.id} className="ml-4 mt-2 flex items-start justify-between gap-3 border-l-2 border-primary/40 pl-3"><div className="min-w-0"><p className="break-words text-sm font-medium">+ {adicional.qtd} × {adicional.descricao}</p>{adicional.subcategoria && <p className="text-xs text-muted-foreground">{adicional.subcategoria} · adicional de {item.descricao}</p>}</div><div className="flex shrink-0 items-center gap-1"><p className="text-sm">{dinheiro(adicional.preco * adicional.qtd)}</p><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Remover ${adicional.descricao} de ${item.descricao}`} onClick={() => removerAdicional(item.id, adicional.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button></div></div>)}
          </div>)}
          {!Object.values(carrinho).length && <p className="py-6 text-center text-muted-foreground">Seu carrinho está vazio.</p>}
        </div>
        <div className="flex justify-between gap-3 border-t border-border pt-4 font-semibold"><span>Subtotal</span><span>{dinheiro(Object.values(carrinho).reduce((s, item) => s + valorItemCarrinho(item), 0))}</span></div>
        <div className="grid gap-3 sm:grid-cols-2"><Button variant="outline" className="h-auto min-h-10 whitespace-normal" onClick={() => setCarrinhoAberto(false)}>Continuar comprando</Button>{Object.values(carrinho).length ? <Button asChild className="h-auto min-h-10 whitespace-normal"><Link to="/pedidos/$slug" params={{ slug: menu.slug }} search={{ carrinho: true }}>Finalizar pedido</Link></Button> : <Button disabled>Finalizar pedido</Button>}</div>
      </DialogContent>
    </Dialog>
    <Dialog open={!!produtoComAdicionais} onOpenChange={aberto => { if (!aberto && !salvandoProduto) setProdutoComAdicionais(null); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Adicionais para {produtoComAdicionais?.descricao}</DialogTitle><DialogDescription>Escolha um ou mais itens, ou adicione o produto sem adicionais.</DialogDescription></DialogHeader>
        {[...new Set(adicionaisAbertos.map(item => item.subcategoria ?? 'Adicionais'))].map(nome => <section key={nome}>
          <h3 className="mb-2 font-semibold text-primary">{nome}</h3>
          <div className="divide-y divide-border">{adicionaisAbertos.filter(item => (item.subcategoria ?? 'Adicionais') === nome).map(adicional => {
            const id = `adicional-${adicional.id}`;
            const selecionado = adicionaisSelecionados.includes(adicional.id);
            return <div key={adicional.id} className="flex items-center gap-3 py-3"><Checkbox id={id} checked={selecionado} onCheckedChange={() => setAdicionaisSelecionados(atual => selecionado ? atual.filter(item => item !== adicional.id) : [...atual, adicional.id])} /><Label htmlFor={id} className="min-w-0 flex-1 cursor-pointer whitespace-normal"><span className="block break-words">{adicional.descricao}</span><span className="mt-1 block text-sm font-normal text-muted-foreground">+ {dinheiro(adicional[modo])}</span></Label></div>;
          })}</div>
        </section>)}
        <div className="flex justify-between border-t border-border pt-4 font-semibold"><span>Total com adicionais</span><span>{dinheiro(Number(produtoComAdicionais?.[modo] ?? 0) + adicionaisAbertos.filter(item => adicionaisSelecionados.includes(item.id)).reduce((total, item) => total + Number(item[modo] ?? 0), 0))}</span></div>
        <Button disabled={salvandoProduto} onClick={() => { if (produtoComAdicionais) void adicionarProduto(produtoComAdicionais, adicionaisAbertos.filter(item => adicionaisSelecionados.includes(item.id))); }}>{salvandoProduto ? 'Adicionando...' : 'Adicionar ao carrinho'}</Button>
      </DialogContent>
    </Dialog>
  </main></TemaLoja>;
}
