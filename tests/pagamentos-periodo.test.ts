import { describe, expect, it } from "vitest";
import { diasDoMes, periodoPagamentos } from "../src/lib/pagamentos";

describe("periodoPagamentos", () => {
  it("usa o dia escolhido nas duas pontas do período", () => {
    expect(periodoPagamentos(5, 12, 2026, 20, 2, 2027)).toEqual({ inicio: "2026-12-05", fim: "2027-02-20" });
  });
  it("inverte períodos digitados ao contrário", () => {
    expect(periodoPagamentos(3, 3, 2026, 1, 1, 2026)).toEqual({ inicio: "2026-01-01", fim: "2026-03-03" });
  });
  it("ajusta dia inválido para o último dia do mês", () => {
    expect(periodoPagamentos(31, 2, 2026, 31, 2, 2026)).toEqual({ inicio: "2026-02-28", fim: "2026-02-28" });
  });
  it("aceita um período de um único dia", () => {
    expect(periodoPagamentos(9, 12, 2026, 9, 12, 2026)).toEqual({ inicio: "2026-12-09", fim: "2026-12-09" });
  });
});

describe("diasDoMes", () => {
  it("dá 29 dias em fevereiro de ano bissexto", () => {
    expect(diasDoMes(2028, 2)).toBe(29);
  });
  it("dá 31 dias em dezembro", () => {
    expect(diasDoMes(2026, 12)).toBe(31);
  });
});
