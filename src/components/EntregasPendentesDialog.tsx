import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Truck } from "lucide-react";

const fmt = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

interface EntregaPendente {
  id: string;
  venda_id: string | null;
  status: string;
  destinatario?: string | null;
  numero?: number | null;
  total?: number | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  entregas: EntregaPendente[];
  onSelect: (vendaId: string) => void;
}

const statusLabel: Record<string, string> = {
  pendente: "Pendente",
  em_rota: "Em rota",
  preparando: "Preparando",
};

export function EntregasPendentesDialog({ open, onClose, entregas, onSelect }: Props) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-600">
            <AlertTriangle className="h-5 w-5" /> Entregas pendentes
          </DialogTitle>
          <DialogDescription>
            Existem entregas pendentes de finalização. Atualize o status para "Entregue" ou "Cancelada" nas entregas abaixo antes de fechar o caixa.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-80 overflow-auto space-y-2">
          {entregas.map((e) => (
            <button
              key={e.id}
              onClick={() => e.venda_id && onSelect(e.venda_id)}
              disabled={!e.venda_id}
              className="w-full flex items-center justify-between gap-2 rounded-md border p-3 text-left hover:bg-muted/50 transition disabled:opacity-50"
            >
              <div className="flex items-center gap-3">
                <Truck className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="font-medium text-sm">
                    {e.numero != null ? `#${e.numero} — ` : ""}{e.destinatario ?? "Entrega"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Status: {statusLabel[e.status] ?? e.status}
                  </p>
                </div>
              </div>
              <span className="text-sm font-semibold">{fmt(Number(e.total ?? 0))}</span>
            </button>
          ))}
        </div>

        <div className="flex justify-end pt-2">
          <Button variant="outline" onClick={onClose}>Fechar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
