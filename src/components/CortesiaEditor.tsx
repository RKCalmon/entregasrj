import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Plus, Trash2, Save, X, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClienteCombobox } from "@/components/ClienteCombobox";
import { salvarCortesia } from "@/lib/venda-rpc";

interface Props {
  open: boolean;
  tipo: "cortesia" | "desperdicio";
  registro?: any;
  onClose: () => void;
  onSaved?: () => void;
}

const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type ItemLocal = { produto_id: string; descricao: string; quantidade: number; preco_custo: number };

export function CortesiaEditor({ open, tipo, registro, onClose, onSaved }: Props) {
  const qc = useQueryClient();
  const [busca, setBusca] = useState("");
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [justificativa, setJustificativa] = useState("");
  const [itens, setItens] = useState<ItemLocal[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      if (registro) {
        setBusca("");
        setClienteId(registro.cliente_id ?? null);
        setJustificativa(registro.justificativa ?? "");
        setItens(
          (registro.itens ?? []).map((i: any) => ({
            produto_id: i.produto_id,
            descricao: i.produto?.descricao ?? i.descricao ?? "",
            quantidade: Number(i.quantidade),
            preco_custo: Number(i.preco_custo),
          }))
        );
      } else {
        setBusca(""); setClienteId(null); setJustificativa(""); setItens([]);
      }
    }
  }, [open, registro]);

  const { data: produtos = [] } = useQuery({
    queryKey: ["produtos_ativos_cortesia"],
    queryFn: async () => {
      const { data } = await supabase.from("produtos")
        .select("id, codigo, descricao, preco_custo, estoque_atual, unidade")
        .eq("ativo", true).order("descricao");
      return data ?? [];
    },
    staleTime: 30_000,
  });

  const { data: clientes = [] } = useQuery({
    queryKey: ["clientes_ativos"],
    queryFn: async () => {
      const { data } = await supabase.from("clientes").select("id, nome").eq("ativo", true).order("nome");
      return data ?? [];
    },
    staleTime: 30_000,
  });

  const filtrados = useMemo(() => {
    const q = busca.toLowerCase();
    const base = !q ? produtos : produtos.filter((p: any) =>
      p.descricao.toLowerCase().includes(q) || (p.codigo ?? "").includes(q));
    return base.slice(0, 30);
  }, [busca, produtos]);

  function addProduto(p: any) {
    setItens((prev) => {
      const ex = prev.find((i) => i.produto_id === p.id);
      if (ex) return prev.map((i) => i.produto_id === p.id ? { ...i, quantidade: i.quantidade + 1 } : i);
      return [...prev, { produto_id: p.id, descricao: p.descricao, quantidade: 1, preco_custo: Number(p.preco_custo) }];
    });
  }

  function updQtd(id: string, q: number) {
    if (q <= 0) setItens((prev) => prev.filter((i) => i.produto_id !== id));
    else setItens((prev) => prev.map((i) => i.produto_id === id ? { ...i, quantidade: q } : i));
  }

  const total = itens.reduce((s, i) => s + i.quantidade * i.preco_custo, 0);
  const isEdit = !!registro?.id;
  const titulo = isEdit
    ? (tipo === "cortesia" ? "Editar Cortesia" : "Editar Desperdício")
    : (tipo === "cortesia" ? "Nova Cortesia" : "Novo Desperdício");

  async function salvar() {
    if (!justificativa.trim()) return toast.error("Justificativa é obrigatória");
    if (itens.length === 0) return toast.error("Adicione ao menos um produto");
    setSaving(true);
    try {
      // Uma transação só no banco (cortesia_salvar, 0063): custo pelo cadastro, caixa aberto,
      // na edição devolve o estoque dos itens antigos e baixa os novos.
      await salvarCortesia({
        id: isEdit ? registro.id : null,
        tipo,
        clienteId: tipo === "cortesia" ? clienteId : null,
        justificativa: justificativa.trim(),
        itens: itens.map((i) => ({ produto_id: i.produto_id, quantidade: i.quantidade })),
      });
      toast.success(isEdit
        ? (tipo === "cortesia" ? "Cortesia atualizada" : "Desperdício atualizado")
        : (tipo === "cortesia" ? "Cortesia registrada" : "Desperdício registrado"));
      qc.invalidateQueries({ queryKey: ["cortesias"] });
      qc.invalidateQueries({ queryKey: ["produtos_ativos"] });
      qc.invalidateQueries({ queryKey: ["produtos_ativos_cortesia"] });
      onSaved?.();
      onClose();
    } catch (e: any) {
      toast.error(e?.message ?? "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92dvh] p-3 overflow-y-auto flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {titulo} <Badge variant="outline" className="capitalize">{tipo}</Badge>
          </DialogTitle>
          {tipo === "cortesia" && (
            <DialogDescription asChild>
              <div className="flex flex-wrap items-center gap-2 pt-0">
                <span className="text-sm">Cliente:</span>
                <ClienteCombobox
                  value={clienteId}
                  onChange={setClienteId}
                  options={clientes as any[]}
                  placeholder="Selecione o cliente"
                  triggerClassName="w-full sm:w-[260px]"
                />
              </div>
            </DialogDescription>
          )}
        </DialogHeader>

        <div className="grid md:grid-cols-2 gap-3 mt-2 shrink-0">
          <div>
            <Label>Buscar produto</Label>
            <Input placeholder="Digite código ou descrição..." value={busca} onChange={(e) => setBusca(e.target.value)} />
            <ScrollArea className="h-52 mt-1 border rounded-md">
              <div className="divide-y">
                {filtrados.map((p: any) => (
                  <button key={p.id} onClick={() => addProduto(p)}
                    className="w-full text-left p-2 hover:bg-accent flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium">{p.descricao}</p>
                      <p className="text-xs text-muted-foreground">{p.codigo} · estoque {Number(p.estoque_atual)} {p.unidade}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{fmt(Number(p.preco_custo))}</span>
                      <Plus className="h-4 w-4" />
                    </div>
                  </button>
                ))}
              </div>
            </ScrollArea>
          </div>

          <div>
            <Label>Itens</Label>
            <ScrollArea className="h-52 border rounded-md">
              <div className="divide-y">
                {itens.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nenhum item.</p>}
                {itens.map((i) => (
                  <div key={i.produto_id} className="p-2 flex flex-wrap items-center gap-2">
                    <div className="basis-full min-w-0 sm:basis-auto sm:flex-1">
                      <p className="text-sm font-medium break-words">{i.descricao}</p>
                      <p className="text-xs text-muted-foreground">{fmt(i.preco_custo)} custo</p>
                    </div>
                    <Input type="text" inputMode="decimal" className="w-20 h-10"
                      value={i.quantidade}
                      onFocus={(e) => e.target.select()}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      onChange={(e) => {
                        const v = e.target.value.replace(",", ".");
                        if (v === "" || /^\d*\.?\d*$/.test(v)) updQtd(i.produto_id, Number(v || 0));
                      }} />
                    <span className="ml-auto text-sm font-semibold whitespace-nowrap text-right sm:ml-0 sm:w-20">{fmt(i.quantidade * i.preco_custo)}</span>
                    <Button size="icon" variant="ghost" className="h-11 w-11 shrink-0" aria-label="Remover item" onClick={() => updQtd(i.produto_id, 0)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
        </div>

        <Separator className="my-2" />

        <div>
          <Label>Justificativa <span className="text-destructive">*</span></Label>
          <Textarea rows={2} value={justificativa} onChange={(e) => setJustificativa(e.target.value)}
            placeholder="Descreva o motivo (obrigatório)" />
        </div>

        <div className="flex items-center justify-between mt-2">
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Total (custo)</p>
            <p className="text-2xl font-bold">{fmt(total)}</p>
          </div>
        </div>

        <div className="flex gap-2 mt-2 shrink-0">
          <Button variant="outline" onClick={onClose} className="flex-1"><X className="h-4 w-4 mr-2" />Fechar</Button>
          <Button onClick={salvar} disabled={saving} className="flex-1"><Save className="h-4 w-4 mr-2" />Salvar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
