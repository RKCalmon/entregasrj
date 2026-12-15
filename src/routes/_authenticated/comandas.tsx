import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import { useCaixaAberto } from "@/hooks/useCaixaAberto";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ClipboardList, AlertCircle, User, History } from "lucide-react";
import { VendaEditor } from "@/components/VendaEditor";
import { ReciboDialog } from "@/components/ReciboDialog";
import { toast } from "sonner";
import { COMANDA_NOME_MAX, chaveDaComanda, tituloDaComanda } from "@/lib/comanda-titulo";

export const Route = createFileRoute("/_authenticated/comandas")({
  head: () => ({ meta: [{ title: "Comandas — Entregas.net.br" }] }),
  component: ComandasPage,
});

const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function ComandasPage() {
  const qc = useQueryClient();
  const { data: caixa } = useCaixaAberto();
  const [vendaId, setVendaId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [pendingMesa, setPendingMesa] = useState<number | null>(null);
  const [pendingCliente, setPendingCliente] = useState<string | null>(null);
  const [pendingTexto, setPendingTexto] = useState<string | null>(null);
  const [openNew, setOpenNew] = useState(false);
  const [openFechadas, setOpenFechadas] = useState(false);
  const [reciboId, setReciboId] = useState<string | null>(null);
  const [mesa, setMesa] = useState("");
  const [aba, setAba] = useState<"mesa" | "cliente" | "texto">("mesa");
  const [texto, setTexto] = useState("");
  const [buscaCliente, setBuscaCliente] = useState("");

  const { data: abertas = [] } = useQuery({
    queryKey: ["comandas_abertas"],
    queryFn: async () => {
      const { data } = await supabase
        .from("vendas")
        .select("id, numero, mesa_numero, comanda_nome, cliente_id, total, subtotal, created_at, cliente:clientes(nome), itens:venda_itens(quantidade, preco_unitario)")
        .eq("tipo", "mesa")
        .eq("status", "aberta")
        .order("mesa_numero", { ascending: true });
      return (data ?? []).filter((v: any) => {
        const subtotal = (v.itens ?? []).reduce((s: number, i: any) => s + Number(i.quantidade) * Number(i.preco_unitario), 0);
        return subtotal > 0 || Number(v.total ?? 0) > 0;
      });
    },
  });

  const { data: clientes = [] } = useQuery({
    queryKey: ["clientes_comanda"],
    queryFn: async () => {
      const { data } = await supabase
        .from("clientes")
        .select("id, nome")
        .eq("ativo", true)
        .order("nome");
      return data ?? [];
    },
    enabled: openNew && aba === "cliente",
  });

  const { data: fechadas = [] } = useQuery({
    queryKey: ["comandas_fechadas_caixa", caixa?.id],
    enabled: !!caixa?.id && openFechadas,
    queryFn: async () => {
      const { data } = await supabase
        .from("vendas")
        .select("id, numero, mesa_numero, comanda_nome, total, taxa_servico, finalizada_em, forma_pagamento, cliente:clientes(nome)")
        .eq("tipo", "mesa")
        .eq("status", "finalizada")
        .eq("sessao_caixa_id", caixa!.id)
        .order("finalizada_em", { ascending: false });
      return data ?? [];
    },
  });

  const clientesFiltrados = useMemo(() => {
    const q = buscaCliente.trim().toLowerCase();
    if (!q) return clientes as any[];
    return (clientes as any[]).filter((c) => c.nome.toLowerCase().includes(q));
  }, [clientes, buscaCliente]);

  function resetDialog() {
    setOpenNew(false);
    setMesa("");
    setBuscaCliente("");
    setTexto("");
    setAba("mesa");
  }

  async function abrirPorMesa() {
    if (!caixa) return toast.error("Abra o caixa primeiro");
    if (!mesa) return;
    const mesaNum = Number(mesa);
    const existente = (abertas as any[]).find((v) => v.mesa_numero === mesaNum);
    if (existente) {
      setVendaId(existente.id);
      setPendingMesa(null);
      setPendingCliente(null);
      setEditorOpen(true);
      resetDialog();
      return;
    }
    setVendaId(null);
    setPendingMesa(mesaNum);
    setPendingCliente(null);
    setPendingTexto(null);
    setEditorOpen(true);
    resetDialog();
  }

  async function abrirPorCliente(clienteId: string) {
    if (!caixa) return toast.error("Abra o caixa primeiro");
    const existente = (abertas as any[]).find((v) => !v.mesa_numero && !v.comanda_nome && v.cliente_id === clienteId);
    if (existente) {
      setVendaId(existente.id);
      setPendingMesa(null);
      setPendingCliente(null);
      setEditorOpen(true);
      resetDialog();
      return;
    }
    setVendaId(null);
    setPendingMesa(null);
    setPendingCliente(clienteId);
    setPendingTexto(null);
    setEditorOpen(true);
    resetDialog();
  }

  // Texto livre: o mesmo texto de uma comanda aberta (sem diferença de maiúsculas) abre a existente.
  function abrirPorTexto() {
    if (!caixa) return toast.error("Abra o caixa primeiro");
    const nome = texto.trim().replace(/\s+/g, " ");
    if (!nome) return toast.error("Digite a identificação da comanda.");
    const existente = (abertas as any[]).find((v) => !v.mesa_numero && chaveDaComanda(v.comanda_nome) === chaveDaComanda(nome));
    setPendingMesa(null);
    setPendingCliente(null);
    if (existente) {
      setVendaId(existente.id);
      setPendingTexto(null);
    } else {
      setVendaId(null);
      setPendingTexto(nome);
    }
    setEditorOpen(true);
    resetDialog();
  }

  return (
    <div>
      <PageHeader title="Comandas (Mesas)" description="Comandas abertas por mesa ou por cliente." actions={
        <div className="flex flex-wrap gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
          <Button variant="outline" onClick={() => setOpenFechadas(true)} disabled={!caixa}>
            <History className="h-4 w-4 mr-2" /><span className="sm:hidden">Comandas fechadas</span><span className="hidden sm:inline">Visualizar Comandas Fechadas</span>
          </Button>
          <Button onClick={() => setOpenNew(true)}><Plus className="h-4 w-4 mr-2" />Abrir comanda</Button>
        </div>
      } />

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
            const titulo = tituloDaComanda(v);
            return (
              <button key={v.id} onClick={() => { setVendaId(v.id); setPendingMesa(null); setPendingCliente(null); setEditorOpen(true); }} className="rounded-lg border bg-card hover:bg-accent text-left p-3 transition">
                <div className="flex flex-wrap items-start justify-between mb-1 gap-1">
                  <span className="text-base font-bold min-w-0 break-words line-clamp-2 flex items-center gap-1">
                    {!v.mesa_numero && !v.comanda_nome && <User className="h-4 w-4 shrink-0" />}
                    {titulo}
                  </span>
                  <Badge variant="secondary">#{v.numero}</Badge>
                </div>
                {(v.mesa_numero || v.comanda_nome) && <p className="text-xs text-muted-foreground break-words line-clamp-2">{v.cliente?.nome ?? "Sem cliente"}</p>}
                <p className="text-base font-semibold mt-2">{fmt(subtotal)}</p>
                <p className="text-xs text-muted-foreground">{(v.itens ?? []).length} itens</p>
              </button>
            );
          })}
        </div>
      )}

      <Dialog open={openNew} onOpenChange={(o) => (o ? setOpenNew(true) : resetDialog())}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Abrir comanda</DialogTitle></DialogHeader>
          <Tabs value={aba} onValueChange={(v) => setAba(v as any)}>
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="mesa">Por mesa</TabsTrigger>
              <TabsTrigger value="cliente">Por cliente</TabsTrigger>
              <TabsTrigger value="texto">Texto livre</TabsTrigger>
            </TabsList>

            <TabsContent value="mesa" className="space-y-3 mt-3">
              <div>
                <Label>Número da mesa</Label>
                <Input type="number" min="1" value={mesa} onChange={(e) => setMesa(e.target.value)} autoFocus />
              </div>
              <Button onClick={abrirPorMesa} className="w-full">Abrir</Button>
            </TabsContent>

            <TabsContent value="texto" className="space-y-3 mt-3">
              <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); abrirPorTexto(); }}>
                <div>
                  <Label htmlFor="comanda-texto">Identificação da comanda</Label>
                  <Input id="comanda-texto" value={texto} maxLength={COMANDA_NOME_MAX} onChange={(e) => setTexto(e.target.value)}
                         placeholder="Ex.: Balcão 2, João camisa azul" autoFocus />
                  <p className="mt-1 text-right text-xs text-muted-foreground">{texto.length}/{COMANDA_NOME_MAX}</p>
                </div>
                <Button type="submit" className="w-full" disabled={!texto.trim()}>Abrir</Button>
              </form>
            </TabsContent>

            <TabsContent value="cliente" className="space-y-3 mt-3">
              <div>
                <Label>Buscar cliente</Label>
                <Input
                  placeholder="Digite o nome..."
                  value={buscaCliente}
                  onChange={(e) => setBuscaCliente(e.target.value)}
                  autoFocus
                />
              </div>
              <ScrollArea className="h-64 border rounded-md">
                <div className="p-1">
                  {clientesFiltrados.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-6">Nenhum cliente encontrado.</p>
                  ) : (
                    clientesFiltrados.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => abrirPorCliente(c.id)}
                        className="w-full text-left px-3 py-2 rounded hover:bg-accent text-sm"
                      >
                        {c.nome}
                      </button>
                    ))
                  )}
                </div>
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      <VendaEditor
        vendaId={vendaId}
        open={editorOpen}
        draft={caixa && !vendaId && (pendingMesa || pendingCliente || pendingTexto)
          ? { tipo: "mesa", sessaoCaixaId: caixa.id, mesaNumero: pendingMesa, clienteId: pendingCliente, comandaNome: pendingTexto }
          : undefined}
        onClose={() => { setVendaId(null); setPendingMesa(null); setPendingCliente(null); setPendingTexto(null); setEditorOpen(false); qc.invalidateQueries({ queryKey: ["comandas_abertas"] }); }}
      />

      <Dialog open={openFechadas} onOpenChange={setOpenFechadas}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Comandas fechadas no caixa atual</DialogTitle></DialogHeader>
          <ScrollArea className="max-h-[60vh]">
            {(fechadas as any[]).length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">Nenhuma comanda fechada neste caixa.</p>
            ) : (
              <div className="space-y-1 p-1">
                {(fechadas as any[]).map((c) => {
                  const titulo = tituloDaComanda(c);
                  return (
                    <button
                      key={c.id}
                      onClick={() => { setReciboId(c.id); setOpenFechadas(false); }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded border hover:bg-accent text-left"
                    >
                      <div>
                        <div className="font-medium text-sm">#{c.numero} · {titulo}</div>
                        <div className="text-xs text-muted-foreground">
                          {c.finalizada_em ? new Date(c.finalizada_em).toLocaleString("pt-BR") : "-"} · {String(c.forma_pagamento ?? "").toUpperCase()}
                        </div>
                      </div>
                      <span className="font-semibold">{fmt(Number(c.total ?? 0))}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>

      <ReciboDialog vendaId={reciboId} onClose={() => setReciboId(null)} />
    </div>
  );
}
