/**
 * Datas de relatório no fuso de São Paulo (spec do Bloco 2), inclusive o "hoje" padrão: a loja
 * fecha às 23h, quando em UTC já é o dia seguinte.
 */
const FUSO = "America/Sao_Paulo";
const diaSP = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" });
const horaSP = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  hourCycle: "h23",
});

/** O dia de hoje em São Paulo, `YYYY-MM-DD`. */
export function hojeSaoPaulo(agora: Date = new Date()): string {
  return diaSP.format(agora);
}

/** O primeiro dia do mês de hoje em São Paulo, `YYYY-MM-DD`. */
export function inicioDoMesSaoPaulo(agora: Date = new Date()): string {
  return hojeSaoPaulo(agora).slice(0, 8) + "01";
}

/** Diferença (ms) entre a hora de parede de São Paulo e o UTC no instante dado. */
function deslocamentoSP(instante: number): number {
  const p = Object.fromEntries(horaSP.formatToParts(new Date(instante)).map((x) => [x.type, x.value]));
  const parede = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return parede - instante;
}

/** O instante (ISO, UTC) da meia-noite de `data` (`YYYY-MM-DD`) em São Paulo. */
function meiaNoiteSaoPaulo(data: string): string {
  const [a, m, d] = data.split("-").map(Number);
  const utc = Date.UTC(a, m - 1, d);
  let instante = utc - deslocamentoSP(utc);
  instante = utc - deslocamentoSP(instante); // Corrige quando o deslocamento muda no meio do caminho.
  return new Date(instante).toISOString();
}

/**
 * Limites de um período de datas de São Paulo para filtrar colunas timestamptz:
 * `>= ini` e `< fimExclusivo` (a meia-noite do dia seguinte a `ate`).
 */
export function periodoSaoPaulo(de: string, ate: string): { ini: string; fimExclusivo: string } {
  const [a, m, d] = ate.split("-").map(Number);
  const seguinte = new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
  return { ini: meiaNoiteSaoPaulo(de), fimExclusivo: meiaNoiteSaoPaulo(seguinte) };
}
