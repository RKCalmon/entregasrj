import { describe, expect, test } from "bun:test";
import { formatarReais, parseValorBR } from "../src/lib/dinheiro-br";

describe("valor em reais digitado", () => {
  test("aceita milhar com ponto e centavos com vírgula", () => {
    expect(parseValorBR("1.234,56")).toBe(1234.56);
    expect(parseValorBR("R$ 1.234,56")).toBe(1234.56);
    expect(parseValorBR("12.345.678,9")).toBe(12345678.9);
  });
  test("aceita vírgula sem milhar e número inteiro", () => {
    expect(parseValorBR("20,5")).toBe(20.5);
    expect(parseValorBR("20")).toBe(20);
  });
  test("ponto com 3 dígitos depois é milhar", () => {
    expect(parseValorBR("1.234")).toBe(1234);
  });
  test("ponto decimal (o String de um número) continua valendo", () => {
    expect(parseValorBR("1234.56")).toBe(1234.56);
    expect(parseValorBR("12.5")).toBe(12.5);
    expect(parseValorBR(String(0.1 + 0.2))).toBe(0.3);
  });
  test("vazio ou texto sem número dá NaN", () => {
    expect(Number.isNaN(parseValorBR(""))).toBe(true);
    expect(Number.isNaN(parseValorBR("abc"))).toBe(true);
    expect(Number.isNaN(parseValorBR("1,2,3"))).toBe(true);
  });
  test("arredonda para centavos", () => {
    expect(parseValorBR("10,006")).toBe(10.01);
  });
});

describe("formatarReais", () => {
  test("vírgula decimal e ponto de milhar, igual ao Intl pt-BR", () => {
    const intl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    for (const n of [0, 0.5, 1, 198.5, 1234.56, 1234567.891, -767.54, 0.005, 999.999]) expect(formatarReais(n)).toBe(intl(n));
    expect(formatarReais(198.5)).toBe("R$ 198,50");
    expect(formatarReais(null)).toBe("R$ 0,00");
    expect(formatarReais("12.3")).toBe("R$ 12,30");
    expect(formatarReais(Number.NaN)).toBe("R$ 0,00");
  });
});
