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
import { format } from "date-fns";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/cortesias")({
  head: () => ({ meta: [{ title: "Cortesia / Desperdício — Gestão Total" }] }),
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
              <div key={r.id} className="p-3 flex items-start gap-3">
                <Badge variant={r.tipo === "cortesia" ? "default" : "secondary"} className="capitalize shrink-0">
                  {r.tipo}
                </Badge>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap gap-2 items-center">
                    <span className="text-sm font-medium">
                      {r.cliente?.nome ?? (r.tipo === "cortesia" ? "Sem cliente" : "—")}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {format(new Date(r.created_at), "dd/MM/yyyy HH:mm")}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {(r.itens ?? []).map((i: any) => `${i.produto?.descricao ?? ""} x${Number(i.quantidade)}`).join(", ")}
                  </p>
                  <p className="text-xs mt-1"><span className="font-medium">Justificativa:</span> {r.justificativa}</p>
                </div>
                <div className="text-right shrink-0 flex flex-col items-end gap-1">
                  <p className="text-sm font-bold">{fmt(Number(r.total_custo))}</p>
                  <div className="flex items-center gap-1">
                    <Button size="icon" variant="ghost" onClick={() => setEditando(r)}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={async () => {
                      if (!confirm("Deseja excluir este registro?")) return;
                      const { error } = await supabase.from("cortesias").delete().eq("id", r.id);
                      if (error) return toast.error(error.message);
                      toast.success("Registro excluído");
                      qc.invalidateQueries({ queryKey: ["cortesias"] });
                      qc.invalidateQueries({ queryKey: ["produtos_ativos"] });
                    }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                  </div>
                </div>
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
