import { describe, expect, test } from "bun:test";
import { partesDoRecibo, reciboCancelado } from "../src/lib/recibo-pagamentos";

const t = (h: string) => `2026-12-14T${h}:00.123456+00:00`;
const parte = (id: string, estornado_em: string | null) => ({ id, forma: "pix" as const, valor: 10, valor_recebido: null, estornado_em });

describe("partes de pagamento do cupom", () => {
  test("venda finalizada mostra só as partes ativas", () => {
    const partes = [parte("velha", t("10:00")), parte("nova", null)];
    expect(partesDoRecibo({ status: "finalizada", cancelada_em: null }, partes).map((p) => p.id)).toEqual(["nova"]);
  });

  test("venda cancelada mostra as partes estornadas pelo próprio cancelamento", () => {
    // "velha" foi estornada no Voltar (10:00); "dinheiro" e "pix" no cancelamento (11:00).
    const partes = [parte("velha", t("10:00")), parte("dinheiro", t("11:00")), parte("pix", t("11:00"))];
    expect(partesDoRecibo({ status: "cancelada", cancelada_em: t("11:00") }, partes).map((p) => p.id)).toEqual(["dinheiro", "pix"]);
  });

  test("venda reaberta e depois cancelada (já sem parte ativa) não mostra pagamento", () => {
    const partes = [parte("velha", t("10:00"))];
    expect(partesDoRecibo({ status: "cancelada", cancelada_em: t("11:00") }, partes)).toEqual([]);
  });

  test("só a venda cancelada leva a marca de cancelada", () => {
    expect(reciboCancelado({ status: "cancelada" })).toBe(true);
    expect(reciboCancelado({ status: "finalizada" })).toBe(false);
    expect(reciboCancelado(null)).toBe(false);
  });
});
