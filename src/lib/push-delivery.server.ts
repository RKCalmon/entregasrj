import { VAPID_PUBLIC_KEY } from "./push.shared";

export async function enviarAviso(userId: string, mensagem: { title: string; body: string; url: string; tag: string; icon?: string; ttl?: number; actions?: { action: string; title: string }[] }, privateKey: string | undefined) {
  if (!privateKey) throw new Error("Os avisos do celular não estão configurados.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { buildPushPayload } = await import("@block65/webcrypto-web-push");
  const { data: subs, error } = await supabaseAdmin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", userId);
  if (error) throw error;
  let enviados = 0;
  for (const s of subs ?? []) {
    try {
      const payload = await buildPushPayload(
        { data: JSON.stringify(mensagem), options: { ttl: mensagem.ttl ?? 3600, urgency: "high" } },
        { endpoint: s.endpoint, expirationTime: null, keys: { p256dh: s.p256dh, auth: s.auth } },
        { subject: "mailto:contato@entregas.net.br", publicKey: VAPID_PUBLIC_KEY, privateKey },
      );
      const res = await fetch(s.endpoint, payload);
      if (res.status === 404 || res.status === 410) await supabaseAdmin.from("push_subscriptions").delete().eq("id", s.id);
      else if (res.ok) enviados++;
      else console.error("Aviso de entrega falhou", res.status, await res.text());
    } catch (e) { console.error("Falha ao enviar aviso de entrega", e); }
  }
  return { enviados };
}