import { supabase } from "@/integrations/supabase/client";

/**
 * O resumo do caixa calculado no banco (caixa_calcular, 0060), o mesmo da tela, do impresso e
 * de Relatórios. Aberto, é ao vivo; fechado, é o congelado em caixa_sessoes.resumo. Valores em
 * reais; nenhuma conta de caixa é refeita no navegador.
 */
export type FormaCaixa = "dinheiro" | "pix" | "debito" | "credito";
export type EntregaNaRua = { venda_id: string; numero: number; entregador: string | null; valor: number; status: string };
export type ComandaAbertaResumo = { venda_id: string; numero: number; mesa_numero: number | null; total: number };
/** Venda reaberta (Voltar ou correção "reabrir") ainda pendente: de qualquer tipo, mesmo sem item. */
export type VendaReabertaResumo = ComandaAbertaResumo & { tipo: string; total_original: number | null };

export type CaixaResumo = {
  sessao_id: string;
  status: "aberta" | "fechada";
  aberto_em: string;
  fechado_em: string | null;
  numero_dia: number | null;
  abertura: number;
  /** A gaveta: só dinheiro. */
  dinheiro: {
    vendas: number; entregas_caixa_anterior: number; suprimentos: number; fiado_recebido: number;
    entradas_outras: number; sangrias: number; saidas: number; estornos: number;
  };
  esperado_gaveta: number;
  contado: number | null;
  diferenca: number | null;
  /** Dinheiro de entrega ainda na rua: fora do esperado na gaveta. */
  na_rua: { total: number; entregas: EntregaNaRua[] };
  /** Vendas da sessão por forma, já sem os estornos de vendas da própria sessão. */
  por_forma: Record<FormaCaixa | "fiado", number>;
  estornos: Record<FormaCaixa | "de_outros_caixas", number>;
  fiado_recebido: Record<FormaCaixa, number>;
  taxa_servico: number;
  taxa_entrega: number;
  qtd_vendas: number;
  qtd_cancelamentos: number;
  qtd_cortesias: number;
  comandas_abertas: ComandaAbertaResumo[];
  /** Bloqueiam o fechamento até serem finalizadas ou canceladas com o gerente (0060). */
  vendas_reabertas: VendaReabertaResumo[];
};

type Cru = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const numOuNulo = (v: unknown) => (v == null ? null : Number(v));
const obj = (v: unknown): Cru => (v && typeof v === "object" ? (v as Cru) : {});
const mapa = <K extends string>(v: unknown, chaves: readonly K[]) =>
  Object.fromEntries(chaves.map((k) => [k, num(obj(v)[k])])) as Record<K, number>;
const lista = (v: unknown): Cru[] => (Array.isArray(v) ? (v as Cru[]) : []);

const FORMAS_CAIXA = ["dinheiro", "pix", "debito", "credito"] as const;

/** Converte o jsonb do banco (números podem vir como texto) para CaixaResumo. */
export function normalizarCaixaResumo(raw: unknown): CaixaResumo {
  const r = obj(raw);
  const rua = obj(r.na_rua);
  return {
    sessao_id: String(r.sessao_id ?? ""),
    status: r.status === "fechada" ? "fechada" : "aberta",
    aberto_em: String(r.aberto_em ?? ""),
    fechado_em: r.fechado_em == null ? null : String(r.fechado_em),
    numero_dia: numOuNulo(r.numero_dia),
    abertura: num(r.abertura),
    dinheiro: mapa(r.dinheiro, ["vendas", "entregas_caixa_anterior", "suprimentos", "fiado_recebido",
      "entradas_outras", "sangrias", "saidas", "estornos"] as const),
    esperado_gaveta: num(r.esperado_gaveta),
    contado: numOuNulo(r.contado),
    diferenca: numOuNulo(r.diferenca),
    na_rua: {
      total: num(rua.total),
      entregas: lista(rua.entregas).map((e) => ({
        venda_id: String(e.venda_id), numero: num(e.numero), entregador: e.entregador == null ? null : String(e.entregador),
        valor: num(e.valor), status: String(e.status ?? ""),
      })),
    },
    por_forma: mapa(r.por_forma, [...FORMAS_CAIXA, "fiado"] as const),
    estornos: mapa(r.estornos, [...FORMAS_CAIXA, "de_outros_caixas"] as const),
    fiado_recebido: mapa(r.fiado_recebido, FORMAS_CAIXA),
    taxa_servico: num(r.taxa_servico),
    taxa_entrega: num(r.taxa_entrega),
    qtd_vendas: num(r.qtd_vendas),
    qtd_cancelamentos: num(r.qtd_cancelamentos),
    qtd_cortesias: num(r.qtd_cortesias),
    comandas_abertas: lista(r.comandas_abertas).map((c) => ({
      venda_id: String(c.venda_id), numero: num(c.numero), mesa_numero: numOuNulo(c.mesa_numero), total: num(c.total),
    })),
    vendas_reabertas: lista(r.vendas_reabertas).map((c) => ({
      venda_id: String(c.venda_id), numero: num(c.numero), tipo: String(c.tipo ?? ""), mesa_numero: numOuNulo(c.mesa_numero),
      total: num(c.total), total_original: numOuNulo(c.total_original),
    })),
  };
}

