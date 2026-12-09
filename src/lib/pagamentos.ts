export type DataPeriodo = { d: number; m: number; a: number };

/** Último dia válido (28-31) de um mês (1-12) em um ano. */
export function diasDoMes(a: number, m: number) {
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

const ordem = (x: DataPeriodo) => x.a * 372 + (x.m - 1) * 31 + (x.d - 1);

const ajustar = (x: DataPeriodo): DataPeriodo => ({
  a: x.a,
  m: x.m,
  d: Math.min(Math.max(1, Math.round(x.d) || 1), diasDoMes(x.a, x.m)),
});

/**
 * Intervalo de datas (YYYY-MM-DD) entre duas datas completas (dia, mês e ano).
 * Os dias inválidos para o mês são ajustados para o último dia dele e, se o
 * usuário digitou o período ao contrário, as duas pontas são trocadas.
 */
export function periodoPagamentos(dDe: number, mDe: number, aDe: number, dAte: number, mAte: number, aAte: number) {
  let ini = ajustar({ d: dDe, m: mDe, a: aDe });
  let fim = ajustar({ d: dAte, m: mAte, a: aAte });
  if (ordem(ini) > ordem(fim)) [ini, fim] = [fim, ini];
  const p = (n: number) => String(n).padStart(2, "0");
  return { inicio: `${ini.a}-${p(ini.m)}-${p(ini.d)}`, fim: `${fim.a}-${p(fim.m)}-${p(fim.d)}` };
}
