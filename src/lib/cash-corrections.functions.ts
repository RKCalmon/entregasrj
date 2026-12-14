import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { correctionTargetSchema, saleCorrectionSchema, movementCorrectionSchema } from "./cash-correction-rules";
import { exigirNivel } from "./acesso.server";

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
    // Verify the supervisor through Auth, on a separate non-persistent client. Never replace the operator session.
    // O e-mail de acesso do responsável vem pelo cliente de serviço: a equipe não lê perfis de
    // outras pessoas (0051). Só depois de conferir que ele é responsável desta loja, acima.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: profile } = await supabaseAdmin.from("profiles").select("email").eq("id", data.responsavelId).maybeSingle();
    if (!profile?.email) throw new Error("O responsável não possui acesso cadastrado.");
    const { createClient } = await import("@supabase/supabase-js");
    const url = process.env["SUPABASE_URL"];
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
    if (!url || !key) throw new Error("Não foi possível verificar a senha neste momento.");
    const authClient = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
      headers.set("apikey", key);
      return fetch(input, { ...init, headers });
    } } });
    const { data: auth, error: authError } = await authClient.auth.signInWithPassword({ email: profile.email, password: data.senha });
    if (authError || auth.user?.id !== data.responsavelId) throw new Error("Senha incorreta ou acesso indisponível. Confira a senha do responsável.");
    await authClient.auth.signOut({ scope: "local" });
    const { data: version, error: versionError } = await supabaseAdmin.rpc("caixa_registro_versao", { _tipo: data.kind, _id: data.id, _deposito_id: depositoId });
    if (versionError || !version) throw new Error("Registro não encontrado neste estabelecimento.");
    const token = crypto.randomUUID() + crypto.randomUUID();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const tokenHash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
    const { error } = await supabaseAdmin.from("caixa_autorizacoes").insert({ token_hash: tokenHash, operador_id: context.userId, responsavel_id: data.responsavelId, deposito_id: depositoId, registro_id: data.id, tipo: data.kind, acao: data.action, versao: version });
    if (error) throw new Error("Não foi possível registrar a autorização.");
    const table = data.kind === "venda" ? "vendas" : "caixa_movimentos";
    const selection = data.kind === "venda" ? "*, itens:venda_itens(*)" : "*";
    const { data: registro, error: readError } = await context.supabase.from(table).select(selection).eq("id", data.id).eq("deposito_id", depositoId).maybeSingle();
    if (readError || !registro) throw new Error("Registro não encontrado neste estabelecimento.");
    return { token, registro: registro as any };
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
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data.token));
    const tokenHash = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.rpc("caixa_corrigir_autorizado", { _token_hash: tokenHash, _operador_id: context.userId, _deposito_id: depositoId, _dados: data.dados, _motivo: data.motivo });
    if (error) {
      const safe = /autoriz|estabelecimento|registro|responsável|motivo|Venda|venda|caixa|Produto|produto|Cliente|cliente|Forma|forma|Quantidade|quantidade|Valores|valores|Movimento|movimento|Recebimento|recebimento|fiado|NFC-e/.test(error.message);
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