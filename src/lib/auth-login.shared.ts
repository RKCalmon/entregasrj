export type TipoIdentificador = "cpf" | "telefone";

export type CandidatoLogin = {
  /** CPF (11 dígitos) ou celular (10-11 dígitos) que identifica a conta de acesso. */
  identificador: string;
  tipo: TipoIdentificador;
  cpf: string;
  nome: string;
  deposito_id: string;
  deposito_nome: string;
  email?: string;
};

export type RespostaLogin = {
  email?: string;
  /** Mais de um cadastro usa este celular: a tela de login pergunta qual é o do usuário. */
  candidatos?: CandidatoLogin[];
};

/**
 * Monta o e-mail sintético da conta de auth a partir do identificador.
 * Celular sempre leva o prefixo "tel" — um celular de 11 dígitos (DDD + 9xxxx)
 * nunca pode ser confundido com um CPF.
 */
export function emailDeIdentificador(identificador: string, tipo: TipoIdentificador): string {
  const d = identificador.replace(/\D/g, "");
  return tipo === "cpf" ? `${d}@gestao.local` : `tel${d}@gestao.local`;
}

/**
 * Agrupa os cadastros de um mesmo celular por identificador de acesso
 * (CPF quando informado, celular quando o cliente não tem CPF).
 * Um cliente cadastrado em mais de um estabelecimento aparece uma única vez; quando o
 * celular pertence a pessoas diferentes, todas viram opções de escolha — o
 * acesso nunca é bloqueado por isso.
 */
export function mapearCandidatos(rows: Array<Record<string, unknown>>): CandidatoLogin[] {
  const porIdent = new Map<string, CandidatoLogin>();
  for (const row of rows) {
    const cpf = String(row.cpf ?? "").replace(/\D/g, "");
    const telefone = String(row.telefone ?? "").replace(/\D/g, "");
    const whatsapp = String(row.whatsapp ?? "").replace(/\D/g, "");
    const email = typeof row.email_acesso === 'string' ? row.email_acesso : undefined;
    const cpfAcesso = email?.match(/^(\d{11})@gestao\.local$/)?.[1];
    const telefoneAcesso = email?.match(/^tel(\d{10,11})@gestao\.local$/)?.[1];
    const tipo: TipoIdentificador = cpfAcesso || (!telefoneAcesso && cpf) ? "cpf" : "telefone";
    const identificador = cpfAcesso || telefoneAcesso || cpf || telefone || whatsapp;
    const chave = email || `${tipo}:${identificador}`;
    if (!identificador || porIdent.has(chave)) continue;
    porIdent.set(chave, {
      identificador,
      tipo,
      cpf,
      nome: String(row.nome ?? ""),
      deposito_id: String(row.deposito_id ?? ""),
      deposito_nome: String((row.depositos as { nome?: string } | null)?.nome ?? ""),
      ...(email ? { email } : {}),
    });
  }
  return [...porIdent.values()];
}
