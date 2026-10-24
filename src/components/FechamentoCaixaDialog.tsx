import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, X } from "lucide-react";
import { buildCaixaReportLines, fetchCaixaReport, type CaixaReportData } from "@/lib/caixaReport";
import { printThermal } from "@/lib/thermalPrint";

type Props = {
  sessaoId: string | null;
  open: boolean;
  onClose: () => void;
};

export function FechamentoCaixaDialog({ sessaoId, open, onClose }: Props) {
  const [data, setData] = useState<CaixaReportData | null>(null);
  const [lines, setLines] = useState<string[]>([]);

  useEffect(() => {
    if (!open || !sessaoId) return;
    let cancel = false;
    fetchCaixaReport(sessaoId).then((d) => {
      if (cancel) return;
      setData(d);
      setLines(buildCaixaReportLines(d));
    });
    return () => { cancel = true; };
  }, [open, sessaoId]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            Fechamento de Caixa
            {data?.sessao?.numero_dia ? ` — Nº ${data.sessao.numero_dia} do dia` : ""}
          </DialogTitle>
        </DialogHeader>
        <pre className="bg-muted/40 border rounded-md p-3 text-xs font-mono whitespace-pre overflow-x-auto max-h-[60vh]">
{lines.join("\n") || "Carregando..."}
        </pre>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onClose()}>
            <X className="h-4 w-4 mr-2" /> Fechar
          </Button>
          <Button onClick={() => printThermal(lines, "Fechamento de Caixa", data?.empresa)} disabled={!lines.length}>
            <Printer className="h-4 w-4 mr-2" /> Imprimir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
