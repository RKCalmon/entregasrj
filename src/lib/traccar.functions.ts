import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MSG_SEM_PERMISSAO } from "./acesso.shared";
import { vinculosDeEntregador } from "./acesso.server";
import { usuarioDoEntregadorDaEntrega } from "./entregas-equipe.server";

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
    // só para entregas da própria loja. O caixa não lê funcionarios: a conta do entregador vem
    // pelo cliente de serviço, depois da conferência e filtrada pela loja.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const entregadorUserId = await usuarioDoEntregadorDaEntrega({ usuario: context.supabase, admin: supabaseAdmin, userId: context.userId }, data.entregaId);
    if (!entregadorUserId) return { estado: "desativado" as const };
    const { sincronizarTraccarUsuario } = await import("./traccar.server");
    return sincronizarTraccarUsuario(entregadorUserId);
  });