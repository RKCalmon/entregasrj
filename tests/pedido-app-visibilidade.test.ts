import { expect, test } from "bun:test";
import { pedidoAppSemVendaVisivel } from "../src/lib/pedido-app-visibilidade";
test("pendente permanece no histórico", () => {
  expect(pedidoAppSemVendaVisivel({ status: "pendente" }, [])).toBe(true);
});
test("convertido sem venda legada nunca desaparece", () => {
  expect(pedidoAppSemVendaVisivel({ status: "convertido", venda_id: null }, [])).toBe(true);
});
test("mantém snapshot se venda vinculada não carregou", () => {
  expect(pedidoAppSemVendaVisivel({ status: "convertido", venda_id: "venda1" }, [{ id: "outra" }])).toBe(true);
});
test("retira snapshot somente quando venda vinculada aparece", () => {
  expect(pedidoAppSemVendaVisivel({ status: "convertido", venda_id: "venda1" }, [{ id: "venda1" }])).toBe(false);
});