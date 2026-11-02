import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { gpsSchema, trackingTokenSchema, type TrackingView } from "./tracking.shared";
import { STATUS_ENTREGAS_ATIVAS, STATUS_HISTORICO_ENTREGAS } from "./entregador.shared";

const entregaSchema = z.object({ entregaId: z.string().uuid() });

export const consultarRastreio = createServerFn({ method: "POST" })
  .inputValidator(z.object({ token: trackingTokenSchema }))
  .handler(async ({ data }): Promise<TrackingView> => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "no-store");
    const { createClient } = await import("@supabase/supabase-js");
    const url = process.env["SUPABASE_URL"];
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
    if (!url || !key) throw new Error("Não foi possível consultar o rastreamento.");
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      } },
    });
    const { data: rastreio, error } = await client.rpc("rastreio_publico", { _token: data.token });
    if (error) { console.error("Consulta rastreio", error); throw new Error("Não foi possível consultar o rastreamento."); }
    return rastreio as TrackingView;
  });

type MinhaEntrega = { id: string; status: string; destinatario: string | null; telefone: string | null; logradouro: string | null; numero: string | null; complemento: string | null; bairro: string | null; cidade: string | null; uf: string | null; referencia: string | null; entregue_em: string | null; created_at: string; aceite: string | null; deposito_id: string; deposito_nome: string | null; venda: { numero: number } | null };
/** Entregas do entregador em todos os estabelecimentos em que ele trabalha. */
export const listarMinhasEntregas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ historico: z.boolean().default(false) }))
  .handler(async ({ context, data: filtro }) => {
    const { data, error } = await context.supabase.rpc("entregador_minhas_entregas" as any, { _historico: filtro.historico });
    if (error) throw new Error("Não foi possível carregar suas entregas.");
    return ((data ?? []) as unknown) as MinhaEntrega[];
  });

/** Visão da equipe (Master/Diretor/Gerente/Caixa): entregas concluídas do
 * estabelecimento com o nome do entregador e a taxa de cada venda, para o
 * acompanhamento por entregador e por data. */
export const listarEntregasEquipe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ depositoId: z.string().uuid() }))
  .handler(async ({ context, data: filtro }) => {
    const { data: clienteRole } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "cliente" });
    const { data: funcs } = await context.supabase.from("funcionarios")
      .select("id,cargos(nome)").eq("user_id", context.userId).eq("deposito_id", filtro.depositoId).eq("ativo", true);
    const cargos = (funcs ?? []).map(f => String((Array.isArray(f.cargos) ? f.cargos[0] : f.cargos)?.nome ?? "").toLowerCase());
    const soEntregador = cargos.length > 0 && cargos.every(c => c.includes("entregador"));
    if (clienteRole || soEntregador) throw new Error("Você não tem permissão para ver as entregas da equipe.");
    const { data, error } = await context.supabase.from("entregas")
      .select("id,status,destinatario,entregue_em,created_at,entregador:funcionarios!entregas_entregador_id_fkey(nome),venda:vendas(numero,taxa_entrega)")
      .eq("deposito_id", filtro.depositoId).in("status", STATUS_HISTORICO_ENTREGAS)
      .order("entregue_em", { ascending: false });
    if (error) throw new Error("Não foi possível carregar as entregas da equipe.");
    return data ?? [];
  });

/** Entregas em rota do estabelecimento com o link de rastreamento ativo, para a
 * equipe acompanhar o entregador no mapa. */
export const listarEntregasEmRotaEquipe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ depositoId: z.string().uuid() }))
  .handler(async ({ context, data: filtro }) => {
    const { data: clienteRole } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "cliente" });
    const { data: funcs } = await context.supabase.from("funcionarios")
      .select("id,cargos(nome)").eq("user_id", context.userId).eq("deposito_id", filtro.depositoId).eq("ativo", true);
    const cargos = (funcs ?? []).map(f => String((Array.isArray(f.cargos) ? f.cargos[0] : f.cargos)?.nome ?? "").toLowerCase());
    const soEntregador = cargos.length > 0 && cargos.every(c => c.includes("entregador"));
    if (clienteRole || soEntregador) throw new Error("Você não tem permissão para acompanhar as entregas.");
    const { data, error } = await context.supabase.from("entregas")
      .select("id,destinatario,entregador:funcionarios!entregas_entregador_id_fkey(nome),venda:vendas(numero)")
      .eq("deposito_id", filtro.depositoId).eq("status", "em_rota");
    if (error) throw new Error("Não foi possível carregar as entregas em andamento.");
    if (!data?.length) return [];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rastreios } = await supabaseAdmin.from("entrega_rastreios").select("entrega_id,token").in("entrega_id", data.map(e => e.id)).eq("ativo", true);
    const tokens = new Map((rastreios ?? []).map(r => [r.entrega_id, r.token as string]));
    return data.map(e => {
      const ent = Array.isArray(e.entregador) ? e.entregador[0] : e.entregador;
      const venda = Array.isArray(e.venda) ? e.venda[0] : e.venda;
      return { id: e.id, destinatario: e.destinatario, entregador: ent?.nome ?? "Entregador", numero: venda?.numero ?? null, token: tokens.get(e.id) ?? null };
    });
  });

