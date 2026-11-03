/** Subtítulo impresso abaixo dos itens pedidos pela tag "Bebidas sem gelo". */
export const SUBTITULO_SEM_GELO = "*** NATURAL (SEM GELO) ***";

/** Só a tag "Bebidas sem gelo" recebe o subtítulo. */
export function ehTagSemGelo(tag: { nome?: string | null; modo_preco?: string | null } | null | undefined): boolean {
  if (!tag) return false;
  const nome = (tag.nome ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return nome.includes("sem gelo");
}
