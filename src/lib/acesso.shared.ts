/** Nível de acesso de uma pessoa numa loja (public.nivel_acesso; nulo = nenhum acesso). */
export type Nivel = "admin" | "gerente" | "equipe" | "entregador" | "cliente";

/** Texto único de permissão negada (o banco usa o mesmo, com ERRCODE 42501). */
export const MSG_SEM_PERMISSAO = "Você não tem permissão para isso.";

const NIVEIS: readonly Nivel[] = ["admin", "gerente", "equipe", "entregador", "cliente"];

/** Converte o valor vindo do banco em Nivel; qualquer outro valor vira nulo (sem acesso). */
export function nivelDe(valor: unknown): Nivel | null {
  return NIVEIS.includes(valor as Nivel) ? (valor as Nivel) : null;
}

/**
 * Confere se o nível na loja ativa atende ao exigido.
 * "gerente" = admin ou gerente; "equipe" = admin, gerente ou equipe. O Master sempre atende.
 */
export function nivelAtende(nivel: Nivel | null, exigido: "equipe" | "gerente", master: boolean): boolean {
  if (master) return true;
  if (exigido === "gerente") return nivel === "admin" || nivel === "gerente";
  return nivel === "admin" || nivel === "gerente" || nivel === "equipe";
}

/**
 * Quem pode trocar o acesso (senha, login ou conta) de outra pessoa:
 * - o Master, e qualquer conta ligada a outra loja além da ativa (vínculo, funcionário ativo
 *   ou cadastro de cliente), só pelo Master: a conta é uma só e abre as outras lojas também
 *   (R14; vale inclusive para cliente de várias lojas);
 * - os demais só na mesma loja, por admin (ou Master) ou gerente; gerente não alcança admin.
 */
export function podeResetarSenha(
  chamador: { nivel: Nivel | null; master: boolean },
  alvo: { nivel: Nivel | null; master: boolean; mesmaLoja: boolean; ligadoEmOutraLoja?: boolean },
): boolean {
  // R18: o Master passa antes de tudo, inclusive da conferência de mesma loja.
  if (chamador.master) return true;
  if (alvo.master || alvo.ligadoEmOutraLoja) return false;
  if (!alvo.mesmaLoja) return false;
  if (chamador.nivel === "admin") return true;
  if (chamador.nivel === "gerente") return alvo.nivel !== "admin";
  return false;
}

/**
 * Quem pode excluir o cadastro (funcionário ou cliente) desta loja ligado a uma conta (R16):
 * - conta ligada também a outra loja: a exclusão só desvincula (apaga o cadastro e o vínculo
 *   desta loja, nunca a conta nem o que é de outra loja); admin, gerente ou Master;
 * - conta só desta loja (pode ser apagada junto): a mesma regra do reset.
 * O cargo admin do cadastro é conferido à parte (podeAtribuirCargo).
 */
export function podeExcluirCadastro(
  chamador: { nivel: Nivel | null; master: boolean },
  alvo: { nivel: Nivel | null; master: boolean; mesmaLoja: boolean; ligadoEmOutraLoja: boolean },
): boolean {
  if (alvo.master) return chamador.master;
  if (alvo.ligadoEmOutraLoja) return chamador.master || chamador.nivel === "admin" || chamador.nivel === "gerente";
  return podeResetarSenha(chamador, alvo);
}

/** A conta de acesso só é apagada se era só desta loja e não restou vínculo nenhum. */
export function excluiContaDeAcesso(ligadoEmOutraLoja: boolean, restamVinculos: boolean): boolean {
  return !ligadoEmOutraLoja && !restamVinculos;
}

/**
 * Quem pode dar, trocar ou tirar um cargo (ou desligar/excluir o cadastro de funcionário):
 * quando o nível antigo ou o novo é admin, só admin da loja ou o Master (mesma regra do
 * gatilho do banco, que o servidor com chave de serviço não aciona).
 * nivelNovo nulo = cadastro desligado, excluído ou sem cargo.
 */
export function podeAtribuirCargo(
  chamador: { nivel: Nivel | null; master: boolean },
  nivelAntigo: Nivel | null,
  nivelNovo: Nivel | null,
): boolean {
  if (nivelAntigo !== "admin" && nivelNovo !== "admin") return true;
  return chamador.master || chamador.nivel === "admin";
}

/** Níveis de equipe (tudo menos cliente). */
export function ehNivelDeEquipe(nivel: Nivel | null): boolean {
  return nivel === "admin" || nivel === "gerente" || nivel === "equipe" || nivel === "entregador";
}
