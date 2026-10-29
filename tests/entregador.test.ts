import { describe, expect, it } from "vitest";
import { cargoEntregador, STATUS_ENTREGAS_ATIVAS, STATUS_HISTORICO_ENTREGAS } from "../src/lib/entregador.shared";

describe("app do entregador", () => {
  it("reconhece o cargo Entregador para disponibilizar suas entregas", () => {
    expect(cargoEntregador(" Entregador ")).toBe(true);
    expect(cargoEntregador("Caixa")).toBe(false);
    expect(cargoEntregador(null)).toBe(false);
  });
  it("inclui entregas realizadas no histórico", () => {
    expect(STATUS_HISTORICO_ENTREGAS).toEqual(["entregue"]);
  });
  it("não oferece ações de entrega ativa nas entregas realizadas", () => {
    expect(STATUS_ENTREGAS_ATIVAS).not.toContain("entregue");
    expect(STATUS_ENTREGAS_ATIVAS).toContain("em_rota");
  });
});