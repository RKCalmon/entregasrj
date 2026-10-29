export interface FaixaEntrega { km: number; taxa: number }
export type AvaliacaoEntrega =
  | { status: "disponivel"; taxa: number; fora: false }
  | { status: "fora"; taxa: null; fora: true }
  | { status: "indisponivel"; taxa: null; fora: false };

/** Faixas ativas substituem integralmente a taxa e o limite legados. */
export function avaliarTaxaEntrega(
  distancia: number | null,
  faixas: FaixaEntrega[],
  taxaLegada = 0,
  limiteLegado = 0,
): AvaliacaoEntrega {
  const ordenadas = faixas.filter((f) => Number.isFinite(f.km) && f.km > 0)
    .slice().sort((a, b) => a.km - b.km);
  if (ordenadas.length === 0 && limiteLegado <= 0) {
    return { status: "disponivel", taxa: taxaLegada, fora: false };
  }
  if (distancia === null || !Number.isFinite(distancia) || distancia < 0) {
    return { status: "indisponivel", taxa: null, fora: false };
  }
  if (ordenadas.length > 0) {
    const faixa = ordenadas.find((f) => distancia <= f.km);
    return faixa ? { status: "disponivel", taxa: faixa.taxa, fora: false }
      : { status: "fora", taxa: null, fora: true };
  }
  return distancia > limiteLegado ? { status: "fora", taxa: null, fora: true }
    : { status: "disponivel", taxa: taxaLegada, fora: false };
}