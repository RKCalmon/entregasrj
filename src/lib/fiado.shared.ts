export function fiadoAutorizado(cliente?: { pode_comprar_fiado?: boolean | null } | null): boolean {
  return cliente?.pode_comprar_fiado === true;
}

/**
 * Pagar mais do que deve vira crédito do cliente: a tela pede confirmação com este texto.
 * Conta em centavos. Devolve null quando o pagamento não passa do saldo devedor.
 */
export function mensagemCredito(saldoDevedor: number, valorPago: number): string | null {
  const credito = Math.round(valorPago * 100) - Math.round(saldoDevedor * 100);
  if (credito <= 0) return null;
  const x = (credito / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `O cliente vai ficar com R$ ${x} de crédito`;
}
