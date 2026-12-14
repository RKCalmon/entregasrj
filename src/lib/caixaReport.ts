import { EMPRESA_COLUNAS } from "@/lib/empresa-colunas";
import { format } from "date-fns";
import { center, dotted, money, row, sep, type ThermalEmpresa } from "./thermalPrint";
import { supabase } from "@/integrations/supabase/client";
import { buscarEquipeResumo } from "@/lib/equipe-resumo";
import { nomeDoOperador } from "@/lib/operador-caixa";
import { buscarCaixaResumo, ROTULO_FORMA, totaisPorForma, type CaixaResumo } from "@/lib/caixa-resumo";

export type CaixaReportMeta = {
  empresa: ThermalEmpresa | null;
  abertoPorNome?: string | null;
  fechadoPorNome?: string | null;
};

const menos = (n: number) => "-" + money(n);
const dataHora = (iso: string | null | undefined) => (iso ? format(new Date(iso), "dd/MM/yyyy HH:mm") : "—");

/**
 * O impresso do caixa, só com os números do resumo do banco (caixa_resumo). Ordem: vendas por
 * forma, estornos de outros caixas, taxas, fiado recebido, a gaveta, o esperado, o dinheiro na
 * rua, contado e diferença, e as quantidades.
 */
export function buildCaixaReportLines(r: CaixaResumo, meta: CaixaReportMeta): string[] {
  const empresaNome = meta.empresa?.nome_fantasia || meta.empresa?.razao_social || "Empresa";
  const fechado = r.status === "fechada";
  const lines: string[] = [];
  lines.push(center(empresaNome.toUpperCase()));
  if (meta.empresa?.cnpj) lines.push(center(`CNPJ ${meta.empresa.cnpj}`));
  lines.push(sep("="));
  lines.push(center(fechado ? "FECHAMENTO DE CAIXA" : "RESUMO DE CAIXA"));
  if (fechado && r.numero_dia) lines.push(center(`Caixa Nº ${r.numero_dia} do dia`));
  lines.push(sep("="));
  lines.push(row("Abertura:", dataHora(r.aberto_em)));
  if (fechado) lines.push(row("Fechamento:", dataHora(r.fechado_em)));
  else lines.push(row("Impresso em:", format(new Date(), "dd/MM/yyyy HH:mm")));
  lines.push(row("Aberto por:", meta.abertoPorNome || "—"));
  if (meta.fechadoPorNome) lines.push(row("Fechado por:", meta.fechadoPorNome));
  lines.push(sep("-"));

  // 1) Vendas por forma (as partes do pagamento: a venda dividida entra em cada forma).
  lines.push("");
  lines.push("VENDAS POR FORMA DE PAGAMENTO");
  lines.push(sep("-"));
  const vendas = totaisPorForma(r);
  const comValor = vendas.formas.filter((f) => f.valor !== 0);
  if (comValor.length === 0) {
    lines.push(row("Nenhuma venda finalizada", ""));
  } else {
    for (const f of comValor) lines.push(row(ROTULO_FORMA[f.forma].toUpperCase() + ":", money(f.valor)));
    if (r.taxa_servico > 0) lines.push(row("(inclui Taxa de Serviço 10%)", money(r.taxa_servico)));
    lines.push(sep("-"));
    lines.push(row("TOTAL DE VENDAS:", money(vendas.total)));
  }

  // 2) Estornos de vendas de outros caixas (lançados neste).
  if (r.estornos.de_outros_caixas !== 0) {
    lines.push(row("estornos de vendas de outros caixas:", menos(r.estornos.de_outros_caixas)));
  }

  // 3) Taxas.
  lines.push(dotted());
  lines.push(center("TAXAS"));
  lines.push(dotted());
  lines.push(row("Taxa de Serviço:", money(r.taxa_servico)));
  lines.push(row("Taxa de Entrega:", money(r.taxa_entrega)));

  // 4) Fiado recebido por forma.
  lines.push("");
  lines.push("FIADO RECEBIDO");
  lines.push(sep("-"));
  const fiado = (["dinheiro", "pix", "credito", "debito"] as const).filter((f) => r.fiado_recebido[f] !== 0);
  if (fiado.length === 0) lines.push(row("Nenhum pagamento de fiado", ""));
  for (const f of fiado) lines.push(row(ROTULO_FORMA[f] + ":", money(r.fiado_recebido[f])));

  // 5) A gaveta: só dinheiro.
  const d = r.dinheiro;
  lines.push("");
  lines.push("DINHEIRO NA GAVETA");
  lines.push(sep("-"));
  lines.push(row("Abertura (troco):", money(r.abertura)));
  lines.push(row("Vendas em dinheiro:", money(d.vendas)));
  if (d.entregas_caixa_anterior !== 0) lines.push(row("dinheiro de entrega de caixa anterior:", money(d.entregas_caixa_anterior)));
  lines.push(row("Suprimentos:", money(d.suprimentos)));
  if (d.entradas_outras !== 0) lines.push(row("Outras entradas:", money(d.entradas_outras)));
  lines.push(row("Fiado recebido em dinheiro:", money(d.fiado_recebido)));
  lines.push(row("Sangrias:", menos(d.sangrias)));
  lines.push(row("Saídas:", menos(d.saidas)));
  lines.push(row("Estornos em dinheiro:", menos(d.estornos)));
  lines.push(sep("="));
  lines.push(row("SALDO ESPERADO EM CAIXA:", money(r.esperado_gaveta)));

  // 6) Dinheiro de entrega na rua: fora do esperado.
  if (r.na_rua.total !== 0) {
    lines.push(row("na rua com o entregador:", money(r.na_rua.total)));
    for (const e of r.na_rua.entregas) {
      lines.push(row(`  #${e.numero} ${e.entregador ?? "sem entregador"}`, money(e.valor)));
    }
  }

  // 7) Contado e diferença (só fechado).
  if (r.contado != null) {
    lines.push(row("Valor contado:", money(r.contado)));
    const dif = r.diferenca ?? 0;
    lines.push(row("Diferença:", (dif < 0 ? "-" : "") + money(Math.abs(dif))));
  }
  lines.push(sep("="));

  // 8) Quantidades.
  lines.push(row("Vendas:", String(r.qtd_vendas)));
  lines.push(row("Cancelamentos:", String(r.qtd_cancelamentos)));
  lines.push(row("Cortesias:", String(r.qtd_cortesias)));
  lines.push("");
  lines.push(center(fechado ? "*** Fim do relatório ***" : "*** Fim do resumo ***"));
  return lines;
}

