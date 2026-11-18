export function telefoneClienteMudou(telefone: string, original: string | null) {
  return original === null || telefone.replace(/\D/g, "") !== original.replace(/\D/g, "");
}