// TODO(tipos do Lovable): as funções da 0060 e da 0061 entram nos tipos gerados na regeneração.
type FnCaixa = "caixa_resumo" | "caixa_na_rua_anteriores";
type Rpc = { rpc: (fn: FnCaixa, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
async function chamar(fn: FnCaixa, args?: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await (supabase as unknown as Rpc).rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

/** O resumo do caixa (aberto: ao vivo; fechado: o congelado). Erros sobem. */
export async function buscarCaixaResumo(sessaoId: string): Promise<CaixaResumo> {
  return normalizarCaixaResumo(await chamar("caixa_resumo", { _sessao_id: sessaoId }));
}

/** Uma entrega com dinheiro na rua de um caixa já fechado (fechamento de emergência). */
export type EntregaNaRuaAnterior = EntregaNaRua & { sessao_id: string; numero_dia: number | null; fechado_em: string | null };

/** Dinheiro de entrega na rua de caixas anteriores da loja ativa (0061). Só informação. */
export async function buscarNaRuaAnteriores(): Promise<{ total: number; entregas: EntregaNaRuaAnterior[] }> {
  const r = obj(await chamar("caixa_na_rua_anteriores"));
  return {
    total: num(r.total),
    entregas: lista(r.entregas).map((e) => ({
      venda_id: String(e.venda_id), numero: num(e.numero), entregador: e.entregador == null ? null : String(e.entregador),
      valor: num(e.valor), status: String(e.status ?? ""), sessao_id: String(e.sessao_id),
      numero_dia: numOuNulo(e.numero_dia), fechado_em: e.fechado_em == null ? null : String(e.fechado_em),
    })),
  };
}

/** Rótulo de cada forma nas telas e no impresso. */
export const ROTULO_FORMA: Record<FormaCaixa | "fiado", string> = {
  dinheiro: "Dinheiro", pix: "PIX", credito: "Crédito", debito: "Débito", fiado: "Fiado",
};

/**
 * Vendas da sessão por forma (pelas partes do pagamento: a venda dividida entra em cada forma
 * que usou) e o total, que é a soma das formas e bate com a soma das vendas.
 */
export function totaisPorForma(r: CaixaResumo): { formas: Array<{ forma: FormaCaixa | "fiado"; valor: number }>; total: number } {
  const ordem = ["dinheiro", "pix", "credito", "debito", "fiado"] as const;
  const formas = ordem.map((forma) => ({ forma, valor: r.por_forma[forma] }));
  const centavos = formas.reduce((s, f) => s + Math.round(f.valor * 100), 0);
  return { formas, total: centavos / 100 };
}

/**
 * O cartão "Vendas em dinheiro" da tela do caixa: o líquido (vendido em dinheiro − estornos em
 * dinheiro) em destaque, com o vendido e os estornos como detalhe. Só reorganiza os números do
 * caixa_resumo: o saldo esperado e os demais totais não mudam.
 */
export function cartaoVendasDinheiro(r: Pick<CaixaResumo, "dinheiro">): { liquido: number; vendido: number; estornos: number } {
  const c = (n: number) => Math.round(Number(n || 0) * 100);
  const vendido = c(r.dinheiro.vendas), estornos = c(r.dinheiro.estornos);
  return { liquido: (vendido - estornos) / 100, vendido: vendido / 100, estornos: estornos / 100 };
}