export const alterarStatusEntregador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(entregaSchema.extend({ status: z.enum(["em_rota", "entregue"]) }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("entregador_alterar_status", { _entrega: data.entregaId, _status: data.status });
    if (error) throw new Error(error.message);
    const { sincronizarTraccarUsuario } = await import("./traccar.server");
    const traccar = await sincronizarTraccarUsuario(context.userId).catch(() => ({ estado: "falha" as const }));
    return { ok: true, traccar };
  });

export const atualizarGpsEntrega = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth]).inputValidator(gpsSchema)
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("entregador_atualizar_gps", { _entrega: data.entregaId, _lat: data.latitude, _lng: data.longitude, _precisao: data.precisao });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Geocode once, from a persisted address. No public billable Maps proxy. */
export const prepararDestinoRastreio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth]).inputValidator(entregaSchema)
  .handler(async ({ data, context }) => {
    const { data: clienteRole, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "cliente" });
    if (roleError || clienteRole) throw new Error("Você não tem permissão para preparar este rastreamento.");
    const { data: ehEntregador } = await context.supabase.rpc("entregador_da_entrega", { _entrega: data.entregaId });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // O entregador pode atender outro estabelecimento além do selecionado.
    const leitor = ehEntregador ? supabaseAdmin : context.supabase;
    const { data: ent, error } = await leitor.from("entregas").select("id,status,logradouro,numero,bairro,cidade,uf,cep,rastreio:entrega_rastreios(destino_consultado)").eq("id", data.entregaId).maybeSingle();
    if (error || !ent || ent.status !== "em_rota") return { preparado: false };
    const rastreio = Array.isArray(ent.rastreio) ? ent.rastreio[0] : ent.rastreio;
    if (!rastreio || rastreio.destino_consultado) return { preparado: !!rastreio };
    const gatewayKey = process.env["LOVABLE_API_KEY"];
    const mapsKey = process.env["GOOGLE_MAPS_API_KEY"];
    if (!gatewayKey || !mapsKey) throw new Error("Google Maps não está conectado.");
    const { data: claimed, error: claimError } = await supabaseAdmin.from("entrega_rastreios").update({ destino_consultado: true }).eq("entrega_id", ent.id).eq("destino_consultado", false).eq("ativo", true).select("token").maybeSingle();
    if (claimError || !claimed) return { preparado: false };
    const address = [ent.logradouro, ent.numero, ent.bairro, ent.cidade, ent.uf, ent.cep, "Brasil"].filter(Boolean).join(", ");
    const response = await fetch(`https://connector-gateway.lovable.dev/google_maps/maps/api/geocode/json?address=${encodeURIComponent(address)}&region=br`, { headers: { Authorization: `Bearer ${gatewayKey}`, "X-Connection-Api-Key": mapsKey } });
    if (!response.ok) {
      const body = await response.text();
      console.error("Google Maps", response.status, body);
      if (response.status === 403) {
        if (body.includes("API_KEY_HTTP_REFERRER_BLOCKED")) throw new Error("A chave do servidor Google Maps está restrita a sites. Altere a restrição para nenhuma ou endereços IP no Google Cloud.");
        if (body.includes("API_KEY_SERVICE_BLOCKED")) throw new Error("Habilite Geocoding API na chave do servidor Google Maps.");
        throw new Error("Google Maps negou a consulta (403). Confira as restrições da chave do servidor.");
      }
      throw new Error(`Google Maps falhou (${response.status}): ${body}`);
    }
    const result = await response.json() as { status: string; error_message?: string; results?: { geometry: { location: { lat: number; lng: number } } }[] };
    if (result.status !== "OK") {
      if (result.status === "ZERO_RESULTS") return { preparado: false };
      throw new Error(`Google Maps: ${result.status} ${result.error_message ?? ""}`);
    }
    const coord = result.results?.[0]?.geometry.location;
    if (!coord || !Number.isFinite(coord.lat) || !Number.isFinite(coord.lng)) return { preparado: false };
    const { error: saveError } = await supabaseAdmin.from("entrega_rastreios").update({ destino_lat: coord.lat, destino_lng: coord.lng }).eq("entrega_id", ent.id).eq("token", claimed.token).eq("ativo", true);
    if (saveError) throw new Error("Não foi possível salvar o destino do rastreamento.");
    return { preparado: true };
  });
