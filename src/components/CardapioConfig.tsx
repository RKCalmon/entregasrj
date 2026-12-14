import { useEffect, useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Link } from '@tanstack/react-router';
import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { carregarConfigCardapio, salvarConfigCardapio } from '@/lib/cardapio.functions';
import { normalizarNomeCardapio, type PrecosCardapio } from '@/lib/cardapio';
import { CORES_SUGERIDAS, corParaSalvar, normalizarCorLoja, paletaDaLoja } from '@/lib/cor-loja';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export function CardapioConfig({ depositoId }: { depositoId: string | null }) {
  const carregar = useServerFn(carregarConfigCardapio);
  const salvar = useServerFn(salvarConfigCardapio);
  const qc = useQueryClient();
  const [slug, setSlug] = useState('');
  const [precos, setPrecos] = useState<PrecosCardapio>('loja');
  const [cor, setCor] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['config-cardapio', depositoId], enabled: !!depositoId,
    queryFn: () => { if (!depositoId) throw new Error('Selecione o estabelecimento.'); return carregar({ data: { deposito: depositoId } }); } });
  useEffect(() => { if (query.data) { setSlug(query.data.slug); setPrecos(query.data.precos); setCor(query.data.cor ?? null); } }, [query.data]);
  const mutation = useMutation({
    mutationFn: () => { if (!depositoId) throw new Error('Selecione o estabelecimento.'); return salvar({ data: { deposito: depositoId, slug: normalizarNomeCardapio(slug), precos, cor: corParaSalvar(query.data?.cor ?? null, cor) } }); },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['config-cardapio', depositoId] }); qc.invalidateQueries({ queryKey: ['cardapio-publico'] }); qc.invalidateQueries({ queryKey: ['portal-pedido-publico'] }); toast.success('Cardápio salvo.'); },
    onError: (error) => toast.error(error.message),
  });
  return <section className="max-w-2xl space-y-5 py-4">
    <h2 className="text-xl">Cardápio da loja</h2>
    {query.isPending ? <p>Carregando...</p> : query.isError ? <p className="text-destructive">{query.error.message}</p> : <>
      <div className="space-y-2"><Label htmlFor="cardapio-slug">Nome no endereço da loja</Label><Input id="cardapio-slug" value={slug} maxLength={60} onChange={e => setSlug(e.target.value)} onBlur={() => setSlug(normalizarNomeCardapio(slug))} placeholder="mazoli" />
      <p className="break-all text-sm text-muted-foreground">www.entregas.net.br/{normalizarNomeCardapio(slug)}</p></div>
      <div className="space-y-2"><Label htmlFor="cardapio-precos">Preços apresentados ao cliente</Label>
      <Select value={precos} onValueChange={(value) => { if (value === 'loja' || value === 'estoque' || value === 'ambos') setPrecos(value); }}><SelectTrigger id="cardapio-precos"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="loja">Somente Venda Loja</SelectItem><SelectItem value="estoque">Somente Venda Estoque</SelectItem><SelectItem value="ambos">Venda Loja e Venda Estoque</SelectItem></SelectContent></Select></div>
      <fieldset className="space-y-2"><legend className="text-sm font-medium">Cor da loja</legend>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" className="min-h-11 min-w-11" aria-pressed={cor === null} onClick={() => setCor(null)}>Padrão</Button>
        {CORES_SUGERIDAS.map(c => <button key={c.cor} type="button" aria-label={c.nome} aria-pressed={cor === c.cor} title={c.nome} onClick={() => setCor(c.cor)}
          className={`h-11 w-11 rounded-md border-2 ${cor === c.cor ? 'border-foreground ring-2 ring-ring' : 'border-border'}`} style={{ backgroundColor: c.cor }} />)}
        <Label htmlFor="cardapio-cor-outra" className="ml-2 text-sm">Outra cor</Label>
        <input id="cardapio-cor-outra" type="color" className="h-11 w-11 cursor-pointer rounded-md border border-border bg-transparent p-1" value={normalizarCorLoja(cor)?.toLowerCase() ?? paletaDaLoja(null, 'cardapio').cor.toLowerCase()} onChange={e => setCor(normalizarCorLoja(e.target.value))} />
      </div>
      <div className="flex items-center justify-center rounded-lg text-sm font-semibold" style={{ height: 58, backgroundColor: paletaDaLoja(cor, 'cardapio').cor, color: paletaDaLoja(cor, 'cardapio').sobreCor }}>Ver carrinho · R$ 0,00</div></fieldset>
      <div className="flex flex-wrap gap-3"><Button onClick={() => mutation.mutate()} disabled={mutation.isPending || normalizarNomeCardapio(slug).length < 2}>{mutation.isPending ? 'Salvando...' : 'Salvar cardápio'}</Button>
      {query.data && <Button asChild variant="outline"><Link to="/$slug" params={{ slug: query.data.slug }} target="_blank"><ExternalLink className="h-4 w-4" />Abrir cardápio</Link></Button>}</div>
    </>}
  </section>;
}
