import { describe, expect, test } from "bun:test";
import { taxaDaVendaEntrega } from "../src/lib/taxa-venda.server";
import { MSG_FORA_DA_AREA } from "../src/lib/taxa-mudou.shared";

const LOJA = { logradouro: "Rua da Loja", numero: "1", bairro: "Centro", cidade: "Rio", uf: "RJ" };
const CONFIG = { ...LOJA, taxa_entrega_padrao: 7, faixa_1_km: 3, faixa_1_taxa: 5, faixa_2_km: 6, faixa_2_taxa: 9 };
const ENDERECO = { logradouro: "Rua Cliente", numero: "50", bairro: "Lapa", cidade: "Rio", uf: "RJ" };
const distancia = (km: number | null) => async () => km;

describe("Taxa da entrega da equipe (servidor)", () => {
  test("distância dentro da faixa: taxa calculada", async () => {
    expect(await taxaDaVendaEntrega(CONFIG, ENDERECO, distancia(2))).toEqual({ taxa: 5, calculada: true });
  });
  test("sem geocodificação: taxa padrão só sugerida", async () => {
    expect(await taxaDaVendaEntrega(CONFIG, ENDERECO, distancia(null))).toEqual({ taxa: 7, calculada: false });
  });
  test("sem geocodificação e sem taxa padrão: zero, sem a maior faixa", async () => {
    expect(await taxaDaVendaEntrega({ ...CONFIG, taxa_entrega_padrao: 0 }, ENDERECO, distancia(null))).toEqual({ taxa: 0, calculada: false });
  });
  test("acima da última faixa: fora da área", async () => {
    await expect(taxaDaVendaEntrega(CONFIG, ENDERECO, distancia(10))).rejects.toThrow(MSG_FORA_DA_AREA);
  });
});
