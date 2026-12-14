import { nivelAtende, nivelDe, type Nivel } from "@/lib/acesso.shared";

/**
 * Nível na loja ativa (meu_nivel), Master (sou_master), entregador em qualquer loja
 * (sou_entregador, R33) e o cargo da pessoa na loja ativa.
 */
export type Acesso = { nivel: Nivel | null; master: boolean; entregador: boolean; cargoNome: string | null };

/** O que a consulta de acesso precisa do banco; separado para o teste usar um servidor falso. */
export type ServidorDeAcesso = {
  rpc: (fn: "meu_nivel" | "sou_master" | "sou_entregador") => PromiseLike<{ data: unknown; error: Error | null }>;
  /** profiles.deposito_ativo_id como está gravado agora no servidor. */
  lojaGravadaNoPerfil: (uid: string) => Promise<string | null>;
  equipeResumo: () => Promise<Array<{ user_id: string | null; ativo: boolean; cargo_nome: string | null }>>;
};

/**
 * A loja gravada no perfil mudou enquanto o nível era buscado: o resultado é de outra loja e
 * não pode ficar no cache desta. A tela trata como "ainda carregando", nunca como falha.
 */
export class LojaMudouDuranteConsulta extends Error {
  constructor(readonly esperada: string | null, readonly gravada: string | null) {
    super("A loja ativa mudou durante a consulta do nível de acesso.");
    this.name = "LojaMudouDuranteConsulta";
  }
}

export const chaveDoAcesso = (uid: string | undefined, loja: string | null) => ["auth-nivel", uid, loja] as const;

/**
 * Busca o nível para a loja `lojaEsperada` (a da chave do cache). meu_nivel lê a loja no
 * servidor, então depois da troca de loja a chave antiga, revalidada pelo invalidateQueries,
 * receberia o nível da loja nova. Por isso a loja gravada no perfil é lida DEPOIS do nível:
 * se não for a da chave, o resultado é descartado (erro LojaMudouDuranteConsulta) e o cache da
 * chave mantém o nível que já tinha.
 */
export async function carregarAcessoDaLoja(s: ServidorDeAcesso, uid: string, lojaEsperada: string | null): Promise<Acesso> {
  const [nivelRes, masterRes, entregadorRes] = await Promise.all([
    s.rpc("meu_nivel"), s.rpc("sou_master"), s.rpc("sou_entregador"),
  ]);
  // Falha na consulta não é "sem nível": o erro sobe e a tela mostra a falha (AGENTS.md).
  if (nivelRes.error) throw nivelRes.error;
  if (masterRes.error) throw masterRes.error;
  if (entregadorRes.error) throw entregadorRes.error;
  const gravada = await s.lojaGravadaNoPerfil(uid);
  if (gravada !== lojaEsperada) throw new LojaMudouDuranteConsulta(lojaEsperada, gravada);
  const nivel = nivelDe(nivelRes.data);
  const master = masterRes.data === true;
  const entregador = entregadorRes.data === true;
  // O cargo exibido é o do cadastro de equipe na loja ativa (equipe_resumo, sem ler
  // funcionarios). É só aparência: se falhar, fica sem nome e o acesso segue.
  let cargoNome: string | null = null;
  if (nivelAtende(nivel, "equipe", master)) {
    try {
      const equipe = await s.equipeResumo();
      cargoNome = equipe.find((f) => f.user_id === uid && f.ativo)?.cargo_nome ?? null;
    } catch (erro) {
      console.warn("Nome do cargo indisponível.", erro);
    }
  }
  return { nivel, master, entregador, cargoNome };
}
