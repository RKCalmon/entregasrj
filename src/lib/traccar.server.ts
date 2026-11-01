import { comandoTraccar } from "./traccar.shared";

/** Called only after courier ownership or staff delivery access is verified. */
export async function sincronizarTraccarUsuario(userId: string, forcarParada = false) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: dispositivo, error } = await supabaseAdmin.from("entregador_traccar").select("enabled,notification_token").eq("user_id", userId).maybeSingle();
  if (error) return { estado: "falha" as const };
  if (!dispositivo?.enabled) return { estado: "desativado" as const };
  const { data: cliente, error: roleError } = await supabaseAdmin.rpc("has_role", { _user_id: userId, _role: "cliente" });
  const { data: funcs, error: funcError } = await supabaseAdmin.from("funcionarios").select("id,deposito_id,cargos!inner(nome)").eq("user_id", userId).eq("ativo", true).ilike("cargos.nome", "entregador");
  if (roleError || funcError || cliente || !funcs?.length) return { estado: "falha" as const };
  const { count, error: countError } = await supabaseAdmin.from("entregas").select("id", { count: "exact", head: true }).in("entregador_id", funcs.map(f => f.id)).eq("status", "em_rota");
  if (countError) return { estado: "falha" as const };
  const comando = forcarParada ? "positionStop" : comandoTraccar(count ?? 0);
  const key = process.env["FIREBASE_MESSAGING_API_KEY"];
  const gatewayKey = process.env["LOVABLE_API_KEY"];
  let estado: "enviado" | "aguardando_celular" | "nao_configurado" | "falha" = "nao_configurado";
  if (!dispositivo.notification_token) estado = "aguardando_celular";
  else if (key && gatewayKey) {
    try {
      const response = await fetch("https://connector-gateway.lovable.dev/firebase_messaging/v1/projects/_/messages:send", {
        method: "POST", signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${gatewayKey}`, "X-Connection-Api-Key": key, "Content-Type": "application/json" },
        body: JSON.stringify({ message: { token: dispositivo.notification_token, data: { command: comando }, android: { priority: "high", ttl: "30s", collapse_key: "entregas-gps" }, apns: { headers: { "apns-push-type": "background", "apns-priority": "5", "apns-collapse-id": "entregas-gps" }, payload: { aps: { "content-available": 1 } } } } }),
      });
      estado = response.ok ? "enviado" : "falha";
      if (!response.ok) {
        // Never log provider bodies: they can include a registration token.
        const body = await response.text();
        let detalhe: { error?: { status?: string; details?: { errorCode?: string }[] }; type?: string } = {};
        try { detalhe = JSON.parse(body); } catch { /* Never log untrusted provider text or device tokens. */ }
        console.error("Comando Traccar recusado", response.status, detalhe.type ?? detalhe.error?.status ?? "erro_provedor", detalhe.error?.details?.map(d => d.errorCode).filter(Boolean).join(',') ?? '');
        if (body.includes("UNREGISTERED")) await supabaseAdmin.from("entregador_traccar").update({ notification_token: null }).eq("user_id", userId);
      }
    } catch { estado = "falha"; }
  }
  await supabaseAdmin.from("entregador_traccar").update({ command_status: `${comando}:${estado}`, updated_at: new Date().toISOString() }).eq("user_id", userId);
  const primeiro = funcs[0];
  if (primeiro) await supabaseAdmin.rpc("registrar_auditoria", { _deposito_id: primeiro.deposito_id, _user_id: userId, _acao: "update", _entidade: "entregador_traccar", _descricao: `Comando GPS ${comando}: ${estado}`, _registro_id: userId });
  return { estado, comando };
}