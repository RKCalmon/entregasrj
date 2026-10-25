import { expect, test } from "bun:test";
import { fiadoAutorizado } from "../src/lib/fiado.shared";

test("fiado e Minha conta ficam desativados por padrão", () => {
  expect(fiadoAutorizado()).toBe(false);
  expect(fiadoAutorizado({})).toBe(false);
  expect(fiadoAutorizado({ pode_comprar_fiado: false })).toBe(false);
});
test("Minha conta só fica disponível com autorização explícita do depósito", () => {
  expect(fiadoAutorizado({ pode_comprar_fiado: true })).toBe(true);
  expect(fiadoAutorizado({ pode_comprar_fiado: null })).toBe(false);
});