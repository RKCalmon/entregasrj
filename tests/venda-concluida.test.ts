import { expect, test } from "bun:test";
import { vendaConcluida } from "../src/lib/venda-concluida";

// entregas.venda_id é único (uma entrega por venda): o PostgREST devolve o embed
// `entrega:entregas(status)` como objeto, não como lista.
test("entrega concluída conta quando o embed vem como objeto (um-para-um)", () => {
  expect(vendaConcluida({ tipo: "entrega", entrega: { status: "entregue" } })).toBe(true);
});

test("entrega concluída conta quando o embed vem como lista", () => {
  expect(vendaConcluida({ tipo: "entrega", entrega: [{ status: "entregue" }] })).toBe(true);
});

test("entrega ainda na rua, cancelada ou sem linha de entrega não conta", () => {
  expect(vendaConcluida({ tipo: "entrega", entrega: { status: "em_rota" } })).toBe(false);
  expect(vendaConcluida({ tipo: "entrega", entrega: { status: "cancelada" } })).toBe(false);
  expect(vendaConcluida({ tipo: "entrega", entrega: null })).toBe(false);
  expect(vendaConcluida({ tipo: "entrega", entrega: [] })).toBe(false);
});

test("balcão e mesa contam sem entrega", () => {
  expect(vendaConcluida({ tipo: "balcao", entrega: null })).toBe(true);
  expect(vendaConcluida({ tipo: "mesa" })).toBe(true);
});
