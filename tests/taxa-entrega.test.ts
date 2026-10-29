import { describe, expect, test } from "bun:test";
import { avaliarTaxaEntrega } from "../src/lib/taxa-entrega";

const faixas = [{ km: 2, taxa: 4 }, { km: 1, taxa: 7 }, { km: 3, taxa: 9 }];
describe("taxa por distância do pedido", () => {
  test("cobra a faixa correspondente, nunca os R$ 5 antigos", () => {
    expect(avaliarTaxaEntrega(1.5, faixas, 5, 20).taxa).toBe(4);
    expect(avaliarTaxaEntrega(2.5, faixas, 5, 20).taxa).toBe(9);
  });
  test("fora da maior distância não exibe nem adiciona taxa", () => {
    expect(avaliarTaxaEntrega(3.01, faixas, 5, 20)).toEqual({ status: "fora", taxa: null, fora: true });
  });
  test("distância ainda desconhecida não inventa R$ 5", () => {
    expect(avaliarTaxaEntrega(null, faixas, 5, 20)).toEqual({ status: "indisponivel", taxa: null, fora: false });
  });
  test("ordena as faixas por distância e inclui o limite exato", () => {
    expect(avaliarTaxaEntrega(1, faixas, 5).taxa).toBe(7);
    expect(avaliarTaxaEntrega(3, faixas, 5).taxa).toBe(9);
  });
  test("reavalia taxas alteradas sem manter a anterior", () => {
    expect(avaliarTaxaEntrega(1.5, [{ km: 2, taxa: 12 }], 5).taxa).toBe(12);
  });
});