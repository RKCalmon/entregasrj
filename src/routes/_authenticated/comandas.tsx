import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useCaixaAberto } from "@/hooks/useCaixaAberto";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ClipboardList, AlertCircle } from "lucide-react";
import { VendaEditor } from "@/components/VendaEditor";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/comandas")({
  head: () => ({ meta: [{ title: "Comandas — Gestão Total" }] }),
  component: ComandasPage,
});

const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function ComandasPage() {
  const qc = useQueryClient();
  const { data: caixa } = useCaixaAberto();
  const [vendaId, setVendaId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [pendingMesa, setPendingMesa] = useState<number | null>(null);
  const [openNew, setOpenNew] = useState(false);
  const [mesa, setMesa] = useState("");

  const { data: abertas = [] } = useQuery({
    queryKey: ["comandas_abertas"],
    queryFn: async () => {
      const { data } = await supabase
        .from("vendas")
        .select("id, numero, mesa_numero, total, subtotal, created_at, cliente:clientes(nome), itens:venda_itens(quantidade, preco_unitario)")
        .eq("tipo", "mesa")
        .eq("status", "aberta")
        .order("mesa_numero", { ascending: true });
      return (data ?? []).filter((v: any) => {
        const subtotal = (v.itens ?? []).reduce((s: number, i: any) => s + Number(i.quantidade) * Number(i.preco_unitario), 0);
        return subtotal > 0 || Number(v.total ?? 0) > 0;
      });
    },
  });

  async function abrirComanda() {
    if (!caixa) return toast.error("Abra o caixa primeiro");
    if (!mesa) return;
    const mesaNum = Number(mesa);
    const existente = (abertas as any[]).find((v) => v.mesa_numero === mesaNum);
    if (existente) {
      setVendaId(existente.id);
      setPendingMesa(null);
      setEditorOpen(true);
      setOpenNew(false);
      setMesa("");
      return;
    }
    setVendaId(null);
    setPendingMesa(mesaNum);
    setEditorOpen(true);
    setOpenNew(false);
    setMesa("");
  }

  return (
    <div>
      <PageHeader title="Comandas (Mesas)" description="Comandas abertas por mesa." actions={<Button onClick={() => setOpenNew(true)}><Plus className="h-4 w-4 mr-2" />Abrir comanda</Button>} />

      {!caixa && (
        <Card className="mb-4 border-amber-500/40 bg-amber-50/40">
          <CardContent className="p-4 flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-amber-600" />
            <p className="text-sm">Caixa fechado. <Link to="/caixa" className="underline">Abrir caixa</Link> para registrar vendas.</p>
          </CardContent>
        </Card>
      )}

      {abertas.length === 0 ? (
        <Card><CardContent className="p-10 text-center text-sm text-muted-foreground">
          <ClipboardList className="h-10 w-10 mx-auto mb-2" />Nenhuma comanda aberta.
        </CardContent></Card>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {(abertas as any[]).map((v) => {
            const subtotal = (v.itens ?? []).reduce((s: number, i: any) => s + Number(i.quantidade) * Number(i.preco_unitario), 0);
            return (
              <button key={v.id} onClick={() => { setVendaId(v.id); setPendingMesa(null); setEditorOpen(true); }} className="rounded-lg border bg-card hover:bg-accent text-left p-3 transition">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-lg font-bold">Mesa {v.mesa_numero}</span>
                  <Badge variant="secondary">#{v.numero}</Badge>
                </div>
                <p className="text-xs text-muted-foreground truncate">{v.cliente?.nome ?? "Sem cliente"}</p>
                <p className="text-base font-semibold mt-2">{fmt(subtotal)}</p>
                <p className="text-xs text-muted-foreground">{(v.itens ?? []).length} itens</p>
              </button>
            );
          })}
        </div>
      )}

      <Dialog open={openNew} onOpenChange={setOpenNew}>
        <DialogContent className="max-w-xs">
          <DialogHeader><DialogTitle>Abrir comanda</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Número da mesa</Label>
              <Input type="number" min="1" value={mesa} onChange={(e) => setMesa(e.target.value)} autoFocus />
            </div>
            <Button onClick={abrirComanda} className="w-full">Abrir</Button>
          </div>
        </DialogContent>
      </Dialog>

      <VendaEditor
        vendaId={vendaId}
        open={editorOpen}
        draft={caixa && pendingMesa && !vendaId ? { tipo: "mesa", sessaoCaixaId: caixa.id, mesaNumero: pendingMesa } : undefined}
        onClose={() => { setVendaId(null); setPendingMesa(null); setEditorOpen(false); qc.invalidateQueries({ queryKey: ["comandas_abertas"] }); }}
      />
    </div>
  );
}
