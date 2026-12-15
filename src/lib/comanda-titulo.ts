/** Limite do texto livre da comanda (vendas.comanda_nome, 0074). */
export const COMANDA_NOME_MAX = 40;

type ComandaIdentificada = {
  mesa_numero?: number | null;
  comanda_nome?: string | null;
  cliente?: { nome?: string | null } | null;
};

/** Título da comanda: a mesa, senão o texto livre, senão o nome do cliente. */
export function tituloDaComanda(c: ComandaIdentificada): string {
  if (c.mesa_numero) return `Mesa ${c.mesa_numero}`;
  if (c.comanda_nome?.trim()) return c.comanda_nome.trim();
  return c.cliente?.nome ?? "Comanda";
}

/** Texto livre como a comparação de "já existe aberta": sem espaços nas pontas e sem caixa. */
export function chaveDaComanda(texto: string | null | undefined): string {
  return (texto ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}
