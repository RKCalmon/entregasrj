type ResultadoOperacao = { error: { code?: string; message: string } | null };

/** Só conflitos de histórico permitem inativação; falhas de permissão não. */
export async function removerProdutoPreservandoHistorico(operacoes: {
  excluir: () => PromiseLike<ResultadoOperacao>;
  inativar: () => PromiseLike<ResultadoOperacao>;
}): Promise<"excluido" | "inativado"> {
  const exclusao = await operacoes.excluir();
  if (!exclusao.error) return "excluido";
  if (exclusao.error.code !== "23503") throw new Error(exclusao.error.message);
  const inativacao = await operacoes.inativar();
  if (inativacao.error) throw new Error(inativacao.error.message);
  return "inativado";
}