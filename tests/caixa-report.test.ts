import { expect, test } from "bun:test";
import { buildCaixaReportLines } from "../src/lib/caixaReport";
import { normalizarCaixaResumo, totaisPorForma, type CaixaResumo } from "../src/lib/caixa-resumo";
import { money, row } from "../src/lib/thermalPrint";

// O dia da seção "resumo" da Task 6 (tests/caixa-fiado-estoque.sql), já fechado com 120,00 contados.
const resumo: CaixaResumo = {
  sessao_id: "00000000-0000-0000-0000-0000000000s1",
  status: "fechada",
  aberto_em: "2026-12-14T11:00:00Z",
  fechado_em: "2026-12-14T23:00:00Z",
  numero_dia: 1,
  abertura: 100,
  dinheiro: {
    vendas: 71.83, entregas_caixa_anterior: 0, suprimentos: 0, fiado_recebido: 30, entradas_outras: 0,
    sangrias: 50, saidas: 0, estornos: 31,
  },
  esperado_gaveta: 120.83,
  contado: 120,
  diferenca: -0.83,
  na_rua: { total: 0, entregas: [] },
  por_forma: { dinheiro: 40.83, pix: 23.83, debito: 23.84, credito: 0, fiado: 43 },
  estornos: { dinheiro: 31, pix: 20, debito: 0, credito: 0, de_outros_caixas: 0 },
  fiado_recebido: { dinheiro: 30, pix: 0, debito: 0, credito: 0 },
  taxa_servico: 6.5,
  taxa_entrega: 5,
  qtd_vendas: 3,
  qtd_cancelamentos: 1,
  qtd_cortesias: 0,
  comandas_abertas: [],
  vendas_reabertas: [],
};
const meta = { empresa: null, abertoPorNome: "Caixa Um", fechadoPorNome: "Caixa Um" };

test("impresso: saldo esperado, contado e diferença vêm do resumo do banco", () => {
  const lines = buildCaixaReportLines(resumo, meta);
  expect(lines).toContain(row("SALDO ESPERADO EM CAIXA:", money(120.83)));
  expect(lines).toContain(row("Valor contado:", money(120)));
  const dif = lines.find((l) => l.startsWith("Diferença:"));
  expect(dif).toBeDefined();
  expect(dif!.replace(/ /g, " ")).toContain("-R$ 0,83");
});

test("impresso: sem dinheiro na rua não há a linha 'na rua com o entregador'", () => {
  const lines = buildCaixaReportLines(resumo, meta);
  expect(lines.some((l) => l.includes("na rua com o entregador"))).toBe(false);
});

test("impresso: com dinheiro na rua mostra 'na rua com o entregador' e o valor", () => {
  const r: CaixaResumo = {
    ...resumo,
    na_rua: { total: 17, entregas: [{ venda_id: "v1", numero: 7, entregador: "Entregador Um", valor: 17, status: "em_rota" }] },
  };
  const lines = buildCaixaReportLines(r, meta);
  const linha = lines.find((l) => l.includes("na rua com o entregador"));
  expect(linha).toBeDefined();
  expect(linha!).toContain("17,00");
});

test("impresso: dinheiro de entrega de caixa anterior aparece quando houver", () => {
  const r: CaixaResumo = { ...resumo, dinheiro: { ...resumo.dinheiro, entregas_caixa_anterior: 17 } };
  const lines = buildCaixaReportLines(r, meta);
  expect(lines.some((l) => l.includes("dinheiro de entrega de caixa anterior"))).toBe(true);
  expect(buildCaixaReportLines(resumo, meta).some((l) => l.includes("dinheiro de entrega de caixa anterior"))).toBe(false);
});

test("impresso: estornos de vendas de outros caixas só quando houver", () => {
  expect(buildCaixaReportLines(resumo, meta).some((l) => l.includes("estornos de vendas de outros caixas"))).toBe(false);
  const r: CaixaResumo = { ...resumo, estornos: { ...resumo.estornos, de_outros_caixas: 12 } };
  const linha = buildCaixaReportLines(r, meta).find((l) => l.includes("estornos de vendas de outros caixas"));
  expect(linha).toBeDefined();
  expect(linha!).toContain("12,00");
});

