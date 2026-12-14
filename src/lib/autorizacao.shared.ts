import { z } from "zod";

/** Motivos que pedem o código do gerente. Os mesmos da lista fechada em caixa_autorizacoes (0057). */
export const MOTIVOS_AUTORIZACAO = [
  "desconto_acima_limite",
  "taxa_entrega_reduzida",
  "fiado_acima_limite",
  "cancelamento",
  "fechamento_entrega_na_rua",
  "total_menor_que_original",
] as const;
export type MotivoAutorizacao = (typeof MOTIVOS_AUTORIZACAO)[number];

/** Rótulos mostrados na tela; são os mesmos da mensagem de autorizacao_consumir no banco. */
export const ROTULO_MOTIVO: Record<MotivoAutorizacao, string> = {
  desconto_acima_limite: "Desconto acima do limite",
  taxa_entrega_reduzida: "Taxa de entrega reduzida",
  fiado_acima_limite: "Fiado acima do limite",
  cancelamento: "Cancelamento de venda finalizada",
  fechamento_entrega_na_rua: "Fechamento com entrega na rua",
  total_menor_que_original: "Total menor que o da venda original",
};

/**
 * Valores que o gerente autoriza junto com os motivos: finalizar_venda recusa um desconto maior,
 * uma taxa de entrega menor, um saldo devedor do fiado (depois da venda) maior ou, na venda
 * reaberta, um total menor (total_minimo) que estes (0059).
 */
export const valoresAutorizadosSchema = z.object({
  desconto: z.number().finite().min(0).optional(),
  taxa_entrega: z.number().finite().min(0).optional(),
  fiado: z.number().finite().min(0).optional(),
  total_minimo: z.number().finite().min(0).optional(),
}).strict();

/** Motivos que o gerente (ou diretor, ou Master) aprova na própria venda: o banco ainda os devolve
 *  para ele, mas autorizacao_consumir aprova e audita sem código. Os de desconto e taxa já não voltam. */
const MOTIVOS_DO_PROPRIO_GERENTE: readonly MotivoAutorizacao[] = ["fiado_acima_limite", "total_menor_que_original"];

/** O gerente finaliza sem o diálogo do código quando todos os motivos são da aprovação própria. */
export function gerenteAprovaSemCodigo(motivos: readonly MotivoAutorizacao[], souGerente: boolean): boolean {
  return souGerente && motivos.every((m) => MOTIVOS_DO_PROPRIO_GERENTE.includes(m));
}

const reais = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** "Total menor que o da venda original (R$ X → R$ Y)": o total da última finalização e o novo. */
export function rotuloTotalMenor(original: number, novo: number): string {
  return `${ROTULO_MOTIVO.total_menor_que_original} (${reais(original)} → ${reais(novo)})`;
}
export type ValoresAutorizados = z.infer<typeof valoresAutorizadosSchema>;

/** Campos da operação autorizada, sem a regra de combinação (o zod 3 não estende um schema refinado). */
export const autorizacaoOperacaoBaseSchema = z.object({
  kind: z.enum(["venda", "sessao"]),
  id: z.string().uuid(),
  action: z.enum(["finalizar", "cancelar", "fechar"]),
  motivos: z.array(z.enum(MOTIVOS_AUTORIZACAO)).min(1),
  valores: valoresAutorizadosSchema.optional(),
});

/** Só venda+finalizar, venda+cancelar e sessao+fechar. */
export function validarCombinacaoOperacao(alvo: { kind: "venda" | "sessao"; action: "finalizar" | "cancelar" | "fechar" }, ctx: z.RefinementCtx) {
  const valida = alvo.kind === "venda" ? alvo.action === "finalizar" || alvo.action === "cancelar" : alvo.action === "fechar";
  if (!valida) ctx.addIssue({ code: "custom", path: ["action"], message: "Operação inválida para autorização." });
}

export const autorizacaoOperacaoSchema = autorizacaoOperacaoBaseSchema.superRefine(validarCombinacaoOperacao);
export type AutorizacaoOperacao = z.infer<typeof autorizacaoOperacaoSchema>;
