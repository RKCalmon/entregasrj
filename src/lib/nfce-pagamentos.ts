/** Código tPag da NFC-e para cada forma de pagamento do app. */
export const CODIGO_TPAG: Record<string, string> = {
  dinheiro: "01",
  credito: "03",
  debito: "04",
  fiado: "05",
  pix: "17",
};

export type ParteNfce = { forma: string; valor: number | string; estornado_em: string | null };
export type DetPag = { forma_pagamento: string; valor_pagamento: number };

/**
 * Os detPag da nota. Venda de uma forma só: um detPag com o total da nota (como sempre foi).
 * Venda dividida ("misto"): um detPag por parte não estornada de venda_pagamentos, cada uma com
 * o código da sua forma; sem parte válida, cai no detPag único "99".
 */
export function formasPagamentoNfce(formaVenda: string | null | undefined, total: number, partes: ParteNfce[]): DetPag[] {
  if (formaVenda === "misto") {
    const validas = partes.filter((p) => !p.estornado_em && Number(p.valor) > 0);
    if (validas.length > 0) {
      return validas.map((p) => ({ forma_pagamento: CODIGO_TPAG[p.forma] ?? "99", valor_pagamento: Number(p.valor) }));
    }
    return [{ forma_pagamento: "99", valor_pagamento: total }];
  }
  return [{ forma_pagamento: CODIGO_TPAG[formaVenda ?? ""] ?? "99", valor_pagamento: total }];
}

/**
 * vTroco da nota: quanto a soma dos detPag passa do total da nota (vNF), em centavos. A venda
 * dividida manda as partes de venda_pagamentos, que somam vendas.total (com a taxa de serviço),
 * e o vNF não tem a taxa: o excesso vai como troco. Sem excesso, 0 (o campo não vai).
 */
export function valorTrocoNfce(pagamentos: DetPag[], totalNota: number): number {
  const pago = pagamentos.reduce((s, p) => s + Math.round(p.valor_pagamento * 100), 0);
  const excesso = pago - Math.round(totalNota * 100);
  return excesso > 0 ? excesso / 100 : 0;
}
