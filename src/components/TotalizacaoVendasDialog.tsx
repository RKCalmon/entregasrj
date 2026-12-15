import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ROTULO_FORMA, totaisPorForma, type CaixaResumo } from "@/lib/caixa-resumo";

const fmt = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const COR: Record<string, string> = {
  dinheiro: "text-emerald-600", pix: "text-cyan-600", credito: "text-blue-600", debito: "text-indigo-600", fiado: "text-amber-600",
};

interface Props {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  /** O resumo do caixa calculado no banco (caixa_resumo). */
  resumo: CaixaResumo | null | undefined;
}

/**
 * Totalização antes de fechar: as vendas da sessão por forma, pelas partes do pagamento (a venda
 * dividida entra em cada forma que usou), já sem as estornadas. O total é a soma das formas.
 */
export function TotalizacaoVendasDialog({ open, onClose, onConfirm, resumo }: Props) {
  const totais = resumo ? totaisPorForma(resumo) : null;
  const cards = [
    ...(totais?.formas ?? []).map((f) => ({ label: ROTULO_FORMA[f.forma], value: f.valor, accent: COR[f.forma] })),
    { label: "Serviço (10%, incluso)", value: resumo?.taxa_servico ?? 0, accent: "text-purple-600" },
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Totalização das vendas</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {cards.map((c) => (
            <Card key={c.label}>
              <CardContent className="p-3 text-center sm:p-4">
                <p className="text-xs text-muted-foreground mb-1">{c.label}</p>
                <p className={`text-base font-semibold whitespace-nowrap sm:text-lg ${c.accent}`}>{fmt(c.value)}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="border-t pt-4 mt-2 flex items-center justify-between">
          <span className="text-sm font-medium">TOTAL DE VENDAS</span>
          <span className="text-xl font-bold text-foreground">
            {fmt(totais?.total ?? 0)}
          </span>
        </div>

        <div className="flex justify-end pt-2">
          <Button onClick={() => { onConfirm(); onClose(); }} disabled={!resumo} className="w-full md:w-auto">
            Ok
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
