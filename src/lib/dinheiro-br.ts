/**
 * Valor em reais digitado ou guardado como texto, em centavos arredondados. Aceita o formato
 * brasileiro ("R$ 1.234,56", "20,5", "1.234") e o ponto decimal do String de um número
 * ("1234.56", "12.5"). Com vírgula, ela é a decimal e os pontos são milhar; sem vírgula, um ponto
 * só seguido de 3 dígitos (ou vários pontos) é milhar, senão é decimal. Sem número: NaN.
 */
export function parseValorBR(texto: string): number {
  const limpo = String(texto ?? "").replace(/[^\d,.-]/g, "");
  if (!/\d/.test(limpo)) return Number.NaN;
  let normal: string;
  if (limpo.includes(",")) {
    if (limpo.indexOf(",") !== limpo.lastIndexOf(",")) return Number.NaN;
    normal = limpo.replace(/\./g, "").replace(",", ".");
  } else {
    const pontos = limpo.split(".").length - 1;
    const depois = pontos === 1 ? limpo.length - limpo.indexOf(".") - 1 : 0;
    normal = pontos > 1 || (pontos === 1 && depois === 3) ? limpo.replace(/\./g, "") : limpo;
  }
  const n = Number(normal);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : Number.NaN;
}

/**
 * Valor em reais no formato brasileiro ("R$ 1.234,56", com o espaço não separável do Intl), sem
 * depender dos dados de idioma do navegador: num ambiente sem o pt-BR, o toLocaleString caía no
 * ponto decimal ("R$ 0.00"). Arredonda para centavos; vazio/NaN vira R$ 0,00.
 */
export function formatarReais(valor: number | string | null | undefined): string {
  const n = Number(valor ?? 0);
  const centavos = Math.round((Number.isFinite(n) ? n : 0) * 100);
  const abs = Math.abs(centavos);
  const inteiro = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const resto = String(abs % 100).padStart(2, "0");
  return `${centavos < 0 ? "-" : ""}R$ ${inteiro},${resto}`;
}
