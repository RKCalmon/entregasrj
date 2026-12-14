import { MSG_MUITAS_TENTATIVAS, chaveDeLimite, ipDaRequisicao } from './auth-login.shared';

/** Limites das buscas públicas e da entrada pelo candidato, por janela de 1 minuto. */
export const LIMITE_POR_IP = 10;
export const LIMITE_POR_ALVO = 5;
export const JANELA_LIMITE_SEG = 60;

/** Cabeçalhos da requisição atual (TanStack Start); sem requisição, nenhum (o IP vira "desconhecido"). */
export async function cabecalhosDaRequisicao(): Promise<Headers | undefined> {
  try {
    const { getRequest } = await import('@tanstack/react-start/server');
    return getRequest()?.headers;
  } catch {
    return undefined;
  }
}

/**
 * Conta uma tentativa em cada chave (consumir_limite, só service_role) e recusa com
 * "Muitas tentativas…" se qualquer uma passou do limite. Falha ao contar também recusa:
 * o limite nunca é pulado.
 */
export async function consumirLimites(admin: any, chaves: Array<{ chave: string; max: number }>): Promise<void> {
  const resultados = await Promise.all(chaves.map(({ chave, max }) =>
    admin.rpc('consumir_limite', { _chave: chave, _max: max, _janela_seg: JANELA_LIMITE_SEG })));
  if (resultados.some((r: any) => r.error)) throw new Error('Não foi possível conferir as tentativas. Tente novamente.');
  if (resultados.some((r: any) => r.data !== true)) throw new Error(MSG_MUITAS_TENTATIVAS);
}

/** Limite por IP (10/min) e por celular (5/min) de uma busca pública. */
export async function exigirLimiteDaBusca(admin: any, headers: Headers | undefined, celular: string, acao: string): Promise<void> {
  await consumirLimites(admin, [
    { chave: chaveDeLimite('ip', ipDaRequisicao(headers), acao), max: LIMITE_POR_IP },
    { chave: chaveDeLimite('cel', celular, acao), max: LIMITE_POR_ALVO },
  ]);
}
