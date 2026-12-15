import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Gift, PackageX, Plus, Pencil, Trash2 } from "lucide-react";
import { CortesiaEditor } from "@/components/CortesiaEditor";
import { excluirCortesia } from "@/lib/venda-rpc";
import { format } from "date-fns";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/cortesias")({
  head: () => ({ meta: [{ title: "Cortesia / Desperdício — Entregas.net.br" }] }),
  component: CortesiasPage,
});

const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function CortesiasPage() {
  const qc = useQueryClient();
  const hoje = format(new Date(), "yyyy-MM-dd");
  const [de, setDe] = useState(hoje);
  const [ate, setAte] = useState(hoje);
  const [editor, setEditor] = useState<null | "cortesia" | "desperdicio">(null);
  const [editando, setEditando] = useState<any>(null);

  const { data: registros = [] } = useQuery({
    queryKey: ["cortesias", de, ate],
    queryFn: async () => {
      const inicio = `${de}T00:00:00`;
      const fim = `${ate}T23:59:59`;
      const { data } = await supabase
        .from("cortesias")
        .select("*, cliente:clientes(nome), itens:cortesia_itens(*, produto:produtos(descricao))")
        .gte("created_at", inicio)
        .lte("created_at", fim)
        .order("created_at", { ascending: false });
      return data ?? [];
    },
  });

  const totais = useMemo(() => {
    let cort = 0, desp = 0;
    for (const r of registros as any[]) {
      const v = Number(r.total_custo ?? 0);
      if (r.tipo === "cortesia") cort += v; else desp += v;
    }
    return { cort, desp, total: cort + desp };
  }, [registros]);

  return (
    <div className="p-4 md:p-6 space-y-4">
      <PageHeader title="Cortesia / Desperdício" description="Registros que não impactam o faturamento" />

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setEditor("cortesia")}>
          <Plus className="h-4 w-4 mr-2" />Nova Cortesia
        </Button>
        <Button variant="secondary" onClick={() => setEditor("desperdicio")}>
          <Plus className="h-4 w-4 mr-2" />Novo Desperdício
        </Button>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Gift className="h-4 w-4" />Cortesias</CardTitle></CardHeader>
          <CardContent><p className="text-2xl font-bold">{fmt(totais.cort)}</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><PackageX className="h-4 w-4" />Desperdícios</CardTitle></CardHeader>
          <CardContent><p className="text-2xl font-bold">{fmt(totais.desp)}</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Total (não contabiliza em vendas)</CardTitle></CardHeader>
          <CardContent><p className="text-2xl font-bold">{fmt(totais.total)}</p></CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <Label>De</Label>
              <Input type="date" value={de} onChange={(e) => setDe(e.target.value)} />
            </div>
            <div>
              <Label>Até</Label>
              <Input type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="divide-y">
            {registros.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground text-center">Nenhum registro no período.</p>
            )}
            {(registros as any[]).map((r) => (
              <div key={r.id} className="p-3 flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Badge variant={r.tipo === "cortesia" ? "default" : "secondary"} className="capitalize shrink-0">
                    {r.tipo}
                  </Badge>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {format(new Date(r.created_at), "dd/MM/yyyy HH:mm")}
                  </span>
                  <p className="order-last basis-full text-xs text-muted-foreground min-w-0 break-words sm:order-none sm:basis-auto sm:flex-1 sm:truncate">
                    {(r.itens ?? []).map((i: any) => `${i.produto?.descricao ?? ""} x${Number(i.quantidade)}`).join(", ")}
                  </p>
                  <span className="ml-auto text-sm font-bold shrink-0 sm:ml-0">{fmt(Number(r.total_custo))}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button size="icon" variant="ghost" onClick={() => setEditando(r)}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={async () => {
                      if (!confirm("Deseja excluir este registro?")) return;
                      try { await excluirCortesia(r.id); }
                      catch (e) { return toast.error((e as Error).message); }
                      toast.success("Registro excluído");
                      qc.invalidateQueries({ queryKey: ["cortesias"] });
                      qc.invalidateQueries({ queryKey: ["produtos_ativos"] });
                    }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                  </div>
                </div>
                <p className="text-xs"><span className="font-medium">Justificativa:</span> {r.justificativa}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {(editor || editando) && (
        <CortesiaEditor
          open={!!(editor || editando)}
          tipo={editor ?? editando?.tipo}
          registro={editando}
          onClose={() => { setEditor(null); setEditando(null); }}
          onSaved={() => qc.invalidateQueries({ queryKey: ["cortesias"] })}
        />
      )}
    </div>
  );
}
