import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { correctionTargetSchema, saleCorrectionSchema, movementCorrectionSchema } from "./cash-correction-rules";
import { exigirNivel } from "./acesso.server";
import { autorizacaoOperacaoBaseSchema, validarCombinacaoOperacao } from "./autorizacao.shared";
import { gravarAutorizacao, hashDoToken, verificarSenhaResponsavel } from "./autorizacao.server";

/** Só a equipe da loja ativa opera correções; tudo fica limitado a essa loja. */
async function operatorDepot(client: Parameters<typeof exigirNivel>[0], userId: string) {
  const { depositoId } = await exigirNivel(client, "equipe", userId);
  const { data: responsaveis, error: listError } = await client.rpc("caixa_responsaveis", { _deposito_id: depositoId });
  if (listError) throw new Error("Não foi possível consultar os responsáveis.");
  return { depositoId, responsaveis: (responsaveis ?? []) as Array<{ id: string; nome: string; cargo: string }> };
}
export const listCashApprovers = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  return (await operatorDepot(context.supabase, context.userId)).responsaveis;
});
export const authorizeCashCorrection = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(correctionTargetSchema.extend({ responsavelId: z.string().uuid(), senha: z.string().min(1).max(256) }))
  .handler(async ({ data, context }) => {
    const { depositoId, responsaveis } = await operatorDepot(context.supabase, context.userId);
    if (!responsaveis.some((r) => r.id === data.responsavelId)) throw new Error("O responsável não tem permissão neste estabelecimento.");
    // A senha é conferida num cliente à parte; a sessão do operador nunca é trocada.
    await verificarSenhaResponsavel(data.responsavelId, data.senha);
    const token = await gravarAutorizacao({ operadorId: context.userId, responsavelId: data.responsavelId, depositoId, tipo: data.kind, registroId: data.id, acao: data.action, motivos: [] });
    const table = data.kind === "venda" ? "vendas" : "caixa_movimentos";
    const selection = data.kind === "venda" ? "*, itens:venda_itens(*)" : "*";
    const { data: registro, error: readError } = await context.supabase.from(table).select(selection).eq("id", data.id).eq("deposito_id", depositoId).maybeSingle();
    if (readError || !registro) throw new Error("Registro não encontrado neste estabelecimento.");
    return { token, registro: registro as any };
  });
/**
 * Código do gerente para finalizar, cancelar ou fechar (motivos do autorizacao.shared). O
 * responsável tem de estar em caixa_responsaveis da loja ativa; o código vale uma vez, só para
 * este operador, este registro, esta ação, estes motivos e estes valores (desconto e taxa de
 * entrega), e é consumido pela função do banco.
 */
export const autorizarOperacao = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(autorizacaoOperacaoBaseSchema.extend({ responsavelId: z.string().uuid(), senha: z.string().min(1).max(256) }).superRefine(validarCombinacaoOperacao))
  .handler(async ({ data, context }) => {
    const { depositoId, responsaveis } = await operatorDepot(context.supabase, context.userId);
    if (!responsaveis.some((r) => r.id === data.responsavelId)) throw new Error("O responsável não tem permissão neste estabelecimento.");
    await verificarSenhaResponsavel(data.responsavelId, data.senha);
    const token = await gravarAutorizacao({ operadorId: context.userId, responsavelId: data.responsavelId, depositoId, tipo: data.kind, registroId: data.id, acao: data.action, motivos: data.motivos, valores: data.valores });
    return { token };
  });
// "Voltar" no cupom reabre a venda direto, sem autorização do responsável (decisão do usuário):
// a função no banco só exige estabelecimento ativo, caixa aberto, sem NFC-e ativa e sem entrega concluída.
export const reabrirVendaDireto = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ vendaId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await exigirNivel(context.supabase, "equipe", context.userId);
    const { error: rpcError } = await context.supabase.rpc("venda_reabrir_direto", { _venda: data.vendaId });
    // As mensagens da função são sempre em português e seguras para exibir.
    if (rpcError) throw new Error(rpcError.message);
    return { ok: true };
  });
export const applyCashCorrection = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ token: z.string().min(64).max(100), motivo: z.string().trim().min(3).max(1000), dados: z.union([saleCorrectionSchema, movementCorrectionSchema, z.null()]) }))
  .handler(async ({ data, context }) => {
    const { depositoId } = await operatorDepot(context.supabase, context.userId);
    const tokenHash = await hashDoToken(data.token);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.rpc("caixa_corrigir_autorizado", { _token_hash: tokenHash, _operador_id: context.userId, _deposito_id: depositoId, _dados: data.dados, _motivo: data.motivo });
    if (error) {
      const safe = /autoriz|estabelecimento|registro|responsável|motivo|Venda|venda|caixa|Produto|produto|Cliente|cliente|Forma|forma|Quantidade|quantidade|Valores|valores|Movimento|movimento|Recebimento|recebimento|fiado|NFC-e|pagamento|desconto|Taxa|taxa|item|estorn|entrega/.test(error.message);
      throw new Error(safe ? error.message : "Não foi possível aplicar a correção. Nenhum registro foi alterado.");
    }
    try {
      await supabaseAdmin.rpc("registrar_auditoria", {
        _deposito_id: depositoId,
        _user_id: context.userId,
        _acao: "correcao_caixa",
        _entidade: "caixa_movimentos",
        _descricao: `Correção autorizada no caixa aplicada. Motivo: ${data.motivo}`,
        _registro_id: undefined,
        _valor: undefined,
        _detalhes: { motivo: data.motivo, dados: data.dados },
      });
    } catch {
      // Auditoria nunca deve impedir a operação principal.
    }
    return { ok: true };
  });