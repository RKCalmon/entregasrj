import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { MSG_SEM_PERMISSAO, ehNivelDeEquipe, nivelAtende, nivelDe, podeAdicionarCelular, podeAtribuirCargo, podeExcluirCadastro, podeResetarSenha, type Nivel } from "./acesso.shared";

type Cliente = SupabaseClient<Database>;

/** Quem chamou e em que loja: o resultado de exigirNivel. */
export type AcessoLoja = { userId: string; depositoId: string; nivel: Nivel | null; master: boolean };

// TODO(tipos do Lovable): regenerar src/integrations/supabase/types.ts. meu_nivel, sou_master e
// nivel_usuario (0049) ainda não estão nos tipos gerados; até lá, só estas RPCs passam por
// esta assinatura estreita.
type RpcNivel = "meu_nivel" | "sou_master" | "nivel_usuario" | "cadastros_por_identificador";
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

const soDigitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/**
 * R23: ids dos cadastros (clientes ou funcionarios) das lojas pedidas cujo CPF ou
 * telefone/whatsapp, comparado só pelos dígitos, é um dos informados. Um valor antigo
 * formatado ("123.456.789-00", "(21) 9…") também é achado. depositos nulo = todas as lojas
 * (só para conferências que viram um sim/não, como a regra do cargo admin). RPC só do
 * service_role (0052).
 */
