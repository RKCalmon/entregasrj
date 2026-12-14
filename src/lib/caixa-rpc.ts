import { supabase } from "@/integrations/supabase/client";
import { normalizarCaixaResumo, type CaixaResumo } from "@/lib/caixa-resumo";

/**
 * Caixa só por função do banco (0060): abrir, fechar, sangria/suprimento e o relatório de
 * vendas do período. Cada chamada lança Error(mensagem do banco).
 */

// TODO(tipos do Lovable): as funções da 0060 entram nos tipos gerados na regeneração.
type FnCaixa = "abrir_caixa" | "fechar_caixa" | "caixa_movimentar" | "relatorio_vendas_periodo";
type Rpc = { rpc: (fn: FnCaixa, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
async function chamar(fn: FnCaixa, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await (supabase as unknown as Rpc).rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

/** Abre o caixa da loja; devolve o id da sessão. */
export async function abrirCaixa(p: { valorAbertura: number; observacoes?: string | null; depositoId?: string | null }): Promise<string> {
  return String(await chamar("abrir_caixa", {
    _valor_abertura: p.valorAbertura, _observacoes: p.observacoes || null, _deposito_id: p.depositoId ?? null,
  }));
}

/** Fecha com o valor contado (obrigatório). Com dinheiro na rua, o código do gerente. Devolve o resumo congelado. */
export async function fecharCaixa(p: { sessaoId: string; valorContado: number; observacoes?: string | null; autorizacao?: string | null }): Promise<CaixaResumo> {
  return normalizarCaixaResumo(await chamar("fechar_caixa", {
    _sessao_id: p.sessaoId, _valor_fechamento: p.valorContado, _observacoes: p.observacoes || null,
    _autorizacao: p.autorizacao ?? null,
  }));
}

/** Sangria ou suprimento no caixa aberto da loja ativa, com motivo. */
export async function movimentarCaixa(tipo: "sangria" | "suprimento", valor: number, motivo: string): Promise<string> {
  return String(await chamar("caixa_movimentar", { _tipo: tipo, _valor: valor, _motivo: motivo }));
}

export type RelatorioVendasPeriodo = {
  qtd: number; total: number; ticket: number; taxa_servico: number;
  por_tipo: { balcao: number; mesa: number; entrega: number };
  por_forma: { dinheiro: number; pix: number; debito: number; credito: number; fiado: number };
};

/** Vendas do período da loja ativa, com as datas de São Paulo (`YYYY-MM-DD`). */
export async function relatorioVendasPeriodo(de: string, ate: string): Promise<RelatorioVendasPeriodo> {
  const r = ((await chamar("relatorio_vendas_periodo", { _de: de, _ate: ate })) ?? {}) as Record<string, unknown>;
  const sub = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  const t = sub(r.por_tipo);
  const f = sub(r.por_forma);
  return {
    qtd: Number(r.qtd ?? 0), total: Number(r.total ?? 0), ticket: Number(r.ticket ?? 0), taxa_servico: Number(r.taxa_servico ?? 0),
    por_tipo: { balcao: Number(t.balcao ?? 0), mesa: Number(t.mesa ?? 0), entrega: Number(t.entrega ?? 0) },
    por_forma: {
      dinheiro: Number(f.dinheiro ?? 0), pix: Number(f.pix ?? 0), debito: Number(f.debito ?? 0),
      credito: Number(f.credito ?? 0), fiado: Number(f.fiado ?? 0),
    },
  };
}

export type CaixaFechado = {
  id: string; numero_dia: number | null; aberto_em: string; fechado_em: string | null;
  valor_abertura: number; valor_esperado: number | null; valor_fechamento: number | null; diferenca: number | null;
};
type LeituraSessoes = {
  from: (t: "caixa_sessoes") => {
    select: (c: string) => {
      eq: (k: string, v: string) => {
        gte: (k: string, v: string) => {
          lt: (k: string, v: string) => {
            order: (k: string, o: { ascending: boolean }) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
          };
        };
      };
    };
  };
};

/** Caixas fechados no intervalo [ini, fimExclusivo), com a diferença congelada no resumo. */
export async function buscarCaixasFechados(ini: string, fimExclusivo: string): Promise<CaixaFechado[]> {
  // TODO(tipos do Lovable): caixa_sessoes.resumo (0060) entra nos tipos gerados na regeneração.
  const { data, error } = await (supabase as unknown as LeituraSessoes).from("caixa_sessoes")
    .select("id, numero_dia, aberto_em, fechado_em, valor_abertura, valor_fechamento, valor_esperado, diferenca:resumo->diferenca")
    .eq("status", "fechada").gte("fechado_em", ini).lt("fechado_em", fimExclusivo)
    .order("fechado_em", { ascending: false });
  if (error) throw new Error(error.message);
  const n = (v: unknown) => (v == null ? null : Number(v));
  return ((data ?? []) as Array<Record<string, unknown>>).map((c) => ({
    id: String(c.id), numero_dia: n(c.numero_dia), aberto_em: String(c.aberto_em), fechado_em: c.fechado_em == null ? null : String(c.fechado_em),
    valor_abertura: Number(c.valor_abertura ?? 0), valor_esperado: n(c.valor_esperado), valor_fechamento: n(c.valor_fechamento),
    diferenca: n(c.diferenca),
  }));
}
