import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MSG_SEM_PERMISSAO } from "./acesso.shared";
import { exigirNivel, vinculosDeEntregador } from "./acesso.server";

/** Entregador (nivel_usuario = 'entregador' na loja do cadastro) em alguma loja dele. */
async function exigirEntregador(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (!(await vinculosDeEntregador(supabaseAdmin, userId)).length) throw new Error(MSG_SEM_PERMISSAO);
}

export const estadoTraccar = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await exigirEntregador(context.userId);
  const { data, error } = await context.supabase.from("entregador_traccar").select("enabled,guide_seen,last_contact_at,command_status").eq("user_id", context.userId).maybeSingle();
  if (error) throw new Error("Não foi possível consultar o rastreador.");
  return { enabled: data?.enabled ?? false, guideSeen: data?.guide_seen ?? false, lastContact: data?.last_contact_at ?? null, commandStatus: data?.command_status ?? "nao_configurado", commandsConfigured: !!process.env["FIREBASE_MESSAGING_API_KEY"] };
});
export const configurarTraccar = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ acao: z.enum(["gerar", "desativar", "guia"]) })).handler(async ({ context, data }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "no-store");
    // traccar_configurar confere o mesmo nível no banco; a conferência aqui vem antes do
    // comando de parada, que usa o cliente de serviço.
    await exigirEntregador(context.userId);
    // Stop before revoking the device credential; failure does not prevent rollback.
    if (data.acao === "desativar") {
      const { sincronizarTraccarUsuario } = await import("./traccar.server");
      await sincronizarTraccarUsuario(context.userId, true).catch(() => undefined);
    }
    const { data: resultado, error } = await context.supabase.rpc("traccar_configurar", { _acao: data.acao });
    if (error) throw new Error(error.message);
    return resultado as { identificador: string | null };
  });
export const sincronizarTraccarEntrega = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ entregaId: z.string().uuid() })).handler(async ({ context, data }) => {
    // O entregador DESTA entrega (nivel_usuario na loja da entrega) ou a equipe da loja ativa,
    // só para entregas da própria loja.
    const { data: minha, error: entregadorError } = await context.supabase.rpc("entregador_da_entrega", { _entrega: data.entregaId });
    if (entregadorError) throw new Error("Não foi possível conferir o seu acesso. Tente novamente.");
    const equipe = minha ? null : await exigirNivel(context.supabase, "equipe", context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const consulta = (minha ? supabaseAdmin : context.supabase).from("entregas").select("entregador:funcionarios(user_id)").eq("id", data.entregaId);
    const { data: entrega, error } = await (equipe ? consulta.eq("deposito_id", equipe.depositoId) : consulta).maybeSingle();
    if (error || !entrega) throw new Error("Entrega não encontrada.");
    const func = Array.isArray(entrega.entregador) ? entrega.entregador[0] : entrega.entregador;
    if (!func?.user_id) return { estado: "desativado" as const };
    const { sincronizarTraccarUsuario } = await import("./traccar.server");
    return sincronizarTraccarUsuario(func.user_id);
  });