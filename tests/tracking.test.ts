import { describe, expect, it } from "vitest";
import { GPS_INTERVAL_MS, gpsDisponivel, gpsSchema, meusPedidosUrl, origemAppPermitida, trackingUrl } from "../src/lib/tracking.shared";
import { trackingMapOriginAllowed } from "../src/lib/tracking-map";

describe("rastreamento de entregas", () => {
  it("envia GPS a cada 10 segundos", () => expect(GPS_INTERVAL_MS).toBe(10_000));
  it("usa o endereço escolhido para o mapa", () => expect(trackingUrl("a".repeat(64))).toBe(`https://entregasrj.lovable.app/rastrear/${"a".repeat(64)}`));
  it("autoriza o mapa no endereço escolhido", () => expect(trackingMapOriginAllowed("entregasrj.lovable.app")).toBe(true));
  it("não carrega a chave gerenciada no domínio personalizado", () => expect(trackingMapOriginAllowed("www.entregas.net.br")).toBe(false));
  it("não envia o endereço com credencial de pré-visualização ao Google", () => expect(trackingMapOriginAllowed("project-devserver-secret.lovableproject.com")).toBe(false));
  it("recusa domínios que imitam um endereço autorizado", () => expect(trackingMapOriginAllowed("entregasrj.lovable.app.example.com")).toBe(false));
  it("encerra o GPS quando entregue", () => expect(gpsDisponivel("entregue", new Date(1000).toISOString(), -22, -43, 1000)).toBe(false));
  it("encerra o GPS quando cancelado", () => expect(gpsDisponivel("cancelada", new Date(1000).toISOString(), -22, -43, 1000)).toBe(false));
  it("sinaliza entrega não rastreável sem posição", () => expect(gpsDisponivel("em_rota", null, null, null, 1000)).toBe(false));
  it("não mostra GPS antigo como ao vivo", () => expect(gpsDisponivel("em_rota", new Date(1000).toISOString(), -22, -43, 37_000)).toBe(false));
  it("aceita GPS recente durante entrega", () => expect(gpsDisponivel("em_rota", new Date(1000).toISOString(), -22, -43, 11_000)).toBe(true));
  it("recusa coordenadas inválidas", () => expect(gpsSchema.safeParse({ entregaId: "11111111-1111-4111-8111-111111111111", latitude: 91, longitude: -43, precisao: 10 }).success).toBe(false));
  it("recusa links previsíveis", () => expect(() => trackingUrl("1234")).toThrow());
});