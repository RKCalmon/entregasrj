import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, X } from "lucide-react";
import { buildCaixaReportLines, fetchCaixaReport } from "@/lib/caixaReport";
import type { CaixaResumo } from "@/lib/caixa-resumo";
import type { ThermalEmpresa } from "@/lib/thermalPrint";
import { printThermal } from "@/lib/thermalPrint";

type Props = {
  sessaoId: string | null;
  open: boolean;
  onClose: () => void;
};

export function FechamentoCaixaDialog({ sessaoId, open, onClose }: Props) {
  const [data, setData] = useState<{ resumo: CaixaResumo; empresa: ThermalEmpresa | null } | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !sessaoId) return;
    let cancel = false;
    setErro(null);
    // O resumo vem do banco (caixa_resumo): fechado, o congelado no fechamento.
    fetchCaixaReport(sessaoId).then((d) => {
      if (cancel) return;
      setData({ resumo: d.resumo, empresa: d.meta.empresa });
      setLines(buildCaixaReportLines(d.resumo, d.meta));
    }, (e: unknown) => {
      if (!cancel) setErro(e instanceof Error ? e.message : "Não foi possível carregar o resumo do caixa.");
    });
    return () => { cancel = true; };
  }, [open, sessaoId]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            Fechamento de Caixa
            {data?.resumo.numero_dia ? ` — Nº ${data.resumo.numero_dia} do dia` : ""}
          </DialogTitle>
        </DialogHeader>
        <pre className="bg-muted/40 border rounded-md p-3 text-xs font-mono whitespace-pre overflow-x-auto max-h-[60vh]">
{lines.join("\n") || erro || "Carregando..."}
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
