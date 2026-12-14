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
 * - o Master, e quem é equipe (admin, gerente, equipe ou entregador) em outra loja além da
 *   ativa, só pelo Master: a conta é uma só e abre as outras lojas também;
 * - os demais só na mesma loja, por admin (ou Master) ou gerente; gerente não alcança admin.
 *   Cliente em várias lojas segue alcançável pelo gerente de uma loja onde é cliente.
 */
export function podeResetarSenha(
  chamador: { nivel: Nivel | null; master: boolean },
  alvo: { nivel: Nivel | null; master: boolean; mesmaLoja: boolean; staffEmOutraLoja?: boolean },
): boolean {
  if (alvo.master || alvo.staffEmOutraLoja) return chamador.master;
  if (!alvo.mesmaLoja) return false;
  if (chamador.master || chamador.nivel === "admin") return true;
  if (chamador.nivel === "gerente") return alvo.nivel !== "admin";
  return false;
}

/** Níveis de equipe (tudo menos cliente). */
export function ehNivelDeEquipe(nivel: Nivel | null): boolean {
  return nivel === "admin" || nivel === "gerente" || nivel === "equipe" || nivel === "entregador";
}
