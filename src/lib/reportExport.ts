import logoSistema from "@/assets/logo-entregas-preta-fundo-transparente.png.asset.json";
// Utilitário genérico para exportar relatórios: térmico (80 col), Excel e PDF.
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { printThermalHtml, escapeHtml, thermalDocumentHtml } from "./thermalPrint";
import type { EmpresaConfig } from "@/hooks/useEmpresa";
import { enderecoLinha } from "@/hooks/useEmpresa";

export interface ReportColumn<T = any> {
  header: string;
  accessor: (r: T) => string | number;
  align?: "left" | "right";
  width?: number; // caracteres — usado na impressão térmica
}

export interface ReportSpec<T = any> {
  title: string;
  subtitle?: string;
  columns: ReportColumn<T>[];
  rows: T[];
  footer?: { label: string; value: string }[]; // totalizadores
  empresa?: EmpresaConfig | null;
}

const brl = (n: number) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Relatórios usam as mesmas dimensões e identidade do cupom, sem cortar dados.
export function buildReportThermalHtml<T>(spec: ReportSpec<T>) {
  const text = (value: unknown) => escapeHtml(String(value ?? ""));
  const cols = spec.columns;
  let body = `<div class="receipt-center">${spec.subtitle ? `<p>${text(spec.subtitle)}</p>` : ""}<p>${text(new Date().toLocaleString("pt-BR"))}</p></div><div class="receipt-section">`;
  // Até três colunas cabem sem reduzir a fonte; relatórios densos usam registros
  // com rótulos para manter todos os campos legíveis dentro dos 74 mm.
  if (cols.length <= 3) {
    const cell = (tag: string, value: unknown, align?: string) => `<${tag}${align === "right" ? ' class="receipt-number"' : ""}>${text(value)}</${tag}>`;
    body += `<table class="receipt-report-table"><thead><tr>${cols.map((c) => cell("th", c.header, c.align)).join("")}</tr></thead><tbody>${spec.rows.map((r) => `<tr>${cols.map((c) => cell("td", c.accessor(r), c.align)).join("")}</tr>`).join("")}</tbody></table>`;
  } else {
    body += spec.rows.map((r) => `<div class="receipt-report-item">${cols.map((c) => `<div class="receipt-row"><span>${text(c.header)}</span><span>${text(c.accessor(r))}</span></div>`).join("")}</div>`).join("");
  }
  if (!spec.rows.length) body += "<p>Nenhum registro encontrado.</p>";
  body += `</div><div class="receipt-section">${(spec.footer ?? []).map((f) => `<div class="receipt-row"><span>${text(f.label)}</span><span>${text(f.value)}</span></div>`).join("")}<p class="receipt-center">Total de registros: ${spec.rows.length}</p></div>`;
  return thermalDocumentHtml(body, spec.title, spec.empresa);
}

export function printReportThermal<T>(spec: ReportSpec<T>) {
  printThermalHtml(buildReportThermalHtml(spec), spec.title);
}

// ---------- EXCEL ----------
export function exportReportExcel<T>(spec: ReportSpec<T>) {
  const header = spec.columns.map((c) => c.header);
  const body = spec.rows.map((r) => spec.columns.map((c) => c.accessor(r)));
  const emp = spec.empresa;
  const metaRows: any[][] = [];
  if (emp?.nome_fantasia || emp?.razao_social) metaRows.push([String(emp.nome_fantasia ?? emp.razao_social)]);
  if (emp?.cnpj) metaRows.push([`CNPJ: ${emp.cnpj}`]);
  metaRows.push([spec.title]);
  if (spec.subtitle) metaRows.push([spec.subtitle]);
  metaRows.push([`Gerado em ${new Date().toLocaleString("pt-BR")}`]);
  metaRows.push([]);
  const aoa = [...metaRows, header, ...body];
  if (spec.footer?.length) {
    aoa.push([]);
    for (const f of spec.footer) aoa.push([f.label, f.value]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, spec.title.slice(0, 28) || "Relatorio");
  const filename = `${spec.title.replace(/[^\w]+/g, "_")}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, filename);
}

// ---------- PDF ----------
export async function exportReportPdf<T>(spec: ReportSpec<T>) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const emp = spec.empresa;
  let y = 40;

  {
    try {
      // Cada estabelecimento usa a logomarca cadastrada nele; sem cadastro, a do sistema.
      const logoSrc = emp?.logo_url || logoSistema.url;
      const dataUrl = await loadImageAsDataUrl(logoSrc);
      const bold = dataUrl ? await boldenLogo(dataUrl) : null;
      if (bold) doc.addImage(bold, "PNG", 40, y - 10, 60, 60);
    } catch { /* ignore */ }
  }


  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text(String(emp?.nome_fantasia ?? emp?.razao_social ?? "Relatório"), pageWidth / 2, y, { align: "center" });
  y += 16;
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  if (emp?.cnpj) { doc.text(`CNPJ: ${emp.cnpj}`, pageWidth / 2, y, { align: "center" }); y += 12; }
  const end = enderecoLinha(emp ?? null);
  if (end) { doc.text(end, pageWidth / 2, y, { align: "center" }); y += 12; }
  doc.setFontSize(12);
  doc.setFont("helvetica", "bold");
  doc.text(spec.title, pageWidth / 2, y + 8, { align: "center" });
  y += 22;
  if (spec.subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(spec.subtitle, pageWidth / 2, y, { align: "center" });
    y += 12;
  }
  doc.setFontSize(8);
  doc.text(`Gerado em ${new Date().toLocaleString("pt-BR")}`, pageWidth / 2, y, { align: "center" });
  y += 10;

  autoTable(doc, {
    startY: y,
    head: [spec.columns.map((c) => c.header)],
    body: spec.rows.map((r) => spec.columns.map((c) => String(c.accessor(r)))),
    styles: { fontSize: 8, cellPadding: 3 },
    headStyles: { fillColor: [30, 41, 59] },
    columnStyles: spec.columns.reduce((acc, c, i) => {
      if (c.align === "right") acc[i] = { halign: "right" };
      return acc;
    }, {} as Record<number, any>),
    margin: { left: 30, right: 30 },
  });

  if (spec.footer?.length) {
    const finalY = (doc as any).lastAutoTable?.finalY ?? y;
    let fy = finalY + 16;
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    for (const f of spec.footer) {
      doc.text(f.label, 40, fy);
      doc.text(f.value, pageWidth - 40, fy, { align: "right" });
      fy += 12;
    }
  }

  const filename = `${spec.title.replace(/[^\w]+/g, "_")}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
}

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => resolve(null);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

// Same treatment the thermal prints give the logo: darker and thicker strokes.
export const LOGO_BOLD_FILTER = "grayscale(1) contrast(2.4) brightness(0.8) drop-shadow(0.6px 0 0 #000) drop-shadow(-0.6px 0 0 #000) drop-shadow(0 0.6px 0 #000) drop-shadow(0 -0.6px 0 #000)";

async function boldenLogo(dataUrl: string): Promise<string | null> {
  try {
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = dataUrl;
    });
    if (!img || !img.width || !img.height) return null;
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.filter = LOGO_BOLD_FILTER;
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL("image/png");
  } catch {
    return dataUrl;
  }
}

export { brl };

