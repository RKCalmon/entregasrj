import { describe, expect, test } from "bun:test";
import { podeReceberEntregas } from "../src/lib/disponibilidade-entregas";

describe("disponibilidade de entregas", () => {
  test("entregas vêm habilitadas por padrão", () => {
    expect(podeReceberEntregas(true)).toBe(true);
  });
  test("caixa fechado impede entregas mesmo com controle habilitado", () => {
    expect(podeReceberEntregas(false, true)).toBe(false);
  });
  test("controle pausado impede entregas mesmo com caixa aberto", () => {
    expect(podeReceberEntregas(true, false)).toBe(false);
  });
});