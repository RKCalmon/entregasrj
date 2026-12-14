import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { VAPID_PUBLIC_KEY } from "./push.shared";
import { trackingUrl } from "./tracking.shared";
import { avisoDeNovaEntrega, entregaParaAvisoDeStatus } from "./entregas-equipe.server";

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
    // Dispara o aviso: o entregador DESTA entrega (em qualquer loja dele) ou a equipe da loja
    // ativa, só para entregas da própria loja. A leitura vai pelo cliente de serviço depois da
    // conferência: o caixa não lê funcionarios e o nome do entregador sumiria do aviso.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const lido = await entregaParaAvisoDeStatus({ usuario: context.supabase, admin: supabaseAdmin, userId: context.userId }, data.entregaId);
    if (!lido || !TITULOS[lido.status]) return { enviados: 0 };
    const { venda, cliente: cli } = lido;

    const { destinatarioCliente } = await import('./push-recipient.server');
    const destinatario = await destinatarioCliente(supabaseAdmin, cli);
    if (!destinatario) return { enviados: 0 };
    const { data: subs } = await supabaseAdmin
      .from("push_subscriptions").select("id, endpoint, p256dh, auth")
      .eq("user_id", destinatario);
    if (!subs?.length) return { enviados: 0 };

    const n = venda.numero;
    const corpo: Record<string, string> = {
      recebido: `Seu pedido #${n} foi recebido.`,
      preparando: `Seu pedido #${n} está sendo preparado.`,
      em_rota: `Seu pedido #${n} saiu para a entrega${lido.entregadorNome ? ` com ${lido.entregadorNome}` : ""}.`,
      entregue: `Seu pedido #${n} foi entregue. Obrigado!`,
      cancelada: `Seu pedido #${n} foi cancelado.`,
    };

    const { buildPushPayload } = await import("@block65/webcrypto-web-push");
    const vapid = {
      subject: "mailto:contato@entregas.net.br",
      publicKey: VAPID_PUBLIC_KEY,
      privateKey: process.env['VAPID_PRIVATE_KEY']!,
    };
    const rastreio = lido.rastreio;
    const link = lido.status === "em_rota" && rastreio?.ativo && Date.parse(rastreio.expira_em) > Date.now() ? trackingUrl(rastreio.token) : null;
    const msg = JSON.stringify({ title: TITULOS[lido.status], body: corpo[lido.status], tag: `entrega-${data.entregaId}`, url: link ?? "/portal/pedidos", actions: link ? [{ action: "acompanhar", title: "Acompanhe sua entrega" }] : [] });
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

/** Assignment alerts target the employee's existing login, never a client-supplied recipient. */
export const notificarEntregador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ entregaId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    // Só a equipe da loja ativa avisa o entregador, e só de entregas da própria loja. O caixa
    // não lê funcionarios: o cadastro do entregador vem pelo cliente de serviço (filtrado pela loja).
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const aviso = await avisoDeNovaEntrega({ usuario: context.supabase, admin: supabaseAdmin, userId: context.userId }, data.entregaId);
    if (!aviso.enviar) return { enviados: 0, semAcesso: aviso.semAcesso };
    const { enviarAviso } = await import("./push-delivery.server");
    return { ...await enviarAviso(aviso.entregadorUserId, { title: `${aviso.nomeLoja || "Nova entrega"} — nova entrega para você`, body: `O pedido #${aviso.numero ?? ""} foi atribuído a você. Aceita fazer a entrega?`, icon: aviso.logo ?? undefined, url: "/portal/entregas", tag: `nova-entrega-${aviso.entregaId}`, ttl: 30 }, process.env["VAPID_PRIVATE_KEY"]), semAcesso: false };
  });
