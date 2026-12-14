import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, ShieldCheck, Truck } from "lucide-react";
import type { EntregaNaRua } from "@/lib/caixa-resumo";

const fmt = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

interface Props {
  open: boolean;
  onClose: () => void;
  /** Entregas com dinheiro ainda na rua (na_rua.entregas do resumo do banco). */
  entregas: EntregaNaRua[];
  total: number;
  onSelect: (vendaId: string) => void;
  /** Emergência: segue o fechamento pedindo o código do gerente. */
  onFecharComAutorizacao: () => void;
}

const statusLabel: Record<string, string> = {
  pendente: "Pendente",
  em_rota: "Em rota",
  preparando: "Preparando",
};

/**
 * O caixa só fecha quando o entregador volta com o dinheiro. Em emergência, o gerente autoriza:
 * o valor fica como "na rua com o entregador" e não entra no esperado na gaveta.
 */
export function EntregasPendentesDialog({ open, onClose, entregas, total, onSelect, onFecharComAutorizacao }: Props) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-600">
            <AlertTriangle className="h-5 w-5" /> Dinheiro de entrega na rua
          </DialogTitle>
          <DialogDescription>
            Estas entregas foram pagas em dinheiro e o entregador ainda não voltou. Espere ele voltar e marque a entrega
            como "Entregue" antes de fechar o caixa. Numa emergência, o gerente pode autorizar o fechamento: o valor fica
            na rua com o entregador e não entra no esperado na gaveta.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-80 overflow-auto space-y-2">
          {entregas.map((e) => (
            <button
              key={e.venda_id}
              onClick={() => onSelect(e.venda_id)}
              className="w-full flex items-center justify-between gap-2 rounded-md border p-3 text-left hover:bg-muted/50 transition"
            >
              <div className="flex items-center gap-3">
                <Truck className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="font-medium text-sm">#{e.numero} — {e.entregador ?? "Sem entregador"}</p>
                  <p className="text-xs text-muted-foreground">Status: {statusLabel[e.status] ?? e.status}</p>
                </div>
              </div>
              <span className="text-sm font-semibold">{fmt(e.valor)}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between text-sm border-t pt-2">
          <span className="text-muted-foreground">na rua com o entregador</span>
          <strong>{fmt(total)}</strong>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Voltar</Button>
          <Button variant="destructive" onClick={onFecharComAutorizacao}>
            <ShieldCheck className="h-4 w-4 mr-2" /> Fechar com autorização do gerente
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
