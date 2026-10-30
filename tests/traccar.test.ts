import { describe, expect, it } from "vitest";
import { comandoTraccar, coletaTraccarValida, traccarPositionSchema } from "../src/lib/traccar.shared";

describe("Traccar nas entregas", () => {
  it("inicia GPS quando existe entrega em rota", () => expect(comandoTraccar(1)).toBe("positionPeriodic"));
  it("para apenas quando não resta entrega em rota", () => { expect(comandoTraccar(0)).toBe("positionStop"); expect(comandoTraccar(2)).toBe("positionPeriodic"); });
  it("recusa localização coletada antes do início da entrega", () => expect(coletaTraccarValida(99000,100000,null,110000)).toBe(false));
  it("recusa reenvio que substituiria uma posição mais recente", () => expect(coletaTraccarValida(100000,90000,105000,110000)).toBe(false));
  it("aceita GPS recente da entrega ativa", () => expect(coletaTraccarValida(105000,90000,100000,110000)).toBe(true));
  it("recusa pontos de mais de dois minutos", () => expect(coletaTraccarValida(100000,90000,null,220001)).toBe(false));
  it("valida coordenadas e identificador do celular", () => {
    expect(traccarPositionSchema.safeParse({id:"a".repeat(64),lat:"-22.9",lon:"-43.2",timestamp:"1793394300"}).success).toBe(true);
    expect(traccarPositionSchema.safeParse({id:"1234",lat:"-22.9",lon:"-43.2",timestamp:"1793394300"}).success).toBe(false);
    expect(traccarPositionSchema.safeParse({id:"a".repeat(64),lat:"91",lon:"-43.2",timestamp:"1793394300"}).success).toBe(false);
    expect(traccarPositionSchema.safeParse({id:"a".repeat(64),lat:"",lon:"-43.2",timestamp:"1793394300"}).success).toBe(false);
  });
});