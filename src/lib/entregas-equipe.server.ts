import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { MSG_SEM_PERMISSAO } from "./acesso.shared";
import { exigirNivel, type AcessoLoja } from "./acesso.server";
import { STATUS_AGUARDANDO_ENTREGA } from "./entrega-avisos.shared";
import { STATUS_HISTORICO_ENTREGAS } from "./entregador.shared";

type Cliente = SupabaseClient<Database>;

/**
 * Leituras de entregas feitas por funções do servidor para a equipe. Desde 0051 só o gerente
 * lê funcionarios pela sessão: com o cliente do usuário, o caixa receberia `entregador: null`
 * (o RLS esconde o cadastro embutido) e o aviso, o rastreador e os nomes falhariam calados.
 * Por isso, DEPOIS de exigirNivel (com a sessão do usuário), a leitura vai pelo cliente de
 * serviço e sempre filtrada pela loja ativa devolvida por ele.
 */
export type ClientesDoServidor = { usuario: Cliente; admin: Cliente; userId: string };

const um = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/** Equipe da loja ativa, e só para a própria loja ativa. */
export async function exigirEquipeDaLoja(usuario: Cliente, userId: string, depositoId: string): Promise<AcessoLoja> {
  const acesso = await exigirNivel(usuario, "equipe", userId);
  if (acesso.depositoId !== depositoId) throw new Error(MSG_SEM_PERMISSAO);
  return acesso;
}

export type AvisoDeNovaEntrega =
  | { enviar: false; semAcesso: boolean }
  | { enviar: true; entregadorUserId: string; entregaId: string; numero: number | null; nomeLoja: string | null; logo: string | null };

/** notificarEntregador: a equipe da loja ativa avisa o entregador de uma entrega da loja. */
export async function avisoDeNovaEntrega({ usuario, admin, userId }: ClientesDoServidor, entregaId: string): Promise<AvisoDeNovaEntrega> {
  const { depositoId } = await exigirNivel(usuario, "equipe", userId);
  const { data: ent, error } = await admin.from("entregas")
    .select("id,status,aceite,deposito_id,entregador:funcionarios(user_id,ativo),venda:vendas(numero,status)")
    .eq("id", entregaId).eq("deposito_id", depositoId).maybeSingle();
  if (error || !ent) throw new Error("Entrega não encontrada neste estabelecimento.");
  const entregador = um(ent.entregador as { user_id: string | null; ativo: boolean } | null);
  const venda = um(ent.venda as { numero: number; status: string } | null);
  if (ent.aceite !== "pendente" || !STATUS_AGUARDANDO_ENTREGA.includes(ent.status) || venda?.status !== "finalizada") return { enviar: false, semAcesso: false };
  if (!entregador?.user_id || !entregador.ativo) return { enviar: false, semAcesso: true };
  const { data: cfg } = await admin.from("empresa_config").select("nome_fantasia,logo_url").eq("deposito_id", depositoId).maybeSingle();
  return {
    enviar: true, entregadorUserId: entregador.user_id, entregaId: ent.id, numero: venda?.numero ?? null,
    nomeLoja: cfg?.nome_fantasia?.trim() || null, logo: cfg?.logo_url ?? null,
  };
}

/**
 * notificarStatusEntrega: o entregador DESTA entrega (em qualquer loja dele) ou a equipe da
 * loja ativa, só para entregas da própria loja. Devolve a entrega, a venda, o cliente e o
 * nome do entregador, ou null quando não há aviso a dar.
 */