/** O entregador aceita ou recusa a entrega para a qual foi selecionado. */
export const responderEntregaEntregador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(entregaSchema.extend({ aceita: z.boolean() }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("entregador_responder_entrega", { _entrega: data.entregaId, _aceita: data.aceita });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

async function entregadorFuncionarios(userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("funcionarios")
    .select("id,deposito_id,cargos!inner(nome)").eq("user_id", userId).eq("ativo", true).ilike("cargos.nome", "entregador");
  return { supabaseAdmin, funcs: data ?? [] };
}

/** Entregas aguardando o aceite do entregador em TODOS os estabelecimentos dele,
 * com o nome e a logomarca do estabelecimento que enviou o aviso. */
export const listarAceitesPendentesEntregador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin, funcs } = await entregadorFuncionarios(context.userId);
    if (!funcs.length) return { funcionarios: [] as { id: string; depositoId: string }[], pendentes: [] };
    const { data, error } = await supabaseAdmin.from("entregas")
      .select("id,deposito_id,destinatario,logradouro,numero,complemento,bairro,cidade,venda:vendas(numero)")
      .in("entregador_id", funcs.map(f => f.id)).eq("aceite", "pendente").in("status", STATUS_ENTREGAS_ATIVAS)
      .order("created_at", { ascending: true });
    if (error) throw new Error("Não foi possível carregar os avisos de entrega.");
    const depIds = [...new Set((data ?? []).map(e => e.deposito_id))];
    const [{ data: cfgs }, { data: deps }] = depIds.length
      ? await Promise.all([
          supabaseAdmin.from("empresa_config").select("deposito_id,nome_fantasia,logo_url").in("deposito_id", depIds),
          supabaseAdmin.from("depositos").select("id,nome").in("id", depIds),
        ])
      : [{ data: [] }, { data: [] }];
    return {
      funcionarios: funcs.map(f => ({ id: f.id, depositoId: f.deposito_id })),
      pendentes: (data ?? []).map(e => {
        const cfg = (cfgs ?? []).find(c => c.deposito_id === e.deposito_id);
        const dep = (deps ?? []).find(d => d.id === e.deposito_id);
        const venda = Array.isArray(e.venda) ? e.venda[0] : e.venda;
        return { ...e, numero: venda?.numero ?? null, depositoNome: cfg?.nome_fantasia?.trim() || dep?.nome || "Estabelecimento", depositoLogo: cfg?.logo_url ?? null };
      }),
    };
  });

/** Itens e valores do pedido, para o entregador consultar antes de aceitar. */
export const verPedidoEntregador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(entregaSchema)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin, funcs } = await entregadorFuncionarios(context.userId);
    const { data: ent, error } = await supabaseAdmin.from("entregas")
      .select("venda_id,entregador_id,venda:vendas(numero,total,taxa_entrega,forma_pagamento,valor_recebido,observacoes)")
      .eq("id", data.entregaId).maybeSingle();
    if (error || !ent || !funcs.some(f => f.id === ent.entregador_id)) throw new Error("Você não é o entregador desta entrega.");
    const { data: itens } = await supabaseAdmin.from("venda_itens")
      .select("quantidade,preco_unitario,subtotal,produto:produtos(descricao)").eq("venda_id", ent.venda_id);
    const venda = Array.isArray(ent.venda) ? ent.venda[0] : ent.venda;
    return {
      numero: venda?.numero ?? null, total: Number(venda?.total ?? 0), taxa: Number(venda?.taxa_entrega ?? 0),
      formaPagamento: venda?.forma_pagamento ?? null, valorRecebido: venda?.valor_recebido != null ? Number(venda.valor_recebido) : null,
      observacoes: venda?.observacoes ?? null,
      itens: (itens ?? []).map(i => {
        const p = Array.isArray(i.produto) ? i.produto[0] : i.produto;
        return { descricao: p?.descricao ?? "Produto", quantidade: Number(i.quantidade), subtotal: Number(i.subtotal ?? Number(i.quantidade) * Number(i.preco_unitario)) };
      }),
    };
  });
