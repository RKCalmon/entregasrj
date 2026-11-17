export const COLUNAS_PLANILHA = ["Código", "Descrição", "Categoria", "Tags", "Custo", "Venda Estoque", "Venda Loja", "Estoque"] as const;

export interface LinhaProduto {
  codigo: string; descricao: string; categoria: string; tags: string;
  custo: number; venda_deposito: number; venda_loja: number; estoque: number;
}

/** Aceita números do Excel ou textos como "R$ 1.234,50". */
export function numeroPlanilha(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let s = String(v ?? "").replace(/[R$\s]/g, "");
  if (!s) return 0;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** Converte linhas (primeira = cabeçalho) em produtos, ignorando linhas sem dados. */
export function linhasParaProdutos(rows: unknown[][]): LinhaProduto[] {
  const [cab = [], ...resto] = rows;
  const idx = COLUNAS_PLANILHA.map((c, i) => cab.findIndex((h) =>
    norm(h) === norm(c) || (i === 5 && norm(h) === "venda estabelecimento"),
  ));
  if (idx[1] < 0) throw new Error('A planilha precisa ter a coluna "Descrição". Use o botão Gerar Formulário.');
  const get = (r: unknown[], k: number) => (idx[k] >= 0 ? r[idx[k]] : "");
  return resto
    .filter((r) => r.some((c) => String(c ?? "").trim() !== ""))
    .map((r) => ({
      codigo: String(get(r, 0) ?? "").trim(),
      descricao: String(get(r, 1) ?? "").trim(),
      categoria: String(get(r, 2) ?? "").trim(),
      tags: String(get(r, 3) ?? "").trim(),
      custo: numeroPlanilha(get(r, 4)),
      venda_deposito: numeroPlanilha(get(r, 5)),
      venda_loja: numeroPlanilha(get(r, 6)),
      estoque: numeroPlanilha(get(r, 7)),
    }));
}

export async function lerPlanilha(file: File): Promise<LinhaProduto[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return linhasParaProdutos(XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "" }));
}

export async function gerarFormulario(opts: {
  linhas: LinhaProduto[]; categorias: string[]; tags: string[]; nomeArquivo: string;
}) {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Produtos");
  const listas = wb.addWorksheet("Listas", { state: "veryHidden" });
  opts.categorias.forEach((c, i) => { listas.getCell(i + 1, 1).value = c; });
  opts.tags.forEach((t, i) => { listas.getCell(i + 1, 2).value = t; });

  ws.columns = COLUNAS_PLANILHA.map((h, i) => ({ header: h, width: [12, 40, 22, 22, 12, 16, 14, 10][i] }));
  const head = ws.getRow(1);
  head.font = { name: "Arial", bold: true };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const l of opts.linhas) ws.addRow([l.codigo, l.descricao, l.categoria, l.tags, l.custo, l.venda_deposito, l.venda_loja, l.estoque]);

  const ultima = Math.max(opts.linhas.length + 200, 500);
  for (let r = 2; r <= ultima; r++) {
    const row = ws.getRow(r);
    row.font = { name: "Arial" };
    for (const c of [5, 6, 7]) row.getCell(c).numFmt = '"R$" #,##0.00';
    if (opts.categorias.length) row.getCell(3).dataValidation = {
      type: "list", allowBlank: true, formulae: [`Listas!$A$1:$A$${opts.categorias.length}`],
      showErrorMessage: true, errorTitle: "Categoria", error: "Selecione uma categoria da lista.",
    };
    // Tags: lista para escolher; vários nomes podem ser separados por ";".
    if (opts.tags.length) row.getCell(4).dataValidation = {
      type: "list", allowBlank: true, formulae: [`Listas!$B$1:$B$${opts.tags.length}`], showErrorMessage: false,
    };
  }
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url; a.download = opts.nomeArquivo; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