export async function cadastrosPorIdentificador(admin: Cliente, tabela: "clientes" | "funcionarios", depositos: string[] | null,
  cpfs: string[], celulares: string[]): Promise<string[]> {
  const c = [...new Set(cpfs.map(soDigitos).filter((v) => v.length === 11))];
  const t = [...new Set(celulares.map(soDigitos).filter((v) => v.length >= 10))];
  if ((depositos !== null && !depositos.length) || (!c.length && !t.length)) return [];
  const { data, error } = await rpcNivel(admin).rpc("cadastros_por_identificador",
    { _tabela: tabela, _depositos: depositos, _cpfs: c, _celulares: t });
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  return Array.isArray(data) ? data.map((v) => String(typeof v === "object" && v !== null && "id" in v ? (v as { id: unknown }).id : v)) : [];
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
 * Cadastros de funcionário com cargo de nível admin, ativos ou não, que são da conta: ligados a
 * ela (user_id, em qualquer loja) ou, sem vínculo salvo (user_id nulo), cujo CPF/celular leva à
 * conta: o e-mail derivado do CPF, telefone ou whatsapp é o e-mail da conta, ou o CPF é o do
 * perfil dela (N1, R21). A busca dos sem vínculo é em TODAS as lojas (R21: um cadastro admin
 * numa loja em que a conta não tem vínculo nenhum também conta) e compara só os dígitos (R23).
 * Devolve a loja de cada um; o resultado só decide permissão, nunca é mostrado.
 */
export async function cadastrosAdminDaConta(admin: Cliente, userId: string): Promise<string[]> {
  const { data: perfil, error: perfilError } = await admin.from("profiles").select("email, cpf").eq("id", userId).maybeSingle();
  if (perfilError) throw new Error(MSG_FALHA_CONFERENCIA);
  const email = String(perfil?.email ?? "").toLowerCase();
  const cpfs = [soDigitos(perfil?.cpf), email.match(/^(\d{11})@gestao\.local$/)?.[1] ?? ""].filter((c) => c.length === 11);
  const celulares = [email.match(/^tel(\d{10,11})@gestao\.local$/)?.[1] ?? ""].filter(Boolean);

  const ligadosR = await admin.from("funcionarios").select("deposito_id, cargo_id").eq("user_id", userId);
  if (ligadosR.error) throw new Error(MSG_FALHA_CONFERENCIA);
  const cadastros = [...(ligadosR.data ?? [])];
  if (cpfs.length || celulares.length) {
    const ids = await cadastrosPorIdentificador(admin, "funcionarios", null, cpfs, celulares);
    if (ids.length) {
      const semVinculoR = await admin.from("funcionarios").select("deposito_id, cargo_id").in("id", ids).is("user_id", null);
      if (semVinculoR.error) throw new Error(MSG_FALHA_CONFERENCIA);
      cadastros.push(...(semVinculoR.data ?? []));
    }
  }
  const comCargo = cadastros.filter((f) => f.cargo_id);
  if (!comCargo.length) return [];
  // TODO(tipos do Lovable): cargos.nivel entra nos tipos gerados; até lá a linha é lida inteira.
  const { data: cargosR, error: cargosError } = await admin.from("cargos").select("*").in("id", [...new Set(comCargo.map((f) => f.cargo_id as string))]);
  if (cargosError) throw new Error(MSG_FALHA_CONFERENCIA);
  const cargoAdmin = new Set((cargosR ?? [])
    .filter((c) => nivelDe((c as { nivel?: unknown }).nivel) === "admin")
    .map((c) => `${c.id}|${c.deposito_id}`));
  return [...new Set(comCargo.filter((f) => cargoAdmin.has(`${f.cargo_id}|${f.deposito_id}`)).map((f) => f.deposito_id))];
}

/**
 * Lojas em que a conta TEM IDENTIDADE (R17): cadastro de funcionário ativo (user_id) ou
 * cadastro de cliente (portal_usuario_id). Linha em usuario_depositos sozinha é só a lista
 * de lojas do seletor e não conta. R21: cadastro com cargo admin conta mesmo inativo (e
 * também o sem vínculo salvo que leva à conta, cadastrosAdminDaConta); inativo sem cargo
 * admin não conta.
 */
export async function lojasDaConta(admin: Cliente, userId: string): Promise<string[]> {
  return (await identidadeDaConta(admin, userId)).lojas;
}

async function identidadeDaConta(admin: Cliente, userId: string): Promise<{ lojas: string[]; lojasAdmin: string[] }> {
  const [equipeR, clientesR, lojasAdmin] = await Promise.all([
    admin.from("funcionarios").select("deposito_id").eq("user_id", userId).eq("ativo", true),
    admin.from("clientes").select("deposito_id").eq("portal_usuario_id", userId),
    cadastrosAdminDaConta(admin, userId),
  ]);
  if (equipeR.error || clientesR.error) throw new Error(MSG_FALHA_CONFERENCIA);
  const lojas = [...new Set([...[...(equipeR.data ?? []), ...(clientesR.data ?? [])].map((v) => v.deposito_id), ...lojasAdmin])];
  return { lojas, lojasAdmin };
}

/**
 * De onde veio a conta alvo. doCadastroDaLoja = ela foi resolvida de um cadastro da loja ativa
 * (funcionarios.user_id, ativo ou não; clientes.portal_usuario_id; ou o e-mail derivado do
 * próprio CPF/celular do cadastro, em contaDoCadastro). R18: isso basta para "mesma loja".
 * cargoId: o cargo desse cadastro, quando ele é de funcionário; cargo admin torna o alvo admin.
 */
export type OrigemDaConta = {
  doCadastroDaLoja: boolean;
  /** N1: cargo do cadastro de funcionário desta loja de onde a conta foi resolvida (se for). */
  cargoId?: string | null;
};

/**
 * Confere se quem chamou (já aprovado por exigirNivel) pode mexer no acesso da conta alvo:
 * senha, login (CPF/telefone) ou exclusão. Usa podeResetarSenha com o nível do alvo na loja
 * ativa (cadastro com cargo admin, mesmo inativo, conta como admin); "mesma loja" = conta
 * resolvida de cadastro desta loja ou com identidade nela (R18); "ligada a outra loja" =
 * funcionário ativo ou cadastro de cliente em outra loja (R14; R17: usuario_depositos não conta).
 */
export async function exigirPodeAlterarConta(admin: Cliente, chamador: AcessoLoja, alvoUserId: string, origem: OrigemDaConta): Promise<void> {
  const alvo = await alvoDaConta(admin, chamador, alvoUserId, origem);
  if (!podeResetarSenha({ nivel: chamador.nivel, master: chamador.master }, alvo)) throw new Error(MSG_SEM_PERMISSAO);
}

/**
 * Exclusão do cadastro desta loja (R16): devolve se é só desvincular (conta ligada a outra
 * loja: a conta de acesso nunca é apagada) ou lança se quem chama não pode.
 */
export async function exigirPodeExcluirCadastro(admin: Cliente, chamador: AcessoLoja, alvoUserId: string, origem: OrigemDaConta): Promise<{ soDesvincular: boolean }> {
  const alvo = await alvoDaConta(admin, chamador, alvoUserId, origem);
  if (!podeExcluirCadastro({ nivel: chamador.nivel, master: chamador.master }, alvo)) throw new Error(MSG_SEM_PERMISSAO);
  return { soDesvincular: alvo.ligadoEmOutraLoja };
}

async function alvoDaConta(admin: Cliente, chamador: AcessoLoja, alvoUserId: string, origem: OrigemDaConta) {
  const [nivelAtivo, masterR, identidade, nivelDaOrigem] = await Promise.all([
    nivelDoUsuario(admin, alvoUserId, chamador.depositoId),
    admin.rpc("is_super_admin", { _user_id: alvoUserId }),
    identidadeDaConta(admin, alvoUserId),
    nivelDoCargo(admin, chamador.depositoId, origem.cargoId),
  ]);
  if (masterR.error) throw new Error(MSG_FALHA_CONFERENCIA);
  // Cadastro desta loja com cargo admin, ativo ou não, ligado à conta ou que leva a ela pelo
  // CPF/celular, segue sendo admin (como o gatilho); idem o cadastro de onde ela foi resolvida.
  const adminAqui = nivelDaOrigem === "admin" || identidade.lojasAdmin.includes(chamador.depositoId);
  const nivel: Nivel | null = adminAqui ? "admin" : nivelAtivo;
  return {
    nivel,
    master: masterR.data === true,
    mesmaLoja: origem.doCadastroDaLoja || nivel !== null || identidade.lojas.includes(chamador.depositoId),
    ligadoEmOutraLoja: identidade.lojas.some((loja) => loja !== chamador.depositoId),
    adminEmAlgumaLoja: adminAqui || identidade.lojasAdmin.length > 0,
  };
}

/** "Adicionar celular ao acesso": podeAdicionarCelular com o alvo lido como em exigirPodeAlterarConta. */
export async function exigirPodeAdicionarCelular(admin: Cliente, chamador: AcessoLoja, alvoUserId: string, origem: OrigemDaConta): Promise<void> {
  const alvo = await alvoDaConta(admin, chamador, alvoUserId, origem);
  if (!podeAdicionarCelular({ nivel: chamador.nivel, master: chamador.master }, alvo)) throw new Error(MSG_SEM_PERMISSAO);
}

/** Das contas candidatas, só as que têm identidade na loja (R18: as só da lista são puladas). */
export async function contasComIdentidadeNaLoja(admin: Cliente, depositoId: string, contas: string[]): Promise<string[]> {
  const niveis = await Promise.all(contas.map((conta) => nivelDoUsuario(admin, conta, depositoId)));
  return contas.filter((_, i) => niveis[i] !== null);
}

/**
 * Nível de um cargo da loja (cargos.nivel, 0049). Nulo quando não há cargo.
 * TODO(tipos do Lovable): cargos.nivel entra nos tipos gerados na regeneração; até lá a linha é lida
 * inteira e só o campo nivel é convertido.
 */
export async function nivelDoCargo(admin: Cliente, depositoId: string, cargoId: string | null | undefined): Promise<Nivel | null> {
  if (!cargoId) return null;
  const { data, error } = await admin.from("cargos").select("*").eq("id", cargoId).eq("deposito_id", depositoId).maybeSingle();
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  if (!data) throw new Error("Cargo não encontrado neste estabelecimento.");
  return nivelDe((data as { nivel?: unknown }).nivel);
}

/** podeAtribuirCargo no servidor: dar, trocar, tirar ou desligar cargo admin só admin ou Master. */
export function exigirPodeAtribuirCargo(chamador: AcessoLoja, nivelAntigo: Nivel | null, nivelNovo: Nivel | null): void {
  if (!podeAtribuirCargo({ nivel: chamador.nivel, master: chamador.master }, nivelAntigo, nivelNovo)) throw new Error(MSG_SEM_PERMISSAO);
}

/**
 * Regra do cargo admin pelo CARGO do cadastro, esteja ele ativo ou não (como o gatilho do
 * banco): o nível vem de cargos.nivel dos dois cargos, antigo e novo.
 */
export async function exigirCargoPermitido(admin: Cliente, chamador: AcessoLoja, cargoAntigo: string | null | undefined, cargoNovo: string | null | undefined): Promise<void> {
  const [nivelAntigo, nivelNovo] = await Promise.all([
    nivelDoCargo(admin, chamador.depositoId, cargoAntigo),
    nivelDoCargo(admin, chamador.depositoId, cargoNovo),
  ]);
  exigirPodeAtribuirCargo(chamador, nivelAntigo, nivelNovo);
}

/**
 * Conta NOVA com um CPF: se um cadastro de funcionário desta loja com cargo admin (ativo ou
 * não) tem esse CPF, só admin ou Master criam. Senão o gerente cria um cadastro de cliente com
 * o CPF do admin, recebe a senha provisória e a conta depois é ligada ao cadastro admin.
 */
export async function exigirCpfSemCargoAdmin(admin: Cliente, chamador: AcessoLoja, cpf: string): Promise<void> {
  if (chamador.master || chamador.nivel === "admin") return;
  // R23: o CPF é comparado só pelos dígitos (cadastro antigo pode estar formatado).
  const ids = await cadastrosPorIdentificador(admin, "funcionarios", [chamador.depositoId], [cpf], []);
  if (!ids.length) return;
  const { data, error } = await admin.from("funcionarios").select("cargo_id").eq("deposito_id", chamador.depositoId).in("id", ids);
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  for (const row of data ?? []) {
    if ((await nivelDoCargo(admin, chamador.depositoId, row.cargo_id)) === "admin") throw new Error(MSG_SEM_PERMISSAO);
  }
}

export const MSG_CONTA_DE_CLIENTE = "Esta conta já existe como cliente; peça ao Master.";

/**
 * R19: cadastro com cargo admin ligado a uma conta que JÁ EXISTE e não é de equipe em nenhuma
 * loja (não é Master nem funcionário ativo com nível admin, gerente, equipe ou entregador): a senha dela
 * pode ter passado por gerente ou por um cliente (com ou sem portal_usuario_id). Admin é
 * recusado; o Master liga e a senha é redefinida (a provisória volta para ele). Conta que já
 * é equipe é uma pessoa conhecida, com senha própria: liga normalmente.
 */
export async function exigirContaParaCargoAdmin(admin: Cliente, chamador: AcessoLoja, contaId: string): Promise<{ redefinirSenha: boolean }> {
  const [masterR, { data, error }] = await Promise.all([
    admin.rpc("is_super_admin", { _user_id: contaId }),
    admin.from("funcionarios").select("deposito_id").eq("user_id", contaId).eq("ativo", true),
  ]);
  if (masterR.error || error) throw new Error(MSG_FALHA_CONFERENCIA);
  // N2: a conta do Master (super_admins, em geral sem cadastro de funcionário) é de equipe:
  // nunca tem a senha redefinida (isso derrubaria a sessão dele) nem é tratada como cliente.
  if (masterR.data === true) return { redefinirSenha: false };
  const lojas = [...new Set((data ?? []).map((f) => f.deposito_id))];
  const niveis = await Promise.all(lojas.map((loja) => nivelDoUsuario(admin, contaId, loja)));
  if (niveis.some(ehNivelDeEquipe)) return { redefinirSenha: false };
  if (!chamador.master) throw new Error(MSG_CONTA_DE_CLIENTE);
  return { redefinirSenha: true };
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
