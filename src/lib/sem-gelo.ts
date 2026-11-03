/** Subtítulo impresso abaixo dos itens pedidos pela tag "Bebidas sem gelo". */
export const SUBTITULO_SEM_GELO = "*** NATURAL (SEM GELO) ***";

/** A tag "Bebidas sem gelo" é a que cobra o preço de estabelecimento (modo "deposito"). */
export function ehTagSemGelo(tag: { nome?: string | null; modo_preco?: string | null } | null | undefined): boolean {
  if (!tag) return false;
  const nome = (tag.nome ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return nome.includes("sem gelo") || (tag.modo_preco === "deposito" && !nome.includes("gelad"));
}
