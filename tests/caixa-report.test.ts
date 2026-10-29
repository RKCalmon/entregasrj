import { expect, test } from "bun:test";
import { buildCaixaReportLines, calcTotais, type CaixaReportData } from "../src/lib/caixaReport";

const base: CaixaReportData = {
  sessao: { valor_abertura: 0, aberto_em: "2026-10-29T10:00:00Z" },
  movimentos: [],
  vendas: [
    // entrega paga em dinheiro: taxa de entrega 5, taxa de serviço 0
    { id: "1", total: 25, forma_pagamento: "dinheiro", status: "finalizada", taxa_servico: 0, taxa_entrega: 5 },
    // mesa no pix: taxa de serviço 2, sem entrega
    { id: "2", total: 22, forma_pagamento: "pix", status: "finalizada", taxa_servico: 2, taxa_entrega: 0 },
    // fiado: taxas NÃO contam como recebidas
    { id: "3", total: 30, forma_pagamento: "fiado", status: "finalizada", taxa_servico: 3, taxa_entrega: 7 },
  ],
  empresa: null,
};

test("calcTotais soma taxa de entrega e de serviço apenas de vendas recebidas (não fiado)", () => {
  const t = calcTotais(base);
  expect(t.taxaEntrega).toBe(5);
  expect(t.taxaServico).toBe(2);
});

test("resumo do caixa tem uma linha para taxa de serviço e outra para taxa de entrega", () => {
  const lines = buildCaixaReportLines(base);
  expect(lines.some((l) => l.includes("Taxa de Serviço recebida:"))).toBe(true);
  expect(lines.some((l) => l.includes("Taxa de Entrega recebida:"))).toBe(true);
});