export async function entregaParaAvisoDeStatus({ usuario, admin, userId }: ClientesDoServidor, entregaId: string) {
  const { data: ehEntregador, error: entregadorError } = await usuario.rpc("entregador_da_entrega", { _entrega: entregaId });
  if (entregadorError) throw new Error("Não foi possível conferir o seu acesso. Tente novamente.");
  const equipe = ehEntregador ? null : await exigirNivel(usuario, "equipe", userId);
  const consulta = admin.from("entregas")
    .select("status, deposito_id, venda:vendas(numero, cliente_id), entregador:funcionarios(nome), rastreio:entrega_rastreios(token,ativo,expira_em)")
    .eq("id", entregaId);
  const { data: ent } = await (equipe ? consulta.eq("deposito_id", equipe.depositoId) : consulta).maybeSingle();
  const venda = um(ent?.venda as { numero: number; cliente_id: string | null } | null);
  if (!ent || !venda?.cliente_id) return null;
  const { data: cli, error: clienteError } = await admin.from("clientes")
    .select("id,deposito_id,cpf,telefone,whatsapp,portal_usuario_id").eq("id", venda.cliente_id).eq("deposito_id", ent.deposito_id).maybeSingle();
  if (clienteError) throw new Error("Não foi possível localizar o cliente para enviar o aviso.");
  if (!cli) return null;
  const entregador = um(ent.entregador as { nome: string | null } | null);
  const rastreio = um(ent.rastreio as { token: string; ativo: boolean; expira_em: string } | null);
  return { status: ent.status as string, depositoId: ent.deposito_id as string, venda, cliente: cli, entregadorNome: entregador?.nome ?? null, rastreio };
}

/** sincronizarTraccarEntrega: a conta do entregador da entrega, ou null quando não tem. */
export async function usuarioDoEntregadorDaEntrega({ usuario, admin, userId }: ClientesDoServidor, entregaId: string): Promise<string | null> {
  const { data: minha, error: entregadorError } = await usuario.rpc("entregador_da_entrega", { _entrega: entregaId });
  if (entregadorError) throw new Error("Não foi possível conferir o seu acesso. Tente novamente.");
  const equipe = minha ? null : await exigirNivel(usuario, "equipe", userId);
  const consulta = admin.from("entregas").select("entregador:funcionarios(user_id)").eq("id", entregaId);
  const { data: entrega, error } = await (equipe ? consulta.eq("deposito_id", equipe.depositoId) : consulta).maybeSingle();
  if (error || !entrega) throw new Error("Entrega não encontrada.");
  return um(entrega.entregador as { user_id: string | null } | null)?.user_id ?? null;
}

/** Entregas concluídas da loja com o nome do entregador e a taxa, para a equipe. */
export async function entregasConcluidasDaEquipe({ usuario, admin, userId }: ClientesDoServidor, depositoId: string) {
  await exigirEquipeDaLoja(usuario, userId, depositoId);
  const { data, error } = await admin.from("entregas")
    .select("id,status,destinatario,entregue_em,created_at,entregador:funcionarios!entregas_entregador_id_fkey(nome),venda:vendas(numero,taxa_entrega)")
    .eq("deposito_id", depositoId).in("status", STATUS_HISTORICO_ENTREGAS)
    .order("entregue_em", { ascending: false });
  if (error) throw new Error("Não foi possível carregar as entregas da equipe.");
  return data ?? [];
}

/** Entregas em rota da loja com o link de rastreamento ativo, para a equipe ver no mapa. */
export async function entregasEmRotaDaEquipe({ usuario, admin, userId }: ClientesDoServidor, depositoId: string) {
  await exigirEquipeDaLoja(usuario, userId, depositoId);
  const { data, error } = await admin.from("entregas")
    .select("id,destinatario,entregador:funcionarios!entregas_entregador_id_fkey(nome),venda:vendas(numero)")
    .eq("deposito_id", depositoId).eq("status", "em_rota");
  if (error) throw new Error("Não foi possível carregar as entregas em andamento.");
  if (!data?.length) return [];
  const { data: rastreios } = await admin.from("entrega_rastreios").select("entrega_id,token").in("entrega_id", data.map((e) => e.id)).eq("ativo", true);
  const tokens = new Map((rastreios ?? []).map((r) => [r.entrega_id, r.token as string]));
  return data.map((e) => {
    const ent = um(e.entregador as { nome: string | null } | null);
    const venda = um(e.venda as { numero: number } | null);
    return { id: e.id, destinatario: e.destinatario, entregador: ent?.nome ?? "Entregador", numero: venda?.numero ?? null, token: tokens.get(e.id) ?? null };
  });
}
