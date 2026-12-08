/** Intervalo de datas (YYYY-MM-DD) do primeiro dia do mês inicial ao último dia do mês final. */
export function periodoPagamentos(mDe: number, aDe: number, mAte: number, aAte: number) {
  let ini = { m: mDe, a: aDe }, fim = { m: mAte, a: aAte };
  if (aDe * 12 + mDe > aAte * 12 + mAte) [ini, fim] = [fim, ini];
  const ultimo = new Date(Date.UTC(fim.a, fim.m, 0)).getUTCDate();
  const p = (n: number) => String(n).padStart(2, "0");
  return { inicio: `${ini.a}-${p(ini.m)}-01`, fim: `${fim.a}-${p(fim.m)}-${p(ultimo)}` };
}
