import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { VAPID_PUBLIC_KEY } from "./push.shared";
import { trackingUrl } from "./tracking.shared";
import { STATUS_AGUARDANDO_ENTREGA } from './entrega-avisos.shared';
import { exigirNivel } from "./acesso.server";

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
    // Dispara o aviso: o entregador DESTA entrega (nivel_usuario na loja da entrega, em qualquer
    // loja dele) ou a equipe da loja ativa, só para entregas da própria loja.
    const { data: ehEntregador, error: entregadorError } = await context.supabase.rpc("entregador_da_entrega", { _entrega: data.entregaId });
    if (entregadorError) throw new Error("Não foi possível conferir o seu acesso. Tente novamente.");
    const equipe = ehEntregador ? null : await exigirNivel(context.supabase, "equipe", context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // O entregador da entrega pode estar em outro estabelecimento que não o selecionado.
    const leitor = ehEntregador ? supabaseAdmin : context.supabase;
    const consulta = leitor
      .from("entregas")
      .select("status, deposito_id, venda:vendas(numero, cliente_id), entregador:funcionarios(nome), rastreio:entrega_rastreios(token,ativo,expira_em)")
      .eq("id", data.entregaId);
    const { data: ent } = await (equipe ? consulta.eq("deposito_id", equipe.depositoId) : consulta).maybeSingle();
    const venda: any = Array.isArray((ent as any)?.venda) ? (ent as any).venda[0] : (ent as any)?.venda;
    if (!ent || !venda?.cliente_id || !TITULOS[ent.status]) return { enviados: 0 };

    const { data: cli, error: clienteError } = await leitor
      .from("clientes").select("id,deposito_id,cpf,telefone,whatsapp,portal_usuario_id").eq("id", venda.cliente_id).eq("deposito_id", ent.deposito_id).maybeSingle();
    if (clienteError) throw new Error("Não foi possível localizar o cliente para enviar o aviso.");
    if (!cli) return { enviados: 0 };

    const { destinatarioCliente } = await import('./push-recipient.server');
    const destinatario = await destinatarioCliente(supabaseAdmin, cli);
    if (!destinatario) return { enviados: 0 };
    const { data: subs } = await supabaseAdmin
      .from("push_subscriptions").select("id, endpoint, p256dh, auth")
      .eq("user_id", destinatario);
    if (!subs?.length) return { enviados: 0 };

    const entregador: any = Array.isArray((ent as any).entregador) ? (ent as any).entregador[0] : (ent as any).entregador;
    const n = venda.numero;
    const corpo: Record<string, string> = {
      recebido: `Seu pedido #${n} foi recebido.`,
      preparando: `Seu pedido #${n} está sendo preparado.`,
      em_rota: `Seu pedido #${n} saiu para a entrega${entregador?.nome ? ` com ${entregador.nome}` : ""}.`,
      entregue: `Seu pedido #${n} foi entregue. Obrigado!`,
      cancelada: `Seu pedido #${n} foi cancelado.`,
    };

    const { buildPushPayload } = await import("@block65/webcrypto-web-push");
    const vapid = {
      subject: "mailto:contato@entregas.net.br",
      publicKey: VAPID_PUBLIC_KEY,
      privateKey: process.env['VAPID_PRIVATE_KEY']!,
    };
    const rastreio = Array.isArray(ent.rastreio) ? ent.rastreio[0] : ent.rastreio;
    const link = ent.status === "em_rota" && rastreio?.ativo && Date.parse(rastreio.expira_em) > Date.now() ? trackingUrl(rastreio.token) : null;
    const msg = JSON.stringify({ title: TITULOS[ent.status], body: corpo[ent.status], tag: `entrega-${data.entregaId}`, url: link ?? "/portal/pedidos", actions: link ? [{ action: "acompanhar", title: "Acompanhe sua entrega" }] : [] });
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
    // Só a equipe da loja ativa avisa o entregador, e só de entregas da própria loja.
    const { depositoId } = await exigirNivel(context.supabase, "equipe", context.userId);
    const { data: ent, error } = await context.supabase.from("entregas").select("id,status,aceite,deposito_id,entregador:funcionarios(user_id,ativo),venda:vendas(numero,status)").eq("id", data.entregaId).eq("deposito_id", depositoId).maybeSingle();
    if (error || !ent) throw new Error("Entrega não encontrada neste estabelecimento.");
    const entregador = Array.isArray(ent.entregador) ? ent.entregador[0] : ent.entregador;
    const venda = Array.isArray(ent.venda) ? ent.venda[0] : ent.venda;
    if (ent.aceite !== 'pendente' || !STATUS_AGUARDANDO_ENTREGA.includes(ent.status) || venda?.status !== 'finalizada') return { enviados: 0, semAcesso: false };
    if (!entregador?.user_id || !entregador.ativo) return { enviados: 0, semAcesso: true };
    const { enviarAviso } = await import("./push-delivery.server");
    const { data: cfg } = await context.supabase.from("empresa_config").select("nome_fantasia,logo_url").eq("deposito_id", ent.deposito_id).maybeSingle();
    return { ...await enviarAviso(entregador.user_id, { title: `${cfg?.nome_fantasia?.trim() || "Nova entrega"} — nova entrega para você`, body: `O pedido #${venda?.numero ?? ""} foi atribuído a você. Aceita fazer a entrega?`, icon: cfg?.logo_url ?? undefined, url: "/portal/entregas", tag: `nova-entrega-${ent.id}`, ttl: 30 }, process.env["VAPID_PRIVATE_KEY"]), semAcesso: false };
  });
