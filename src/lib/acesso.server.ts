import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { MSG_SEM_PERMISSAO, ehNivelDeEquipe, nivelAtende, nivelDe, podeResetarSenha, type Nivel } from "./acesso.shared";

type Cliente = SupabaseClient<Database>;

/** Quem chamou e em que loja: o resultado de exigirNivel. */
export type AcessoLoja = { userId: string; depositoId: string; nivel: Nivel | null; master: boolean };

// TODO(Task 11): regenerar src/integrations/supabase/types.ts. meu_nivel, sou_master e
// nivel_usuario (0049) ainda não estão nos tipos gerados; até lá, só estas RPCs passam por
// esta assinatura estreita.
type RpcNivel = "meu_nivel" | "sou_master" | "nivel_usuario";
type RpcSemTipo = {
  rpc: (fn: RpcNivel, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
function rpcNivel(cliente: Cliente): RpcSemTipo {
  return cliente as unknown as RpcSemTipo;
}

const MSG_FALHA_CONFERENCIA = "Não foi possível conferir o seu acesso. Tente novamente.";

/**
 * Confere, com a sessão do usuário (context.supabase), o nível dele na loja ativa.
 * Lança "Você não tem permissão para isso." quando não atende. Chame ANTES de qualquer
 * uso do supabaseAdmin e use o depositoId devolvido para limitar o alvo à loja ativa.
 *
 * userId é o context.userId do requireSupabaseAuth: o cliente do usuário não tem sessão
 * guardada, então não dá para ler o id dele por auth.getUser().
 */
export async function exigirNivel(supabase: Cliente, exigido: "equipe" | "gerente", userId: string): Promise<AcessoLoja> {
  const rpc = rpcNivel(supabase);
  const antes = await supabase.rpc("deposito_atual_usuario");
  if (antes.error) throw new Error(MSG_FALHA_CONFERENCIA);
  const [nivelR, masterR, depoisR] = await Promise.all([rpc.rpc("meu_nivel"), rpc.rpc("sou_master"), supabase.rpc("deposito_atual_usuario")]);
  if (nivelR.error || masterR.error || depoisR.error) throw new Error(MSG_FALHA_CONFERENCIA);
  // meu_nivel() é da loja ativa no momento da consulta: se ela mudou no meio, não confia no par.
  if (antes.data !== depoisR.data) throw new Error("Sua loja ativa mudou durante a operação. Tente novamente.");
  const nivel = nivelDe(nivelR.data);
  const master = masterR.data === true;
  if (!nivelAtende(nivel, exigido, master)) throw new Error(MSG_SEM_PERMISSAO);
  const depositoId = typeof depoisR.data === "string" ? depoisR.data : null;
  if (!depositoId) throw new Error("Selecione um estabelecimento antes de continuar.");
  return { userId, depositoId, nivel, master };
}

/** Só o Master (super_admins), conferido com a sessão do usuário. */
export async function exigirMaster(supabase: Cliente): Promise<void> {
  const { data, error } = await rpcNivel(supabase).rpc("sou_master");
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  if (data !== true) throw new Error(MSG_SEM_PERMISSAO);
}

/** Nível de qualquer usuário numa loja (nivel_usuario), pelo cliente informado. */
export async function nivelDoUsuario(cliente: Cliente, userId: string, depositoId: string): Promise<Nivel | null> {
  const { data, error } = await rpcNivel(cliente).rpc("nivel_usuario", { _user_id: userId, _deposito_id: depositoId });
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  return nivelDe(data);
}

/**
 * Cadastros de funcionário ativos em que a pessoa tem nível entregador NA LOJA DO CADASTRO
 * (nivel_usuario(user, loja) = 'entregador'), em qualquer loja dela (decisão 0032).
 * Leitura só dos próprios vínculos da pessoa, com o cliente de serviço: o entregador não
 * lê funcionarios pela sessão dele.
 */
export async function vinculosDeEntregador(admin: Cliente, userId: string): Promise<Array<{ id: string; deposito_id: string }>> {
  const { data, error } = await admin.from("funcionarios").select("id,deposito_id").eq("user_id", userId).eq("ativo", true);
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  const lojas = [...new Set((data ?? []).map((f) => f.deposito_id))];
  const niveis = await Promise.all(lojas.map(async (loja) => [loja, await nivelDoUsuario(admin, userId, loja)] as const));
  const entregadorEm = new Set(niveis.filter(([, nivel]) => nivel === "entregador").map(([loja]) => loja));
  return (data ?? []).filter((f) => entregadorEm.has(f.deposito_id));
}

/**
 * Confere se quem chamou (já aprovado por exigirNivel) pode mexer no acesso da conta alvo:
 * senha, login (CPF/telefone) ou exclusão. Usa podeResetarSenha com o nível do alvo na
 * loja ativa; "mesma loja" = tem nível ou vínculo (usuario_depositos) nela; "equipe em outra
 * loja" = nivel_usuario de equipe em qualquer outra loja dele (vínculos ou cadastros de
 * funcionário ativos). Master e equipe de outra loja: só o Master.
 */
export async function exigirPodeAlterarConta(admin: Cliente, chamador: AcessoLoja, alvoUserId: string): Promise<void> {
  const [nivel, masterR, lojasR, cadastrosR] = await Promise.all([
    nivelDoUsuario(admin, alvoUserId, chamador.depositoId),
    admin.rpc("is_super_admin", { _user_id: alvoUserId }),
    admin.from("usuario_depositos").select("deposito_id").eq("user_id", alvoUserId),
    admin.from("funcionarios").select("deposito_id").eq("user_id", alvoUserId).eq("ativo", true),
  ]);
  if (masterR.error || lojasR.error || cadastrosR.error) throw new Error(MSG_FALHA_CONFERENCIA);
  const vinculadoAqui = (lojasR.data ?? []).some((v) => v.deposito_id === chamador.depositoId);
  const outrasLojas = [...new Set([...(lojasR.data ?? []), ...(cadastrosR.data ?? [])].map((v) => v.deposito_id))]
    .filter((loja) => loja !== chamador.depositoId);
  const niveisFora = await Promise.all(outrasLojas.map((loja) => nivelDoUsuario(admin, alvoUserId, loja)));
  const alvo = {
    nivel,
    master: masterR.data === true,
    mesmaLoja: nivel !== null || vinculadoAqui,
    staffEmOutraLoja: niveisFora.some(ehNivelDeEquipe),
  };
  if (!podeResetarSenha({ nivel: chamador.nivel, master: chamador.master }, alvo)) throw new Error(MSG_SEM_PERMISSAO);
}

/** Master ou funcionário ativo em alguma loja: decide a regra de força da própria senha. */
export async function temCadastroDeEquipe(admin: Cliente, userId: string): Promise<boolean> {
  const [masterR, equipeR] = await Promise.all([
    admin.rpc("is_super_admin", { _user_id: userId }),
    admin.from("funcionarios").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("ativo", true),
  ]);
  if (masterR.error || equipeR.error) throw new Error(MSG_FALHA_CONFERENCIA);
  return masterR.data === true || (equipeR.count ?? 0) > 0;
}
