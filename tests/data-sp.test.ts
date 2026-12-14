import { expect, test } from "bun:test";
import { hojeSaoPaulo, inicioDoMesSaoPaulo, periodoSaoPaulo } from "../src/lib/data-sp";

test("hojeSaoPaulo: 01:30 UTC ainda é o dia anterior em São Paulo", () => {
  expect(hojeSaoPaulo(new Date("2026-12-15T01:30:00Z"))).toBe("2026-12-14");
});

test("hojeSaoPaulo: 03:00 UTC já é o dia seguinte em São Paulo", () => {
  expect(hojeSaoPaulo(new Date("2026-12-15T03:00:00Z"))).toBe("2026-12-15");
});

test("inicioDoMesSaoPaulo: virada do ano em UTC ainda é dezembro em São Paulo", () => {
  expect(inicioDoMesSaoPaulo(new Date("2027-01-01T02:00:00Z"))).toBe("2026-12-01");
});

test("periodoSaoPaulo: limites do período em instantes de São Paulo, fim exclusivo", () => {
  const p = periodoSaoPaulo("2026-12-01", "2026-12-14");
  expect(new Date(p.ini).toISOString()).toBe("2026-12-01T03:00:00.000Z");
  expect(new Date(p.fimExclusivo).toISOString()).toBe("2026-12-15T03:00:00.000Z");
});

test("periodoSaoPaulo: fim no último dia do mês passa para o dia 1 do mês seguinte", () => {
  const p = periodoSaoPaulo("2026-12-31", "2026-12-31");
  expect(new Date(p.fimExclusivo).toISOString()).toBe("2027-01-01T03:00:00.000Z");
});
