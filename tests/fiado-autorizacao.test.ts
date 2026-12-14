import { expect, test } from "bun:test";
import { fiadoAutorizado, mensagemCredito } from "../src/lib/fiado.shared";

test("fiado e Minha conta ficam desativados por padrão", () => {
  expect(fiadoAutorizado()).toBe(false);
  expect(fiadoAutorizado({})).toBe(false);
  expect(fiadoAutorizado({ pode_comprar_fiado: false })).toBe(false);
});
test("Minha conta só fica disponível com autorização explícita do depósito", () => {
  expect(fiadoAutorizado({ pode_comprar_fiado: true })).toBe(true);
  expect(fiadoAutorizado({ pode_comprar_fiado: null })).toBe(false);
});

test("autorização no Teste não autoriza a conta de Beto no Calmon", () => {
  const cadastros = {
    teste: { pode_comprar_fiado: true },
    calmon: { pode_comprar_fiado: false },
  };
  expect(fiadoAutorizado(cadastros.teste)).toBe(true);
  expect(fiadoAutorizado(cadastros.calmon)).toBe(false);
});

test("pagar mais do que deve avisa o crédito que o cliente vai ficar", () => {
  expect(mensagemCredito(23, 30)).toBe("O cliente vai ficar com R$ 7,00 de crédito");
  expect(mensagemCredito(0, 1234.5)).toBe("O cliente vai ficar com R$ 1.234,50 de crédito");
  // Quem já tem crédito (saldo negativo) fica com mais crédito.
  expect(mensagemCredito(-5, 10)).toBe("O cliente vai ficar com R$ 15,00 de crédito");
  // Conta em centavos: 0,1 + 0,2 pago sobre 0,3 devido não vira crédito.
  expect(mensagemCredito(0.3, 0.1 + 0.2)).toBeNull();
});

test("pagar até o que deve não pede confirmação", () => {
  expect(mensagemCredito(23, 23)).toBeNull();
  expect(mensagemCredito(23, 10)).toBeNull();
});