test("impresso: as seções saem na ordem do plano", () => {
  const r: CaixaResumo = {
    ...resumo,
    dinheiro: { ...resumo.dinheiro, entregas_caixa_anterior: 17 },
    estornos: { ...resumo.estornos, de_outros_caixas: 12 },
    na_rua: { total: 17, entregas: [{ venda_id: "v1", numero: 7, entregador: "Entregador Um", valor: 17, status: "em_rota" }] },
  };
  const lines = buildCaixaReportLines(r, meta);
  const pos = (trecho: string) => {
    const i = lines.findIndex((l) => l.includes(trecho));
    expect(i).toBeGreaterThan(-1);
    return i;
  };
  const ordem = [
    "VENDAS POR FORMA DE PAGAMENTO", "estornos de vendas de outros caixas", "TAXAS", "FIADO RECEBIDO",
    "DINHEIRO NA GAVETA", "Abertura (troco):", "Vendas em dinheiro:", "dinheiro de entrega de caixa anterior",
    "Suprimentos:", "Fiado recebido em dinheiro:", "Sangrias:", "Saídas:", "Estornos em dinheiro:",
    "SALDO ESPERADO EM CAIXA:", "na rua com o entregador", "Valor contado:", "Diferença:",
    "Vendas:", "Cancelamentos:", "Cortesias:",
  ].map(pos);
  expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
});

test("impresso: vendas por forma somam o total das vendas (inclusive as divididas)", () => {
  const lines = buildCaixaReportLines(resumo, meta);
  expect(lines).toContain(row("TOTAL DE VENDAS:", money(131.5)));
  expect(lines).toContain(row("Taxa de Serviço:", money(6.5)));
  expect(lines).toContain(row("Vendas:", "3"));
  expect(lines).toContain(row("Cancelamentos:", "1"));
});

test("impresso: caixa aberto não mostra contado nem diferença", () => {
  const r: CaixaResumo = { ...resumo, status: "aberta", fechado_em: null, contado: null, diferenca: null };
  const lines = buildCaixaReportLines(r, meta);
  expect(lines.some((l) => l.startsWith("Valor contado:"))).toBe(false);
  expect(lines.some((l) => l.startsWith("Diferença:"))).toBe(false);
});

test("normalizarCaixaResumo: converte os textos numéricos do jsonb com Number", () => {
  const cru = JSON.parse(JSON.stringify(resumo, (_k, v) => (typeof v === "number" ? String(v) : v)));
  cru.contado = null;
  cru.diferenca = null;
  cru.na_rua = { total: "17.00", entregas: [{ venda_id: "v1", numero: 7, entregador: null, valor: "17.00", status: "em_rota" }] };
  cru.comandas_abertas = [{ venda_id: "v2", numero: "9", mesa_numero: "4", total: "35.00" }];
  const r = normalizarCaixaResumo(cru);
  expect(r.esperado_gaveta).toBe(120.83);
  expect(r.dinheiro.estornos).toBe(31);
  expect(r.por_forma.debito).toBe(23.84);
  expect(r.contado).toBeNull();
  expect(r.diferenca).toBeNull();
  expect(r.na_rua.total).toBe(17);
  expect(r.na_rua.entregas[0].valor).toBe(17);
  expect(r.comandas_abertas[0]).toEqual({ venda_id: "v2", numero: 9, mesa_numero: 4, total: 35 });
  expect(r.qtd_vendas).toBe(3);
  expect(r.vendas_reabertas).toEqual([]);
});

test("normalizarCaixaResumo: vendas reabertas (qualquer tipo, mesmo vazias) e resumo antigo sem a chave", () => {
  const cru = JSON.parse(JSON.stringify(resumo));
  cru.vendas_reabertas = [{ venda_id: "v3", numero: "12", tipo: "entrega", mesa_numero: null, total: "0.00", total_original: "22.00" }];
  expect(normalizarCaixaResumo(cru).vendas_reabertas).toEqual([
    { venda_id: "v3", numero: 12, tipo: "entrega", mesa_numero: null, total: 0, total_original: 22 },
  ]);
  delete cru.vendas_reabertas;
  expect(normalizarCaixaResumo(cru).vendas_reabertas).toEqual([]);
});

test("totalização: cards por forma do resumo do banco somam o total das vendas, misto incluso", () => {
  const t = totaisPorForma(resumo);
  expect(t.formas).toEqual([
    { forma: "dinheiro", valor: 40.83 }, { forma: "pix", valor: 23.83 }, { forma: "credito", valor: 0 },
    { forma: "debito", valor: 23.84 }, { forma: "fiado", valor: 43 },
  ]);
  expect(t.total).toBe(131.5);
});

test("cartão Vendas em dinheiro: bruto, com os estornos na linha própria do saldo (nenhum total muda)", async () => {
  // dinheiro.estornos soma estornos de suprimento, sangria e entradas: não serve para um líquido de vendas.
  const { readFileSync } = await import("node:fs");
  const tela = readFileSync(new URL("../src/routes/_authenticated/caixa.tsx", import.meta.url), "utf8");
  expect(tela).toContain('label="Vendas em dinheiro (bruto)" value={fmt(resumo?.dinheiro.vendas ?? 0)}');
  expect(tela).toContain('<Linha label="Estornos em dinheiro"');
  expect(tela).not.toContain("(líquido)");
});
