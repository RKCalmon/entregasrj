import { EMPRESA_COLUNAS } from "@/lib/empresa-colunas";
import { format } from "date-fns";
import { center, dotted, money, row, sep, type ThermalEmpresa } from "./thermalPrint";
import { supabase } from "@/integrations/supabase/client";

export type CaixaReportData = {
  sessao: any;
  movimentos: any[];
  vendas: any[];
  empresa: ThermalEmpresa | null;
  abertoPorNome?: string | null;
  fechadoPorNome?: string | null;
};

export type CaixaReportTotais = {
  vendas: number;
  entradas: number;
  saidas: number;
  esperado: number;
  totalDinheiroVendas: number;
  totalEmDinheiro: number;
  taxaServico: number;
  taxaEntrega: number;
  taxaServicoCount: number;
  taxaEntregaCount: number;

  vendasFiado: number;
  faturamentoTotal: number;
  porForma: Map<string, { count: number; total: number }>;
};

export function calcTotais(d: CaixaReportData): CaixaReportTotais {
  let vendasMov = 0, entradas = 0, saidas = 0, taxaServico = 0, taxaEntrega = 0, vendasFiado = 0;
  let taxaServicoCount = 0, taxaEntregaCount = 0;

  for (const m of d.movimentos) {
    if (m.tipo === "venda") vendasMov += Number(m.valor);
    else if (m.tipo === "entrada" || m.tipo === "suprimento") entradas += Number(m.valor);
    else if (m.tipo === "saida" || m.tipo === "sangria") saidas += Number(m.valor);
  }
  const porForma = new Map<string, { count: number; total: number }>();
  for (const v of d.vendas) {
    const fp = (v.forma_pagamento || "—").toString();
    const cur = porForma.get(fp) ?? { count: 0, total: 0 };
    cur.count += 1;
    const taxa = Number((v as any).taxa_servico || 0);
    cur.total += Number(v.total || 0) + taxa;
    porForma.set(fp, cur);
    if (fp === "fiado") {
      vendasFiado += Number(v.total || 0) + taxa;
    } else {
      if (taxa > 0) taxaServicoCount += 1;
      if (Number((v as any).taxa_entrega || 0) > 0) taxaEntregaCount += 1;
      taxaServico += taxa;
      taxaEntrega += Number((v as any).taxa_entrega || 0);
    }

  }
  const vendas = vendasMov;
  const faturamentoTotal = vendas + vendasFiado;
  const abertura = Number(d.sessao?.valor_abertura ?? 0);
  // Saldo esperado em caixa considera SOMENTE vendas em dinheiro
  // (cartão de crédito, débito e pix não entram no valor contado em caixa).
  const totalDinheiroVendasCalc = d.vendas.reduce((acc, v: any) => {
    if (v.forma_pagamento !== "dinheiro") return acc;
    return acc + Number(v.total || 0) + Number(v.taxa_servico || 0);
  }, 0);
  const esperado = abertura + totalDinheiroVendasCalc + entradas - saidas;
  const totalDinheiroVendas = porForma.get("dinheiro")?.total ?? 0;
  const totalEmDinheiro = abertura + totalDinheiroVendas + entradas - saidas;
  return { vendas, entradas, saidas, esperado, totalDinheiroVendas, totalEmDinheiro, taxaServico, taxaEntrega, taxaServicoCount, taxaEntregaCount, vendasFiado, faturamentoTotal, porForma };

}

