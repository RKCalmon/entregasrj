import { supabase } from "@/integrations/supabase/client";
import type { Nivel } from "@/lib/acesso.shared";

/** Linha de equipe_resumo() (0051): a equipe da loja ativa sem CPF, endereço nem salário. */
export type MembroEquipe = {
  id: string;
  nome: string;
  cargo_id: string | null;
  cargo_nome: string | null;
  nivel: Nivel | null;
  ativo: boolean;
  user_id: string | null;
};

/**
 * A equipe da loja ativa, para quem é da equipe (admin, gerente, equipe ou Master). Desde 0051
 * só o gerente lê funcionarios; a equipe escolhe o entregador, imprime o recibo e vê o
 * operador do caixa por aqui. Fora da equipe volta vazio. Erros sobem.
 */
export async function buscarEquipeResumo(): Promise<MembroEquipe[]> {
  // TODO(Task 11): equipe_resumo (0051) entra nos tipos gerados na regeneração.
  const rpc = supabase as unknown as {
    rpc: (fn: "equipe_resumo") => PromiseLike<{ data: MembroEquipe[] | null; error: Error | null }>;
  };
  const { data, error } = await rpc.rpc("equipe_resumo");
  if (error) throw error;
  return data ?? [];
}

/** Nome de cada membro pelo id do cadastro (ex.: entregas.entregador_id). */
export function nomesPorFuncionario(equipe: MembroEquipe[]): Map<string, string> {
  return new Map(equipe.map((f) => [f.id, f.nome]));
}
