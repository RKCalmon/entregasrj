/** A copied WhatsApp follows the phone; an independently supplied number does not. */
export function atualizarTelefone<T extends { telefone: string | null; whatsapp: string | null }>(anterior: T, telefone: string): T {
  const digits = (value: string | null) => (value ?? '').replace(/\D/g, '');
  const acompanha = !!digits(anterior.telefone) && digits(anterior.whatsapp) === digits(anterior.telefone);
  return { ...anterior, telefone, whatsapp: acompanha ? telefone : anterior.whatsapp };
}