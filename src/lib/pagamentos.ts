const p = (n: number) => String(n).padStart(2, "0");

/** Data no formato YYYY-MM-DD, no fuso local do navegador. */
function dataISO(d: Date) {
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Intervalo de datas (YYYY-MM-DD) entre as duas datas escolhidas no calendário.
 * Se o "até" for anterior ao "de", as duas pontas são trocadas.
 */
export function periodoPagamentos(de: Date, ate: Date) {
  const [ini, fim] = de.getTime() > ate.getTime() ? [ate, de] : [de, ate];
  return { inicio: dataISO(ini), fim: dataISO(fim) };
}
