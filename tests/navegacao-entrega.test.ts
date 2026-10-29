import { expect, test } from "bun:test";
import { enderecoNavegacao, linkNavegacao } from "../src/lib/navegacao-entrega";

const destino = { logradouro: "Rua São José", numero: "123", bairro: "Centro", cidade: "Rio de Janeiro", uf: "RJ", cep: "20010-020" };
test("Google Maps recebe o destino completo e solicita navegação", () => {
  const url = new URL(linkNavegacao("google", destino) ?? "");
  expect(url.origin).toBe("https://www.google.com");
  expect(url.searchParams.get("destination")).toBe("Rua São José, 123, Centro, Rio de Janeiro, RJ, 20010-020, Brasil");
  expect(url.searchParams.get("dir_action")).toBe("navigate");
  expect(url.searchParams.get("travelmode")).toBe("driving");
});
test("Waze recebe o mesmo destino e inicia navegação", () => {
  const url = new URL(linkNavegacao("waze", destino) ?? "");
  expect(url.origin).toBe("https://www.waze.com");
  expect(url.pathname).toBe("/ul");
  expect(url.searchParams.get("q")).toBe(enderecoNavegacao(destino));
  expect(url.searchParams.get("navigate")).toBe("yes");
});
test("não abre navegação sem endereço", () => {
  expect(linkNavegacao("google", { cidade: "Rio de Janeiro" })).toBeNull();
  expect(linkNavegacao("waze", { logradouro: " " })).toBeNull();
});