// Utilitário genérico para exportar relatórios: térmico (80 col), Excel e PDF.
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { printThermal, row, center, sep, COLS } from "./thermalPrint";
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

// ---------- IMPRESSÃO TÉRMICA (80 col) ----------
export function printReportThermal<T>(spec: ReportSpec<T>) {
  const lines: string[] = [];
  const emp = spec.empresa;
  if (emp?.nome_fantasia || emp?.razao_social) {
    lines.push(center(String(emp.nome_fantasia ?? emp.razao_social)));
    if (emp.cnpj) lines.push(center(`CNPJ: ${emp.cnpj}`));
    const end = enderecoLinha(emp);
    if (end) lines.push(center(end));
    if (emp.telefone || emp.whatsapp) lines.push(center(`Tel: ${emp.telefone ?? emp.whatsapp}`));
  }
  lines.push(sep("="));
  lines.push(center(spec.title.toUpperCase()));
  if (spec.subtitle) lines.push(center(spec.subtitle));
  lines.push(center(new Date().toLocaleString("pt-BR")));
  lines.push(sep("="));

  // Colunas: distribuir espaço proporcional
  const cols = spec.columns;
  const totalCharWidth = COLS;
  const rightCols = cols.filter((c) => c.align === "right");
  const rightWidth = rightCols.reduce((a, c) => a + (c.width ?? 12), 0);
  const leftCols = cols.filter((c) => c.align !== "right");
  const leftAvailable = totalCharWidth - rightWidth;
  const leftWidth = leftCols.length ? Math.floor(leftAvailable / leftCols.length) : 0;

  const widths = cols.map((c) =>
    c.width ?? (c.align === "right" ? 12 : leftWidth),
  );

  const fmtCell = (text: string, w: number, align: "left" | "right" = "left") => {
    const t = String(text ?? "").slice(0, w);
    if (align === "right") return t.padStart(w, " ");
    return t.padEnd(w, " ");
  };

  const header = cols.map((c, i) => fmtCell(c.header, widths[i], c.align)).join(" ");
  lines.push(header);
  lines.push(sep("-"));

  for (const r of spec.rows) {
    const line = cols.map((c, i) => fmtCell(String(c.accessor(r)), widths[i], c.align)).join(" ");
    lines.push(line);
  }

  if (spec.footer?.length) {
    lines.push(sep("-"));
    for (const f of spec.footer) lines.push(row(f.label, f.value));
  }
  lines.push(sep("="));
  lines.push(center(`Total de registros: ${spec.rows.length}`));
  printThermal(lines, spec.title);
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

  if (emp?.logo_url) {
    try {
      const dataUrl = await loadImageAsDataUrl(emp.logo_url);
      if (dataUrl) doc.addImage(dataUrl, "PNG", 40, y - 10, 60, 60);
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

export { brl };
