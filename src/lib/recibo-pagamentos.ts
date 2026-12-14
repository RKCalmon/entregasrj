/** Uma parte de venda_pagamentos como o cupom a recebe (com estornado_em). */
export type ParteDoRecibo = {
  id: string;
  forma: string;
  valor: number;
  valor_recebido: number | null;
  estornado_em: string | null;
};

/**
 * Partes mostradas no cupom. Finalizada: as ativas. Cancelada: as que o próprio cancelamento
 * estornou — o banco grava estornado_em e cancelada_em na mesma transação (now()), então os dois
 * são iguais; as estornadas antes por um "Voltar" não aparecem.
 */
export function partesDoRecibo<P extends ParteDoRecibo>(
  venda: { status: string; cancelada_em?: string | null },
  partes: P[],
): P[] {
  if (venda.status === "cancelada") {
    if (!venda.cancelada_em) return [];
    const quando = Date.parse(venda.cancelada_em);
    return partes.filter((p) => p.estornado_em != null
      && (p.estornado_em === venda.cancelada_em || Date.parse(p.estornado_em) === quando));
  }
  return partes.filter((p) => !p.estornado_em);
}

/** O cupom da venda cancelada leva a marca "VENDA CANCELADA": a reimpressão não vale como recibo. */
export function reciboCancelado(venda: { status?: string | null } | null | undefined): boolean {
  return venda?.status === "cancelada";
}
