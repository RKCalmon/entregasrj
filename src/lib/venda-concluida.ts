type EntregaStatus = { status?: string | null };

/**
 * Venda que entra nos totais das telas: balcão e mesa sempre; entrega só com a entrega
 * concluída (a mesma regra de relatorio_vendas_periodo, 0060). entregas.venda_id é único, então o
 * PostgREST devolve o embed `entrega:entregas(status)` como objeto; a lista também é aceita.
 */
export function vendaConcluida(v: { tipo?: string | null; entrega?: EntregaStatus | EntregaStatus[] | null }): boolean {
  if (v.tipo !== "entrega") return true;
  const entrega = Array.isArray(v.entrega) ? v.entrega[0] : v.entrega;
  return entrega?.status === "entregue";
}
