import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { queryOptions, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Bike, Search } from 'lucide-react';
import { carregarCardapio } from '@/lib/cardapio.functions';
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
  if (!menu) return null;
  const modos = modosCardapio(menu.precos);
  const modo = modos.includes(modoSelecionado) ? modoSelecionado : modos[0] ?? 'loja';
  const produtos = menu.produtos.filter(p => p.descricao.toLocaleLowerCase('pt-BR').includes(busca.toLocaleLowerCase('pt-BR')));
  const categorias = [...new Set(produtos.map(p => p.categoria))];
  const dinheiro = (valor: number | null) => Number(valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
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
      {categorias.map(categoria => <section key={categoria}><h2 className="border-b border-border pb-3 text-xl text-primary">{categoria}</h2><div className="grid sm:grid-cols-2 sm:gap-x-8">{produtos.filter(p => p.categoria === categoria).map(p => <article key={p.id} className="flex gap-3 border-b border-border py-5">
        {p.imagem && <img src={p.imagem} alt={p.descricao} loading="lazy" className="h-20 w-20 shrink-0 rounded-md object-cover" />}
        <div className="min-w-0 flex-1"><h3 className="break-words font-sans text-lg font-semibold">{p.descricao}</h3>{p.detalhes && <p className="mt-1 break-words text-sm text-muted-foreground">{p.detalhes}</p>}<p className="mt-2 font-semibold">{dinheiro(p[modo])}</p></div>
      </article>)}</div></section>)}
      {!produtos.length && <p className="py-12 text-center text-muted-foreground">{busca ? 'Nenhum produto encontrado.' : 'Nenhum produto disponível no cardápio.'}</p>}
    </div>
    <footer className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"><div className="mx-auto max-w-4xl"><Button asChild size="lg" className="w-full gap-3"><Link to="/pedidos/$slug" params={{ slug: menu.slug }}><Bike className="h-5 w-5" />DELIVERY</Link></Button></div></footer>
  </main>;
}
