import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { queryOptions, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Bike, Search, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { carregarCardapio } from '@/lib/cardapio.functions';
import { listarPortalPedidoDados } from '@/lib/portal-publico.functions';
import { chaveCarrinhoPedido, incluirItemCarrinho, lerCarrinhoPedido } from '@/lib/carrinho-pedido';
import { ehTagSemGelo } from '@/lib/sem-gelo';
import { modosCardapio } from '@/lib/cardapio';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

const menuQuery = (slug: string) => queryOptions({ queryKey: ['cardapio-publico', slug], queryFn: () => carregarCardapio({ data: { slug } }), staleTime: 60_000 });
export const Route = createFileRoute('/$slug')({
  loader: async ({ params, context }) => {
    const menu = await context.queryClient.ensureQueryData(menuQuery(params.slug));
    if (!menu) throw notFound();
    return menu;
  },
  head: ({ loaderData }) => {
    const title = loaderData ? `${loaderData.nome} — Cardápio` : 'Cardápio indisponível — Entregas.net.br';
    const description = loaderData ? `Consulte o cardápio de ${loaderData.nome} e faça seu pedido pelo DELIVERY.` : 'Cardápio do estabelecimento.';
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
  if (!menu) return null;
  const modos = modosCardapio(menu.precos);
  const modo = modos.includes(modoSelecionado) ? modoSelecionado : modos[0] ?? 'loja';
  const produtos = menu.produtos.filter(p => p.descricao.toLocaleLowerCase('pt-BR').includes(busca.toLocaleLowerCase('pt-BR')));
  const categorias = [...new Set(produtos.map(p => p.categoria))];
  const dinheiro = (valor: number | null) => Number(valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  async function adicionarProduto(produto: NonNullable<typeof menu>['produtos'][number]) {
    if (!menu || adicionando.current) return;
    adicionando.current = true;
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
      const atualizado = incluirItemCarrinho(carrinho, { id: disponivel.id, descricao: disponivel.descricao, unidade: disponivel.unidade, preco, sem_gelo: ehTagSemGelo(tag) });
      window.localStorage.setItem(chave, JSON.stringify(atualizado));
      toast.success(`${produto.descricao} adicionado ao carrinho.`);
    } catch {
      toast.error('Não foi possível adicionar o produto ao carrinho. Tente novamente.');
    } finally {
      adicionando.current = false;
    }
  }
  return <main className="min-h-dvh bg-background pb-32">
    <header className="border-b border-border"><div className="mx-auto flex max-w-4xl items-center gap-5 px-5 py-8">
      {menu.logo && <img src={menu.logo} alt={menu.nome} className="h-20 w-20 shrink-0 rounded-md object-contain sm:h-28 sm:w-28" />}
      <div className="min-w-0"><h1 className="break-words text-2xl sm:text-3xl">{menu.nome}</h1>{menu.slogan && <p className="mt-2 text-muted-foreground">{menu.slogan}</p>}<p className="mt-2 text-sm text-primary">Cardápio</p></div>
    </div></header>
    <div className="mx-auto max-w-4xl space-y-8 px-5 py-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        {modos.length > 1 ? <Tabs value={modo} onValueChange={v => { if (v === 'loja' || v === 'estoque') setModo(v); }}><TabsList><TabsTrigger value="loja">Venda Loja</TabsTrigger><TabsTrigger value="estoque">Venda Estoque</TabsTrigger></TabsList></Tabs> : <h2 className="text-lg">{modo === 'loja' ? 'Venda Loja' : 'Venda Estoque'}</h2>}
        <div className="relative sm:w-72"><Search aria-hidden className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Buscar produto no cardápio" placeholder="Buscar produto" className="pl-9" value={busca} onChange={e => setBusca(e.target.value)} /></div>
      </div>
      {categorias.map(categoria => <section key={categoria}><h2 className="border-b border-border pb-3 text-xl text-primary">{categoria}</h2><div className="grid sm:grid-cols-2 sm:gap-x-8">{produtos.filter(p => p.categoria === categoria).map(p => <Button key={p.id} variant="ghost" aria-label={`Adicionar ${p.descricao} ao carrinho`} onClick={() => void adicionarProduto(p)} className="h-auto w-full items-start justify-start gap-3 whitespace-normal rounded-none border-b border-border px-0 py-5 text-left">
        {p.imagem && <img src={p.imagem} alt={p.descricao} loading="lazy" className="h-20 w-20 shrink-0 rounded-md object-cover" />}
        <span className="min-w-0 flex-1"><span className="block break-words font-sans text-lg font-semibold">{p.descricao}</span>{p.detalhes && <span className="mt-1 block break-words text-sm font-normal text-muted-foreground">{p.detalhes}</span>}<span className="mt-2 block font-semibold">{dinheiro(p[modo])}</span></span><Plus aria-hidden className="mt-1 shrink-0 text-primary" />
      </Button>)}</div></section>)}
      {!produtos.length && <p className="py-12 text-center text-muted-foreground">{busca ? 'Nenhum produto encontrado.' : 'Nenhum produto disponível no cardápio.'}</p>}
    </div>
    <footer className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"><div className="mx-auto max-w-4xl"><Button asChild size="lg" className="w-full gap-3"><Link to="/pedidos/$slug" params={{ slug: menu.slug }}><Bike className="h-5 w-5" />DELIVERY</Link></Button></div></footer>
  </main>;
}
