export type CandidatoLogin = {
  cpf: string;
  nome: string;
  deposito_id: string;
  deposito_nome: string;
};

export type RespostaLogin = {
  email?: string;
  /** Mais de um cadastro usa este celular: a tela de login pergunta qual é o do usuário. */
  candidatos?: CandidatoLogin[];
};

/**
 * Agrupa os cadastros de um mesmo celular por CPF.
 * Um cliente cadastrado em mais de um depósito aparece uma única vez; quando o
 * celular pertence a pessoas diferentes, todas viram opções de escolha — o
 * acesso nunca é bloqueado por isso.
 */
export function mapearCandidatos(rows: Array<Record<string, unknown>>): CandidatoLogin[] {
  const porCpf = new Map<string, CandidatoLogin>();
  for (const row of rows) {
    const cpf = String(row.cpf ?? "").replace(/\D/g, "");
    if (!cpf || porCpf.has(cpf)) continue;
    porCpf.set(cpf, {
      cpf,
      nome: String(row.nome ?? ""),
      deposito_id: String(row.deposito_id ?? ""),
      deposito_nome: String((row.depositos as { nome?: string } | null)?.nome ?? ""),
    });
  }
  return [...porCpf.values()];
}
