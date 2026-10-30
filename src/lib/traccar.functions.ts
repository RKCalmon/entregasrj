import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const estadoTraccar = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data, error } = await context.supabase.from("entregador_traccar").select("enabled,guide_seen,last_contact_at,command_status").eq("user_id", context.userId).maybeSingle();
  if (error) throw new Error("Não foi possível consultar o rastreador.");
  return { enabled: data?.enabled ?? false, guideSeen: data?.guide_seen ?? false, lastContact: data?.last_contact_at ?? null, commandStatus: data?.command_status ?? "nao_configurado", commandsConfigured: !!process.env["FIREBASE_MESSAGING_API_KEY"] };
});
export const configurarTraccar = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ acao: z.enum(["gerar", "desativar", "guia"]) })).handler(async ({ context, data }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "no-store");
    // Stop before revoking the device credential; failure does not prevent rollback.
    if (data.acao === "desativar") {
      const { data: ehEntregador, error } = await context.supabase.rpc("traccar_configurar", { _acao: "guia" });
      if (error || !ehEntregador) throw new Error("Acesso exclusivo do entregador.");
      const { sincronizarTraccarUsuario } = await import("./traccar.server");
      await sincronizarTraccarUsuario(context.userId, true).catch(() => undefined);
    }
    const { data: resultado, error } = await context.supabase.rpc("traccar_configurar", { _acao: data.acao });
    if (error) throw new Error(error.message);
    return resultado as { identificador: string | null };
  });
export const sincronizarTraccarEntrega = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ entregaId: z.string().uuid() })).handler(async ({ context, data }) => {
    const { data: cliente, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "cliente" });
    if (roleError || cliente) throw new Error("Acesso não autorizado.");
    const { data: minha } = await context.supabase.rpc("entregador_da_entrega", { _entrega: data.entregaId });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const leitor = minha ? supabaseAdmin : context.supabase;
    const { data: entrega, error } = await leitor.from("entregas").select("entregador:funcionarios(user_id)").eq("id", data.entregaId).maybeSingle();
    if (error || !entrega) throw new Error("Entrega não encontrada.");
    const func = Array.isArray(entrega.entregador) ? entrega.entregador[0] : entrega.entregador;
    if (!func?.user_id) return { estado: "desativado" as const };
    const { sincronizarTraccarUsuario } = await import("./traccar.server");
    return sincronizarTraccarUsuario(func.user_id);
  });