/** O resumo do banco e o cabeçalho (empresa e nomes dos operadores) de uma sessão. */
export async function fetchCaixaReport(sessaoId: string): Promise<{ resumo: CaixaResumo; meta: CaixaReportMeta }> {
  const resumo = await buscarCaixaResumo(sessaoId);
  const { data: sessao } = await supabase.from("caixa_sessoes").select("aberto_por, fechado_por, deposito_id")
    .eq("id", sessaoId).maybeSingle();
  const { data: empresa } = await supabase.from("empresa_config").select(EMPRESA_COLUNAS).eq("deposito_id", sessao?.deposito_id ?? "").maybeSingle();
  // A equipe só lê o próprio perfil (0051): o nome de outro operador vem da visão resumida
  // da equipe da loja ativa (equipe_resumo); sem nome visível, "Master" ou "Ex-funcionário".
  const equipe = sessao?.aberto_por || sessao?.fechado_por ? await buscarEquipeResumo() : [];
  const abertoPorNome = sessao?.aberto_por ? await nomeDoOperador(sessao.aberto_por, equipe) : null;
  const fechadoPorNome = sessao?.fechado_por ? await nomeDoOperador(sessao.fechado_por, equipe) : null;
  return { resumo, meta: { empresa: (empresa as ThermalEmpresa | null) ?? null, abertoPorNome, fechadoPorNome } };
}
