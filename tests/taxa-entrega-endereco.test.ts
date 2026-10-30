import { describe, expect, test } from "bun:test";
import { avaliarTaxaDoEndereco } from "../src/lib/taxa-entrega-endereco";

const config = { logradouro: "Depósito", taxa_entrega_padrao: 5, faixa_1_km: 1, faixa_1_taxa: 7, faixa_2_km: 2, faixa_2_taxa: 10, faixa_3_km: 3, faixa_3_taxa: 12 };
describe("taxa de nova entrega pelo endereço selecionado", () => {
  test("trocar cliente altera a taxa sem reutilizar os R$ 5 antigos", async () => {
    const calcular = async (_: unknown, destino: { numero?: string | null }) => Number(destino.numero);
    expect((await avaliarTaxaDoEndereco(config, { logradouro: "Cliente A", numero: "1" }, calcular)).taxa).toBe(7);
    expect((await avaliarTaxaDoEndereco(config, { logradouro: "Cliente B", numero: "2" }, calcular)).taxa).toBe(10);
  });
  test("endereço além da maior faixa fica fora da área, sem taxa", async () => {
    expect(await avaliarTaxaDoEndereco(config, { logradouro: "Distante" }, async () => 4)).toEqual({ status: "fora", taxa: null, fora: true });
  });
  test("endereço sem distância calculável não recebe a taxa antiga", async () => {
    expect((await avaliarTaxaDoEndereco(config, { logradouro: "Não localizado" }, async () => null)).taxa).toBeNull();
  });
});