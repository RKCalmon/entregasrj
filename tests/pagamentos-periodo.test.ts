import { describe, expect, it } from "vitest";
import { periodoPagamentos } from "../src/lib/pagamentos";

describe("periodoPagamentos", () => {
  it("usa as duas datas escolhidas no calendário", () => {
    expect(periodoPagamentos(new Date(2026, 11, 5), new Date(2027, 1, 20))).toEqual({ inicio: "2026-12-05", fim: "2027-02-20" });
  });
  it("inverte período escolhido com o até antes do de", () => {
    expect(periodoPagamentos(new Date(2026, 2, 3), new Date(2026, 0, 1))).toEqual({ inicio: "2026-01-01", fim: "2026-03-03" });
  });
  it("aceita um período de um único dia", () => {
    expect(periodoPagamentos(new Date(2026, 11, 9), new Date(2026, 11, 9))).toEqual({ inicio: "2026-12-09", fim: "2026-12-09" });
  });
  it("não desloca a data para o dia anterior", () => {
    expect(periodoPagamentos(new Date(2026, 11, 9), new Date(2026, 11, 9))).toEqual({ inicio: "2026-12-09", fim: "2026-12-09" });
  });
});
