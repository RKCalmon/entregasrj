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
import { useCaixaAberto } from "@/hooks/useCaixaAberto";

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
  const { data: caixa } = useCaixaAberto();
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
      const { data: u } = await supabase.auth.getUser();
      if (isEdit && registro?.id) {
        // 1. Buscar itens antigos para reverter estoque
        const { data: oldItems } = await supabase.from("cortesia_itens").select("produto_id, quantidade").eq("cortesia_id", registro.id);
        // 2. Reverter estoque
        for (const oi of (oldItems ?? [])) {
          const { data: pOld } = await supabase.from("produtos").select("estoque_atual").eq("id", oi.produto_id).single();
          const rev = Number(pOld?.estoque_atual ?? 0) + Number(oi.quantidade);
          await supabase.from("produtos").update({ estoque_atual: rev }).eq("id", oi.produto_id);
        }
        // 3. Deletar itens antigos
        await supabase.from("cortesia_itens").delete().eq("cortesia_id", registro.id);
        // 4. Update cortesia
        const { error } = await supabase.from("cortesias").update({
          cliente_id: tipo === "cortesia" ? clienteId : null,
          justificativa: justificativa.trim(),
          total_custo: Number(total.toFixed(2)),
        } as any).eq("id", registro.id);
        if (error) throw error;
        // 5. Inserir novos itens
        const rows = itens.map((i) => ({
          cortesia_id: registro.id,
          produto_id: i.produto_id,
          quantidade: i.quantidade,
          preco_custo: i.preco_custo,
        }));
        const { error: e2 } = await supabase.from("cortesia_itens").insert(rows as any);
        if (e2) throw e2;
        // 6. Baixar estoque
        for (const i of itens) {
          const { data: pNew } = await supabase.from("produtos").select("estoque_atual").eq("id", i.produto_id).single();
          const novo = Number(pNew?.estoque_atual ?? 0) - i.quantidade;
          await supabase.from("produtos").update({ estoque_atual: novo }).eq("id", i.produto_id);
          await supabase.from("estoque_movimentos").insert({
            produto_id: i.produto_id, tipo: "saida", quantidade: i.quantidade,
            descricao: tipo === "cortesia" ? "Cortesia" : "Desperdício",
            created_by: u.user?.id,
          } as any);
        }
        toast.success(tipo === "cortesia" ? "Cortesia atualizada" : "Desperdício atualizado");
      } else {
        const { data: cort, error } = await supabase.from("cortesias").insert({
          tipo,
          cliente_id: tipo === "cortesia" ? clienteId : null,
          justificativa: justificativa.trim(),
          total_custo: Number(total.toFixed(2)),
          sessao_caixa_id: caixa?.id ?? null,
          created_by: u.user?.id,
        } as any).select("id").single();
        if (error || !cort) throw error;
        const rows = itens.map((i) => ({
          cortesia_id: cort.id,
          produto_id: i.produto_id,
          quantidade: i.quantidade,
          preco_custo: i.preco_custo,
        }));
        const { error: e2 } = await supabase.from("cortesia_itens").insert(rows as any);
        if (e2) throw e2;
        for (const i of itens) {
          const p: any = produtos.find((x: any) => x.id === i.produto_id);
          const novo = Number(p?.estoque_atual ?? 0) - i.quantidade;
          await supabase.from("produtos").update({ estoque_atual: novo }).eq("id", i.produto_id);
          await supabase.from("estoque_movimentos").insert({
            produto_id: i.produto_id, tipo: "saida", quantidade: i.quantidade,
            descricao: tipo === "cortesia" ? "Cortesia" : "Desperdício",
            created_by: u.user?.id,
          } as any);
        }
        toast.success(tipo === "cortesia" ? "Cortesia registrada" : "Desperdício registrado");
      }
      qc.invalidateQueries({ queryKey: ["cortesias"] });
      qc.invalidateQueries({ queryKey: ["produtos_ativos"] });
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
      <DialogContent className="max-w-4xl max-h-[92vh] p-3 overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {titulo} <Badge variant="outline" className="capitalize">{tipo}</Badge>
          </DialogTitle>
          {tipo === "cortesia" && (
            <DialogDescription asChild>
              <div className="flex items-center gap-2 pt-0">
                <span className="text-sm">Cliente:</span>
                <ClienteCombobox
                  value={clienteId}
                  onChange={setClienteId}
                  options={clientes as any[]}
                  placeholder="Selecione o cliente"
                  triggerClassName="w-[260px]"
                />
              </div>
            </DialogDescription>
          )}
        </DialogHeader>

        <div className="grid md:grid-cols-2 gap-3 mt-2 flex-1 min-h-0">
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
                  <div key={i.produto_id} className="p-2 flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{i.descricao}</p>
                      <p className="text-xs text-muted-foreground">{fmt(i.preco_custo)} custo</p>
                    </div>
                    <Input type="text" inputMode="decimal" className="w-20 h-8"
                      value={i.quantidade}
                      onFocus={(e) => e.target.select()}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      onChange={(e) => {
                        const v = e.target.value.replace(",", ".");
                        if (v === "" || /^\d*\.?\d*$/.test(v)) updQtd(i.produto_id, Number(v || 0));
                      }} />
                    <span className="text-sm font-semibold w-20 text-right">{fmt(i.quantidade * i.preco_custo)}</span>
                    <Button size="icon" variant="ghost" onClick={() => updQtd(i.produto_id, 0)}>
                      <Trash2 className="h-3 w-3" />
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
