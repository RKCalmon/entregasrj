import { Button } from "@/components/ui/button";
import { Printer, FileSpreadsheet, FileText } from "lucide-react";
import { useEmpresa } from "@/hooks/useEmpresa";
import { exportReportExcel, exportReportPdf, printReportThermal, type ReportSpec } from "@/lib/reportExport";

interface Props<T> {
  buildSpec: () => Omit<ReportSpec<T>, "empresa">;
}

export function ReportActions<T>({ buildSpec }: Props<T>) {
  const { data: empresa } = useEmpresa();
  const withEmpresa = () => ({ ...buildSpec(), empresa });
  return (
    <div className="flex gap-2 flex-wrap">
      <Button size="sm" variant="outline" onClick={() => printReportThermal(withEmpresa())}>
        <Printer className="h-4 w-4 mr-1" /> Imprimir
      </Button>
      <Button size="sm" variant="outline" onClick={() => exportReportExcel(withEmpresa())}>
        <FileSpreadsheet className="h-4 w-4 mr-1" /> Excel
      </Button>
      <Button size="sm" variant="outline" onClick={() => exportReportPdf(withEmpresa())}>
        <FileText className="h-4 w-4 mr-1" /> PDF
      </Button>
    </div>
  );
}