export function buildCaixaReportLines(d: CaixaReportData): string[] {
  const t = calcTotais(d);
  const abertura = Number(d.sessao?.valor_abertura ?? 0);
  const empresaNome = d.empresa?.nome_fantasia || d.empresa?.razao_social || "Empresa";
  const lines: string[] = [];
  lines.push(center(empresaNome.toUpperCase()));
  if (d.empresa?.cnpj) lines.push(center(`CNPJ ${d.empresa.cnpj}`));
  lines.push(sep("="));
  lines.push(center("FECHAMENTO DE CAIXA"));
  if (d.sessao?.numero_dia) lines.push(center(`Caixa Nº ${d.sessao.numero_dia} do dia`));
  lines.push(sep("="));
  lines.push(row("Abertura:", d.sessao?.aberto_em ? format(new Date(d.sessao.aberto_em), "dd/MM/yyyy HH:mm") : "—"));
  lines.push(row("Fechamento:", d.sessao?.fechado_em ? format(new Date(d.sessao.fechado_em), "dd/MM/yyyy HH:mm") : "—"));
  lines.push(row("Aberto por:", d.abertoPorNome || "—"));
  if (d.fechadoPorNome) lines.push(row("Fechado por:", d.fechadoPorNome));
  lines.push(sep("-"));
  lines.push(row("Valor de abertura (troco):", money(abertura)));
  lines.push("");
  lines.push("VENDAS POR FORMA DE PAGAMENTO");
  lines.push(sep("-"));
  if (t.porForma.size === 0) {
    lines.push(row("Nenhuma venda finalizada", ""));
  } else {
    let totalVendas = 0;
    for (const [fp, info] of t.porForma) {
      const label = `${fp.toUpperCase()} (${info.count} venda${info.count > 1 ? "s" : ""})`;
      lines.push(row(label, money(info.total)));
      totalVendas += info.total;
    }
    if (t.taxaServico > 0) lines.push(row("(inclui Taxa de Serviço 10%)", money(t.taxaServico)));
    lines.push(sep("-"));
    lines.push(row("TOTAL DE VENDAS:", money(totalVendas)));
  }
  lines.push(dotted());
  lines.push(center("TAXAS"));
  lines.push(dotted());
  lines.push(row(`Taxa de Serviço recebida (${t.taxaServicoCount}):`, money(t.taxaServico)));
  lines.push(row(`Taxa de Entrega recebida (${t.taxaEntregaCount}):`, money(t.taxaEntrega)));

  lines.push("");
  lines.push("MOVIMENTOS DE CAIXA");
  lines.push(sep("-"));
  lines.push(row("Suprimentos / Entradas:", money(t.entradas)));
  lines.push(row("Sangrias / Saídas:", "-" + money(t.saidas)));
  lines.push("");
  lines.push("VALOR EM DINHEIRO NO CAIXA");
  lines.push(sep("-"));
  lines.push(row("Vendas em dinheiro:", money(t.totalDinheiroVendas)));
  lines.push(row("Abertura (troco):", money(abertura)));
  lines.push(row("Suprimentos:", money(t.entradas)));
  lines.push(row("Sangrias:", "-" + money(t.saidas)));
  lines.push(sep("-"));
  lines.push(row("TOTAL EM DINHEIRO:", money(t.totalEmDinheiro)));
  lines.push("");
  lines.push(sep("="));
  lines.push(row("SALDO ESPERADO EM CAIXA:", money(t.esperado)));
  if (d.sessao?.valor_fechamento != null) {
    lines.push(row("Valor contado:", money(Number(d.sessao.valor_fechamento))));
    const dif = Number(d.sessao.valor_fechamento) - t.esperado;
    lines.push(row("Diferença:", (dif >= 0 ? "" : "-") + money(Math.abs(dif))));
  }
  lines.push(sep("="));
  lines.push("");
  lines.push(center("*** Fim do relatório ***"));
  return lines;
}

export async function fetchCaixaReport(sessaoId: string): Promise<CaixaReportData> {
  const { data: sessao } = await supabase.from("caixa_sessoes").select("*").eq("id", sessaoId).maybeSingle();
  const { data: movimentos } = await supabase
    .from("caixa_movimentos").select("*").eq("sessao_id", sessaoId).order("created_at", { ascending: true });
  const { data: vendas } = await supabase
    .from("vendas").select("id, total, forma_pagamento, status, taxa_servico, taxa_entrega")
    .eq("sessao_caixa_id", sessaoId).eq("status", "finalizada");
  const { data: empresa } = await supabase.from("empresa_config").select(EMPRESA_COLUNAS).eq("deposito_id", sessao?.deposito_id ?? "").maybeSingle();
  // A equipe só lê o próprio perfil (0051): o nome de outro operador vem da visão resumida
  // da equipe da loja ativa (equipe_resumo), quando o perfil não está visível.
  let equipe: Array<{ user_id: string | null; nome: string }> | null = null;
  async function nomeDe(userId: string): Promise<string | null> {
    const { data } = await supabase.from("profiles").select("nome").eq("id", userId).maybeSingle();
    if (data?.nome) return data.nome;
    if (!equipe) {
      // TODO(Task 11): equipe_resumo (0051) entra nos tipos gerados na regeneração.
      const rpc = supabase as unknown as { rpc: (fn: "equipe_resumo") => PromiseLike<{ data: Array<{ user_id: string | null; nome: string }> | null }> };
      equipe = (await rpc.rpc("equipe_resumo")).data ?? [];
    }
    return equipe.find((f) => f.user_id === userId)?.nome ?? null;
  }
  const abertoPorNome = sessao?.aberto_por ? await nomeDe(sessao.aberto_por) : null;
  const fechadoPorNome = sessao?.fechado_por ? await nomeDe(sessao.fechado_por) : null;
  return { sessao, movimentos: movimentos ?? [], vendas: vendas ?? [], empresa, abertoPorNome, fechadoPorNome };
}
