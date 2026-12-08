import { describe, expect, it } from "vitest";
import { periodoPagamentos } from "../src/lib/pagamentos";
describe("periodoPagamentos", () => {
  it("cobre do 1º dia ao último dia do mês final", () => {
    expect(periodoPagamentos(12, 2026, 2, 2027)).toEqual({ inicio: "2026-12-01", fim: "2027-02-28" });
  });
  it("inverte períodos digitados ao contrário", () => {
    expect(periodoPagamentos(3, 2026, 1, 2026)).toEqual({ inicio: "2026-01-01", fim: "2026-03-31" });
  });
});
