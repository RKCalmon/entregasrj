import { expect, test } from "bun:test";
import { buildReportThermalHtml } from "../src/lib/reportExport";
import { buildThermalLinesHtml, row } from "../src/lib/thermalPrint";

test("thermal reports preserve complete values from every column", () => {
  const description = "Espeto duplo para churrasco - 50cm com descrição completa";
  const html = buildReportThermalHtml({
    title: "Estoque", rows: [{ description, code: "1501", quantity: 46, total: "R$ 1.380,00" }],
    columns: [
      { header: "Código", accessor: (r) => r.code, width: 1 },
      { header: "Produto", accessor: (r) => r.description, width: 2 },
      { header: "Atual", accessor: (r) => r.quantity },
      { header: "Total", accessor: (r) => r.total },
    ],
  });
  expect(html).toContain(description);
  expect(html).toContain("1501");
  expect(html).toContain("46");
  expect(html).toContain("R$ 1.380,00");
});

test("cash report conversion preserves both labels and monetary values", () => {
  const html = buildThermalLinesHtml([row("Saldo esperado em caixa:", "R$ 123,45")], "Caixa");
  expect(html).toContain("Saldo esperado em caixa:");
  expect(html).toContain("R$ 123,45");
});

test("report data is escaped instead of executed as markup", () => {
  const html = buildReportThermalHtml({
    title: "Clientes", rows: ["<script>alert(1)</script>"],
    columns: [{ header: "Nome", accessor: (r) => r }],
  });
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).not.toContain("<script>");
});