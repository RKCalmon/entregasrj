import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, ClipboardList } from "lucide-react";

const fmt = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

interface ComandaAberta {
  id: string;
  numero: number;
  mesa_numero: number | null;
  cliente?: { nome: string | null } | null;
  itens?: Array<{ quantidade: number; preco_unitario: number }>;
  total?: number | null;
  subtotal?: number | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  comandas: ComandaAberta[];
  /** Vendas reabertas (Voltar) pendentes: também bloqueiam o fechamento do caixa. */
  reabertas?: ComandaAberta[];
  onSelect: (vendaId: string) => void;
}

export function ComandasPendentesDialog({ open, onClose, comandas, reabertas = [], onSelect }: Props) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-600">
            <AlertTriangle className="h-5 w-5" /> {comandas.length > 0 ? "Comandas pendentes" : "Vendas pendentes"}
          </DialogTitle>
          <DialogDescription>
            {comandas.length > 0
              ? "Existem comandas pendentes de fechamento. Faça o fechamento das comandas abaixo antes de fechar o caixa."
              : "Existem vendas reabertas pendentes. Finalize ou cancele (com o gerente) as vendas abaixo antes de fechar o caixa."}
          </DialogDescription>
        </DialogHeader>

        {reabertas.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-amber-600">Vendas reabertas: finalize ou cancele (com o gerente) antes de fechar o caixa.</p>
            {reabertas.map((c) => (
              <button
                key={c.id}
                onClick={() => onSelect(c.id)}
                className="w-full flex items-center justify-between gap-2 rounded-md border border-amber-500/50 p-3 text-left hover:bg-muted/50 transition"
              >
                <span className="font-medium text-sm">Venda reaberta #{c.numero}{c.mesa_numero != null ? ` — Mesa ${c.mesa_numero}` : ""}</span>
                <span className="text-sm font-semibold">{fmt(Number(c.total ?? 0))}</span>
              </button>
            ))}
          </div>
        )}

        <div className="max-h-80 overflow-auto space-y-2">
          {comandas.map((c) => {
            const subtotal = (c.itens ?? []).reduce(
              (s, i) => s + Number(i.quantidade) * Number(i.preco_unitario),
              0,
            );
            const total = Number(c.total ?? c.subtotal ?? subtotal ?? 0);
            const label = c.mesa_numero != null
              ? `Mesa ${c.mesa_numero}`
              : c.cliente?.nome ?? "Comanda";
            return (
              <button
                key={c.id}
                onClick={() => onSelect(c.id)}
                className="w-full flex items-center justify-between gap-2 rounded-md border p-3 text-left hover:bg-muted/50 transition"
              >
                <div className="flex items-center gap-3">
                  <ClipboardList className="h-4 w-4 text-muted-foreground" />
                  <div>
                    <p className="font-medium text-sm">#{c.numero} — {label}</p>
                    {c.cliente?.nome && c.mesa_numero != null && (
                      <p className="text-xs text-muted-foreground">{c.cliente.nome}</p>
                    )}
                  </div>
                </div>
                <span className="text-sm font-semibold">{fmt(total)}</span>
              </button>
            );
          })}
        </div>

        <div className="flex justify-end pt-2">
          <Button variant="outline" onClick={onClose}>Fechar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
