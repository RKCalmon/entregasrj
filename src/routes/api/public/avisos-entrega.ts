import { createFileRoute } from '@tanstack/react-router';
import { avisoEntregaSchema, aguardaAceite } from '@/lib/entrega-avisos.shared';

export const Route = createFileRoute('/api/public/avisos-entrega')({ server: { handlers: {
  POST: async ({ request }) => {
    const headers = { 'Cache-Control': 'no-store' };
    const token = request.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!token) return new Response('Unauthorized', { status: 401, headers });
    const raw = await request.text();
    if (raw.length > 1024) return new Response('Invalid input', { status: 400, headers });
    let json: unknown;
    try { json = JSON.parse(raw); } catch { return new Response('Invalid input', { status: 400, headers }); }
    const parsed = avisoEntregaSchema.safeParse(json);
    if (!parsed.success) return new Response('Invalid input', { status: 400, headers });
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), b => b.toString(16).padStart(2, '0')).join('');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: authorized, error } = await supabaseAdmin.rpc('entrega_aviso_consumir', { _entrega: parsed.data.entregaId, _geracao: parsed.data.geracao, _hash: hash });
    if (error) return new Response('Unavailable', { status: 503, headers });
    if (!authorized) return new Response('Unauthorized', { status: 401, headers });
    try {
      const { data: queue, error: queueError } = await supabaseAdmin.from('entrega_avisos_pendentes').select('entregador_id,geracao').eq('entrega_id', parsed.data.entregaId).maybeSingle();
      if (queueError) throw queueError;
      const { data: ent, error: lookupError } = await supabaseAdmin.from('entregas').select('id,aceite,status,entregador_id,deposito_id,entregador:funcionarios(user_id,ativo),venda:vendas(numero,status)').eq('id', parsed.data.entregaId).maybeSingle();
      if (lookupError) throw lookupError;
      if (!queue || queue.geracao !== parsed.data.geracao || !ent || !aguardaAceite(ent, queue.entregador_id)) return new Response('ok', { headers });
      const entregador = Array.isArray(ent.entregador) ? ent.entregador[0] : ent.entregador;
      const venda = Array.isArray(ent.venda) ? ent.venda[0] : ent.venda;
      if (!entregador?.ativo || !entregador.user_id || venda?.status !== 'finalizada') return new Response('ok', { headers });
      const { data: cfg, error: configError } = await supabaseAdmin.from('empresa_config').select('nome_fantasia,logo_url').eq('deposito_id', ent.deposito_id).maybeSingle();
      if (configError) throw configError;
      const { enviarAviso } = await import('@/lib/push-delivery.server');
      await enviarAviso(entregador.user_id, { title: `${cfg?.nome_fantasia?.trim() || 'Nova entrega'} — nova entrega para você`, body: `O pedido #${venda.numero} aguarda sua resposta. Aceita fazer a entrega?`, icon: cfg?.logo_url ?? undefined, url: '/portal/entregas', tag: `nova-entrega-${ent.id}`, ttl: 30 }, process.env['VAPID_PRIVATE_KEY']);
      return new Response('ok', { headers });
    } catch (error) {
      console.error('Falha no reenvio do aviso de aceite', error);
      return new Response('Unavailable', { status: 503, headers });
    }
  },
} } });