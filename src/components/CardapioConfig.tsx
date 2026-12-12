import { useEffect, useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Link } from '@tanstack/react-router';
import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { carregarConfigCardapio, salvarConfigCardapio } from '@/lib/cardapio.functions';
import { normalizarNomeCardapio, type PrecosCardapio } from '@/lib/cardapio';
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
  const query = useQuery({ queryKey: ['config-cardapio', depositoId], enabled: !!depositoId,
    queryFn: () => { if (!depositoId) throw new Error('Selecione o estabelecimento.'); return carregar({ data: { deposito: depositoId } }); } });
  useEffect(() => { if (query.data) { setSlug(query.data.slug); setPrecos(query.data.precos); } }, [query.data]);
  const mutation = useMutation({
    mutationFn: () => { if (!depositoId) throw new Error('Selecione o estabelecimento.'); return salvar({ data: { deposito: depositoId, slug: normalizarNomeCardapio(slug), precos } }); },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['config-cardapio', depositoId] }); qc.invalidateQueries({ queryKey: ['cardapio-publico'] }); toast.success('Cardápio salvo.'); },
    onError: (error) => toast.error(error.message),
  });
  return <section className="max-w-2xl space-y-5 py-4">
    <h2 className="text-xl">Cardápio da loja</h2>
    {query.isPending ? <p>Carregando...</p> : query.isError ? <p className="text-destructive">{query.error.message}</p> : <>
      <div className="space-y-2"><Label htmlFor="cardapio-slug">Nome no endereço da loja</Label><Input id="cardapio-slug" value={slug} maxLength={60} onChange={e => setSlug(e.target.value)} onBlur={() => setSlug(normalizarNomeCardapio(slug))} placeholder="mazoli" />
      <p className="break-all text-sm text-muted-foreground">www.entregas.net.br/{normalizarNomeCardapio(slug)}</p></div>
      <div className="space-y-2"><Label htmlFor="cardapio-precos">Preços apresentados ao cliente</Label>
      <Select value={precos} onValueChange={(value) => { if (value === 'loja' || value === 'estoque' || value === 'ambos') setPrecos(value); }}><SelectTrigger id="cardapio-precos"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="loja">Somente Venda Loja</SelectItem><SelectItem value="estoque">Somente Venda Estoque</SelectItem><SelectItem value="ambos">Venda Loja e Venda Estoque</SelectItem></SelectContent></Select></div>
      <div className="flex flex-wrap gap-3"><Button onClick={() => mutation.mutate()} disabled={mutation.isPending || normalizarNomeCardapio(slug).length < 2}>{mutation.isPending ? 'Salvando...' : 'Salvar cardápio'}</Button>
      {query.data && <Button asChild variant="outline"><Link to="/$slug" params={{ slug: query.data.slug }} target="_blank"><ExternalLink className="h-4 w-4" />Abrir cardápio</Link></Button>}</div>
    </>}
  </section>;
}
