import { thermalHeaderHtml, thermalFooterHtml, type ThermalEmpresa } from "@/lib/thermalPrint";

export function ThermalHeader({ empresa }: { empresa?: ThermalEmpresa | null }) {
  return <div dangerouslySetInnerHTML={{ __html: thermalHeaderHtml(empresa) }} />;
}

export function ThermalFooter() {
  return <div dangerouslySetInnerHTML={{ __html: thermalFooterHtml() }} />;
}