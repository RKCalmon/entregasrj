import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { VAPID_PUBLIC_KEY } from "./push.shared";

const TITULOS: Record<string, string> = {
  recebido: "Pedido recebido",
  preparando: "Pedido sendo preparado",
  em_rota: "Saiu para entrega",
  entregue: "Pedido entregue",
  cancelada: "Pedido cancelado",
};

/** Envia aviso no celular do cliente quando a equipe muda o status da entrega. */
export const notificarStatusEntrega = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ entregaId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    // Só quem enxerga a entrega (equipe do depósito, pela RLS) pode disparar o aviso.
    const { data: ent } = await context.supabase
      .from("entregas")
      .select("status, venda:vendas(numero, cliente_id), entregador:funcionarios(nome)")
      .eq("id", data.entregaId)
      .maybeSingle();
    const venda: any = Array.isArray((ent as any)?.venda) ? (ent as any).venda[0] : (ent as any)?.venda;
    if (!ent || !venda?.cliente_id || !TITULOS[ent.status]) return { enviados: 0 };

    const { data: cli } = await context.supabase
      .from("clientes").select("portal_usuario_id").eq("id", venda.cliente_id).maybeSingle();
    if (!cli?.portal_usuario_id) return { enviados: 0 };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: subs } = await supabaseAdmin
      .from("push_subscriptions").select("id, endpoint, p256dh, auth")
      .eq("user_id", cli.portal_usuario_id);
    if (!subs?.length) return { enviados: 0 };

    const entregador: any = Array.isArray((ent as any).entregador) ? (ent as any).entregador[0] : (ent as any).entregador;
    const n = venda.numero;
    const corpo: Record<string, string> = {
      recebido: `Seu pedido #${n} foi recebido pelo depósito.`,
      preparando: `Seu pedido #${n} está sendo preparado.`,
      em_rota: `Seu pedido #${n} saiu para a entrega${entregador?.nome ? ` com ${entregador.nome}` : ""}.`,
      entregue: `Seu pedido #${n} foi entregue. Obrigado!`,
      cancelada: `Seu pedido #${n} foi cancelado.`,
    };

    const { buildPushPayload } = await import("@block65/webcrypto-web-push");
    const vapid = {
      subject: "mailto:contato@entregas.net.br",
      publicKey: VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY!,
    };
    const msg = JSON.stringify({ title: TITULOS[ent.status], body: corpo[ent.status], tag: `pedido-${n}`, url: "/portal/pedidos" });
    let enviados = 0;
    for (const s of subs) {
      try {
        const payload = await buildPushPayload(
          { data: msg, options: { ttl: 3600, urgency: "high" } as any },
          { endpoint: s.endpoint, expirationTime: null, keys: { p256dh: s.p256dh, auth: s.auth } },
          vapid,
        );
        const res = await fetch(s.endpoint, payload as any);
        if (res.status === 404 || res.status === 410) {
          await supabaseAdmin.from("push_subscriptions").delete().eq("id", s.id);
        } else if (res.ok) enviados++;
        else console.error("push falhou", res.status, await res.text());
      } catch (e) {
        console.error("push erro", e);
      }
    }
    return { enviados };
  });
