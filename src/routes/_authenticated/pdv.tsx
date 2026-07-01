import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useEffect, useMemo } from "react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useCaixaAberto } from "@/hooks/useCaixaAberto";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShoppingCart, AlertCircle } from "lucide-react";
import { VendaEditor } from "@/components/VendaEditor";
import { format } from "date-fns";
import { z } from "zod";

const pdvSearchSchema = z.object({
  nova: z.boolean().optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/pdv")({
  validateSearch: (search) => pdvSearchSchema.parse(search),
  head: () => ({ meta: [{ title: "PDV — Gestão Total" }] }),
  component: PdvPage,
});

const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function PdvPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: caixa } = useCaixaAberto();
  const [vendaId, setVendaId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [askNew, setAskNew] = useState(false);
  const [dataDe, setDataDe] = useState("");
  const [dataAte, setDataAte] = useState("");
  const { nova } = Route.useSearch();

  const periodo = useMemo(() => {
    if (dataDe || dataAte) {
      const de = dataDe ? new Date(`${dataDe}T00:00:00`) : null;
      const ate = dataAte ? new Date(`${dataAte}T23:59:59.999`) : null;
      return { de, ate, custom: true };
    }
    if (caixa?.aberto_em) {
      const d = new Date(caixa.aberto_em);
      const de = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
      const ate = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
      return { de, ate, custom: false };
    }
    return { de: null as Date | null, ate: null as Date | null, custom: false };
  }, [dataDe, dataAte, caixa?.aberto_em]);

  const { data: vendas = [] } = useQuery({
    queryKey: ["vendas", "balcao", periodo.de?.toISOString(), periodo.ate?.toISOString()],
    enabled: !!caixa && !!periodo.de && !!periodo.ate,
    queryFn: async () => {
      let q = supabase
        .from("vendas")
        .select("*, cliente:clientes(nome), itens:venda_itens(quantidade, preco_unitario)")
        .eq("tipo", "balcao")
        .eq("status", "finalizada")
        .order("created_at", { ascending: false })
        .limit(500);
      if (periodo.de) q = q.gte("created_at", periodo.de.toISOString());
      if (periodo.ate) q = q.lte("created_at", periodo.ate.toISOString());
      const { data } = await q;
      return (data ?? []).filter((v: any) => {
        const subtotal = (v.itens ?? []).reduce((s: number, i: any) => s + Number(i.quantidade) * Number(i.preco_unitario), 0);
        return Number(v.total ?? 0) > 0 || subtotal > 0;
      });
    },
  });


  async function novaVenda() {
    if (!caixa) return;
    setVendaId(null);
    setEditorOpen(true);
  }

  useEffect(() => {
    if (nova && caixa) {
      // Clear the query parameter so reloading the page doesn't keep opening new sales
      navigate({ to: "/pdv", search: { nova: undefined }, replace: true });
      novaVenda();
    }
  }, [nova, caixa]);

  if (!caixa) {
    return (
      <div>
        <PageHeader title="PDV - Balcão" description="Vendas no balcão com cupom não fiscal." />
        <Card>
          <CardContent className="p-10 text-center">
            <AlertCircle className="h-12 w-12 mx-auto text-amber-500 mb-3" />
            <h3 className="text-lg font-semibold">Caixa fechado</h3>
            <p className="text-sm text-muted-foreground mt-2 mb-4">Abra o caixa para iniciar vendas.</p>
            <Link to="/caixa"><Button>Ir para o caixa</Button></Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="PDV - Balcão" description="Vendas no balcão com cupom não fiscal." actions={<Button onClick={novaVenda}><Plus className="h-4 w-4 mr-2" />Nova venda</Button>} />

      <Card className="mb-3">
        <CardContent className="p-3 flex flex-wrap items-end gap-3">
          <div>
            <Label className="text-xs">De</Label>
            <Input type="date" value={dataDe} onChange={(e) => setDataDe(e.target.value)} className="h-9" />
          </div>
          <div>
            <Label className="text-xs">Até</Label>
            <Input type="date" value={dataAte} onChange={(e) => setDataAte(e.target.value)} className="h-9" />
          </div>
          {(dataDe || dataAte) && (
            <Button variant="outline" size="sm" onClick={() => { setDataDe(""); setDataAte(""); }}>Limpar</Button>
          )}
          <p className="text-xs text-muted-foreground ml-auto">
            {periodo.custom
              ? "Período personalizado"
              : `Vendas do dia da abertura do caixa (${caixa?.aberto_em ? format(new Date(caixa.aberto_em), "dd/MM/yyyy") : ""})`}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {vendas.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted-foreground">
              <ShoppingCart className="h-10 w-10 mx-auto mb-2" />
              Nenhuma venda finalizada no período selecionado.
            </div>
          ) : (
            <div className="divide-y">
              {(vendas as any[]).map((v) => (
                <button key={v.id} onClick={() => { setVendaId(v.id); setEditorOpen(true); }} className="w-full p-3 flex items-center justify-between hover:bg-accent text-left">
                  <div>
                    <p className="font-medium">#{v.numero} · {v.cliente?.nome ?? "Consumidor"}</p>
                    <p className="text-xs text-muted-foreground">{format(new Date(v.created_at), "dd/MM/yyyy HH:mm")}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={v.status === "finalizada" ? "default" : v.status === "cancelada" ? "destructive" : "secondary"} className="capitalize">{v.status}</Badge>
                    <span className="font-semibold">{fmt(Number(v.total))}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>


      <VendaEditor
        vendaId={vendaId}
        open={editorOpen}
        draft={caixa && !vendaId ? { tipo: "balcao", sessaoCaixaId: caixa.id } : undefined}
        onClose={() => { setVendaId(null); setEditorOpen(false); qc.invalidateQueries({ queryKey: ["vendas"] }); }}
        onFinalized={() => setAskNew(true)}
      />

      <AlertDialog open={askNew} onOpenChange={setAskNew}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Efetuar outra venda?</AlertDialogTitle>
            <AlertDialogDescription>
              Deseja iniciar uma nova venda agora?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setAskNew(false); navigate({ to: "/" }); }}>NÃO</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setAskNew(false); novaVenda(); }}>SIM</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
