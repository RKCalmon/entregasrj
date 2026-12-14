import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ShoppingCart, Search, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { carregarCardapio } from '@/lib/cardapio.functions';
import { listarPortalPedidoDados } from '@/lib/portal-publico.functions';
import { chaveCarrinhoPedido, incluirItemCarrinho, lerCarrinhoPedido, quantidadeItemCarrinho, removerAdicionalCarrinho, removerItemCarrinho, valorItemCarrinho, type ItemCarrinhoPedido } from '@/lib/carrinho-pedido';
import { ehTagSemGelo } from '@/lib/sem-gelo';
import { useCatalogoRefresh } from '@/hooks/useRealtimeRefresh';
import { adicionaisDoProdutoCardapio, modoPrecoDoCardapio, modosCardapio, ordenarCategoriasCardapio, precoDoCardapio, precoVariaComEscolhas, produtosPrincipaisCardapio, type ProdutoCardapio } from '@/lib/cardapio';
import { linhasDasEscolhas, precoAPartirDe } from '@/lib/opcoes.shared';
import { temEscolhas } from '@/lib/opcoes-catalogo';
import { EscolhasSheet, retratoDaPrevia, type ResultadoEscolhas } from '@/components/EscolhasSheet';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
    return { meta: [{ title }, { name: 'description', content: description }, { property: 'og:title', content: title }, { property: 'og:description', content: description }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }] };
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
  useCatalogoRefresh(catalogo?.deposito?.id, [['cardapio-publico', slug], ['portal-pedido-publico', menu?.slug]]);
  useEffect(() => {
    if (!catalogo?.deposito) return;
    try {
      // Carrinho antigo (chave = produto): ganha o modo pelo preço quando o produto é conhecido.
      setCarrinho(lerCarrinhoPedido(window.localStorage.getItem(chaveCarrinhoPedido(catalogo.deposito.id)), catalogo.produtos));
    } catch {
      setCarrinho({});
    }
  }, [catalogo?.deposito?.id]);
  if (!menu) return null;
  const modos = modosCardapio(menu.precos);
  const modo = modos.includes(modoSelecionado) ? modoSelecionado : modos[0] ?? 'loja';
  const produtos = produtosPrincipaisCardapio(menu.produtos).filter(p => p.descricao.toLocaleLowerCase('pt-BR').includes(busca.toLocaleLowerCase('pt-BR')));
  const categorias = ordenarCategoriasCardapio([...new Set(produtos.map(p => p.categoria))]);
  const adicionaisAbertos = produtoComAdicionais ? adicionaisDoProdutoCardapio(menu.produtos, produtoComAdicionais) : [];
  const dinheiro = (valor: number | null) => Number(valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  // Os produtos só são escolhidos com o catálogo de opções carregado: sem ele não dá para saber se o
  // produto abre a folha de escolhas, e um produto com grupo não pode entrar pelo clique simples.
  const opcoes = statusCatalogo === 'success' ? catalogo.opcoes : undefined;
  const modoPreco = modoPrecoDoCardapio(menu.precos, modo);
  const produtoDaFolha = folha ? catalogo?.produtos.find(p => p.id === folha.id) : undefined;
  // O preço do cartão é o cobrado: o do modo do cardápio pelo produto do pedido (preço de loja
  // vazio cai no normal, como no banco); sem ele, o valor do cardápio.
  function precoDoCartao(p: ProdutoCardapio) {
    const doPedido = catalogo?.produtos.find(x => x.id === p.id);
    const base = doPedido ? precoDoCardapio(doPedido, menu!.precos, modo) : Number(p[modo] ?? 0);
    if (!opcoes || !precoVariaComEscolhas(opcoes, p.id)) return dinheiro(base);
    return `a partir de ${dinheiro(precoAPartirDe(opcoes, { id: p.id, preco_venda: base }))}`;
  }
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
      const carrinho = lerCarrinhoPedido(window.localStorage.getItem(chave));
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
          preco: Number(adicional[modo] ?? (modo === 'loja' ? disponivelAdicional.preco_loja : disponivelAdicional.preco_venda)),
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
  return <main className="min-h-dvh bg-background pb-32">
    <header className="border-b border-border"><div className="mx-auto flex max-w-4xl items-center gap-4 px-5 py-2 sm:gap-5 sm:py-8">
      {menu.logo && <img src={menu.logo} alt={menu.nome} className="h-16 w-16 shrink-0 rounded-md object-contain sm:h-28 sm:w-28" />}
      <div className="min-w-0"><h1 className="break-words text-2xl sm:text-3xl">{menu.nome}</h1>{menu.slogan && <p className="mt-0.5 text-muted-foreground sm:mt-2">{menu.slogan}</p>}<p className="mt-0.5 text-sm text-primary sm:mt-2">Cardápio</p></div>
    </div></header>
    <div className="mx-auto max-w-4xl space-y-4 px-5 pt-0 pb-3 sm:space-y-8 sm:py-6">
      <div className={modos.length > 1 ? 'flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between' : 'hidden sm:flex sm:flex-row sm:items-center sm:justify-between'}>
        {modos.length > 1 && <Tabs value={modo} onValueChange={v => { if (v === 'loja' || v === 'estoque') setModo(v); }}><TabsList><TabsTrigger value="loja">Cardápio 1</TabsTrigger><TabsTrigger value="estoque">Cardápio 2</TabsTrigger></TabsList></Tabs>}
        <div className="relative hidden sm:block sm:w-72"><Search aria-hidden className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Buscar produto no cardápio" placeholder="Buscar produto" className="pl-9" value={busca} onChange={e => setBusca(e.target.value)} /></div>
      </div>
      {statusCatalogo === 'error' && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/40 p-3 text-sm text-destructive"><span>Os produtos não carregaram e ficam bloqueados.</span><Button variant="outline" className="min-h-11" onClick={() => void recarregarCatalogo()}>Tentar de novo</Button></div>}
      {categorias.length > 1 && <nav aria-label="Categorias" className="sticky top-0 z-20 -mx-5 border-b border-border bg-background/95 px-5 pb-2 pt-1 backdrop-blur sm:py-3"><h2 className="mb-1 font-sans text-base font-semibold sm:mb-3 sm:text-lg">Categorias</h2><div className="flex gap-4 overflow-x-auto pb-2 [scrollbar-width:none]">{categorias.map((categoria, i) => { const img = produtos.find(p => p.categoria === categoria && p.categoriaImagem)?.categoriaImagem ?? produtos.find(p => p.categoria === categoria && p.imagem)?.imagem; return <button key={categoria} type="button" onClick={() => document.getElementById(`categoria-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="flex w-20 shrink-0 flex-col items-center gap-2 text-center">
        <span className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-2 border-primary bg-muted">{img ? <img src={img} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="text-2xl font-semibold text-primary">{categoria.charAt(0).toUpperCase()}</span>}</span>
        <span className="line-clamp-2 text-xs font-medium">{categoria}</span></button>; })}</div></nav>}
      {categorias.map((categoria, i) => <section key={categoria} id={`categoria-${i}`} className="scroll-mt-64"><h2 className="border-b border-border pb-3 text-xl text-primary">{categoria}</h2><div className="grid sm:grid-cols-2 sm:gap-x-8">{produtos.filter(p => p.categoria === categoria).map(p => <Button key={p.id} variant="ghost" aria-label={`Adicionar ${p.descricao} ao carrinho`} disabled={!opcoes} onClick={() => selecionarProduto(p)} className="h-auto w-full items-start justify-start gap-3 whitespace-normal rounded-none border-b border-border px-0 py-5 text-left">
        {p.imagem && <img src={p.imagem} alt={p.descricao} loading="lazy" className="h-20 w-20 shrink-0 rounded-md object-cover" />}
        <span className="min-w-0 flex-1"><span className="block break-words font-sans text-lg font-semibold">{p.descricao}</span>{p.detalhes && <span className="mt-1 block break-words text-sm font-normal text-muted-foreground">{p.detalhes}</span>}<span className="mt-2 block font-semibold">{precoDoCartao(p)}</span></span><Plus aria-hidden className="mt-1 shrink-0 text-primary" />
      </Button>)}</div></section>)}
      {!produtos.length && <p className="py-12 text-center text-muted-foreground">{busca ? 'Nenhum produto encontrado.' : 'Nenhum produto disponível no cardápio.'}</p>}
    </div>
    <footer className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"><div className="mx-auto max-w-4xl"><Button size="lg" className="w-full gap-3" onClick={() => setCarrinhoAberto(true)}><ShoppingCart className="h-5 w-5" />Ver carrinho{Object.values(carrinho).length > 0 && <span>({Object.values(carrinho).reduce((s, p) => s + quantidadeItemCarrinho(p), 0)})</span>}</Button></div></footer>
    <Dialog open={carrinhoAberto} onOpenChange={setCarrinhoAberto}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Seu carrinho</DialogTitle><DialogDescription>{menu.nome}</DialogDescription></DialogHeader>
        <div className="divide-y divide-border">
          {Object.values(carrinho).map(item => <div key={item.id} className="py-3">
            <div className="flex items-start justify-between gap-4"><div className="min-w-0"><p className="break-words font-semibold">{item.descricao}</p>{!!item.linhas?.length && <ul className="mt-1 text-sm text-muted-foreground">{item.linhas.map((linha, i) => <li key={i} className="break-words">{linha}</li>)}</ul>}<p className="mt-1 text-sm text-muted-foreground">{item.qtd} {item.unidade} × {dinheiro(item.preco)}</p></div><div className="flex shrink-0 items-center gap-1"><p className="font-semibold">{dinheiro(valorItemCarrinho(item))}</p><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Remover ${item.descricao} do carrinho`} onClick={() => removerProduto(item.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button></div></div>
            {item.adicionais?.map(adicional => <div key={adicional.id} className="ml-4 mt-2 flex items-start justify-between gap-3 border-l-2 border-primary/40 pl-3"><div className="min-w-0"><p className="break-words text-sm font-medium">+ {adicional.qtd} × {adicional.descricao}</p>{adicional.subcategoria && <p className="text-xs text-muted-foreground">{adicional.subcategoria} · adicional de {item.descricao}</p>}</div><div className="flex shrink-0 items-center gap-1"><p className="text-sm">{dinheiro(adicional.preco * adicional.qtd)}</p><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Remover ${adicional.descricao} de ${item.descricao}`} onClick={() => removerAdicional(item.id, adicional.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button></div></div>)}
          </div>)}
          {!Object.values(carrinho).length && <p className="py-6 text-center text-muted-foreground">Seu carrinho está vazio.</p>}
        </div>
        <div className="flex justify-between gap-3 border-t border-border pt-4 font-semibold"><span>Subtotal</span><span>{dinheiro(Object.values(carrinho).reduce((s, item) => s + valorItemCarrinho(item), 0))}</span></div>
        <div className="grid gap-3 sm:grid-cols-2"><Button variant="outline" className="h-auto min-h-10 whitespace-normal" onClick={() => setCarrinhoAberto(false)}>Continuar comprando</Button>{Object.values(carrinho).length ? <Button asChild className="h-auto min-h-10 whitespace-normal"><Link to="/pedidos/$slug" params={{ slug: menu.slug }} search={{ carrinho: true }}>Finalizar pedido</Link></Button> : <Button disabled>Finalizar pedido</Button>}</div>
      </DialogContent>
    </Dialog>
    <Dialog open={!!produtoComAdicionais} onOpenChange={aberto => { if (!aberto && !salvandoProduto) { setProdutoComAdicionais(null); setEscolhasPendentes(null); } }}>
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
        <div className="flex justify-between border-t border-border pt-4 font-semibold"><span>Total com adicionais</span><span>{dinheiro((escolhasPendentes ? escolhasPendentes.previa * escolhasPendentes.quantidade : Number(produtoComAdicionais?.[modo] ?? 0)) + adicionaisAbertos.filter(item => adicionaisSelecionados.includes(item.id)).reduce((total, item) => total + Number(item[modo] ?? 0), 0))}</span></div>
        <Button disabled={salvandoProduto} onClick={() => { if (produtoComAdicionais) void adicionarProduto(produtoComAdicionais, adicionaisAbertos.filter(item => adicionaisSelecionados.includes(item.id)), escolhasPendentes); }}>{salvandoProduto ? 'Adicionando...' : 'Adicionar ao carrinho'}</Button>
      </DialogContent>
    </Dialog>
    {folha && produtoDaFolha && catalogo && <EscolhasSheet
      produto={{ id: produtoDaFolha.id, descricao: produtoDaFolha.descricao, preco_venda: Number(produtoDaFolha.preco_venda), preco_loja: Number(produtoDaFolha.preco_loja) }}
      catalogo={catalogo.opcoes}
      modo={modoPreco}
      onClose={() => setFolha(null)}
      onConfirmar={(r) => { const produto = folha; setFolha(null); abrirAdicionaisOuAdicionar(produto, r); }}
    />}
  </main>;
}
