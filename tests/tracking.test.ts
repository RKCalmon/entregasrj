import { describe, expect, it } from "vitest";
import { GPS_INTERVAL_MS, gpsDisponivel, gpsPosicaoVisivel, gpsSchema, meusPedidosUrl, origemAppPermitida, retornoAppUrl, trackingUrl } from "../src/lib/tracking.shared";
import { trackingMapOriginAllowed } from "../src/lib/tracking-map";

describe("rastreamento de entregas", () => {
  it("envia GPS a cada 10 segundos", () => expect(GPS_INTERVAL_MS).toBe(10_000));
  it("usa o endereço escolhido para o mapa", () => expect(trackingUrl("a".repeat(64))).toBe(`https://entregasrj.lovable.app/rastrear/${"a".repeat(64)}`));
  it("lembra de onde o cliente veio para voltar depois", () => expect(trackingUrl("a".repeat(64), "https://entregas.net.br")).toBe(`https://entregasrj.lovable.app/rastrear/${"a".repeat(64)}?de=https%3A%2F%2Fentregas.net.br`));
  it("volta para meus pedidos no app de onde o cliente veio", () => expect(meusPedidosUrl("https://entregas.net.br")).toBe("https://entregas.net.br/portal/pedidos"));
  it("volta para meus pedidos mesmo sem origem informada", () => expect(meusPedidosUrl()).toBe("https://entregas.net.br/portal/pedidos"));
  it("o mapa da equipe preserva a origem e o retorno para minhas entregas", () => {
    const link = new URL(trackingUrl("a".repeat(64), "https://www.entregas.net.br", "/minhas-entregas"));
    expect(retornoAppUrl(link.searchParams.get("de") ?? undefined, link.searchParams.get("retorno") ?? undefined)).toBe("https://www.entregas.net.br/minhas-entregas");
  });
  it("mantém a sessão na origem de pré-visualização ao retornar", () => expect(retornoAppUrl("http://localhost:8080", "/minhas-entregas")).toBe("http://localhost:8080/minhas-entregas"));
  it("não aceita um destino de retorno arbitrário", () => expect(retornoAppUrl("https://exemplo.com", "//exemplo.com")).toBe("https://entregas.net.br/"));
  it("ignora origem desconhecida no retorno", () => { expect(origemAppPermitida("https://exemplo.com")).toBe(false); expect(meusPedidosUrl("https://exemplo.com")).toBe("https://entregas.net.br/portal/pedidos"); });
  it("autoriza o mapa no endereço escolhido", () => expect(trackingMapOriginAllowed("entregasrj.lovable.app")).toBe(true));
  it("não carrega a chave gerenciada no domínio personalizado", () => expect(trackingMapOriginAllowed("www.entregas.net.br")).toBe(false));
  it("não envia o endereço com credencial de pré-visualização ao Google", () => expect(trackingMapOriginAllowed("project-devserver-secret.lovableproject.com")).toBe(false));
  it("recusa domínios que imitam um endereço autorizado", () => expect(trackingMapOriginAllowed("entregasrj.lovable.app.example.com")).toBe(false));
  it("encerra o GPS quando entregue", () => expect(gpsDisponivel("entregue", new Date(1000).toISOString(), -22, -43, 1000)).toBe(false));
  it("encerra o GPS quando cancelado", () => expect(gpsDisponivel("cancelada", new Date(1000).toISOString(), -22, -43, 1000)).toBe(false));
  it("sinaliza entrega não rastreável sem posição", () => expect(gpsDisponivel("em_rota", null, null, null, 1000)).toBe(false));
  it("não mostra GPS antigo como ao vivo", () => expect(gpsDisponivel("em_rota", new Date(1000).toISOString(), -22, -43, 37_000)).toBe(false));
  it("preserva a última posição mesmo após horas sem GPS durante a entrega", () => expect(gpsPosicaoVisivel("em_rota", new Date(1000).toISOString(), -22, -43, 7_201_000)).toBe(true));
  it("oculta a última posição ao finalizar a entrega", () => expect(gpsPosicaoVisivel("entregue", new Date(1000).toISOString(), -22, -43, 7_201_000)).toBe(false));
  it("oculta a última posição ao cancelar a entrega", () => expect(gpsPosicaoVisivel("cancelada", new Date(1000).toISOString(), -22, -43, 7_201_000)).toBe(false));
  it("recusa posição ausente ou inválida", () => { expect(gpsPosicaoVisivel("em_rota", null, null, null, 1000)).toBe(false); expect(gpsPosicaoVisivel("em_rota", new Date(1000).toISOString(), 91, -43, 1000)).toBe(false); });
  it("aceita GPS recente durante entrega", () => expect(gpsDisponivel("em_rota", new Date(1000).toISOString(), -22, -43, 11_000)).toBe(true));
  it("recusa coordenadas inválidas", () => expect(gpsSchema.safeParse({ entregaId: "11111111-1111-4111-8111-111111111111", latitude: 91, longitude: -43, precisao: 10 }).success).toBe(false));
  it("recusa links previsíveis", () => expect(() => trackingUrl("1234")).toThrow());
});import { rastreioWhatsAppUrl } from "../src/lib/tracking.shared";
describe("compartilhar rastreio pelo WhatsApp", () => {
  it("envia ao telefone do cliente com DDI", () => expect(rastreioWhatsAppUrl("https://x/r", "(22) 99999-1234")).toBe("https://wa.me/5522999991234?text=Acompanhe%20sua%20entrega%3A%20https%3A%2F%2Fx%2Fr"));
  it("sem telefone deixa escolher o contato", () => expect(rastreioWhatsAppUrl("https://x/r", null)).toBe("https://wa.me/?text=Acompanhe%20sua%20entrega%3A%20https%3A%2F%2Fx%2Fr"));
});
import { aceitePendenteEntregador } from "../src/lib/tracking.shared";
describe("aviso de nova entrega ao entregador", () => {
  const entrega = { id: "e1", deposito_id: "d1", destinatario: "Cliente A", logradouro: "Rua C", numero: "3", complemento: null, bairro: "Centro", cidade: "Cidade", venda: { numero: 6 } };
  it("mantém o número do endereço e traz o número do pedido à parte", () => {
    const aviso = aceitePendenteEntregador(entrega, { nome_fantasia: " Loja Fantasia ", logo_url: "https://x/logo.png" }, { nome: "Loja Um" });
    expect(aviso.numero).toBe("3");
    expect(aviso.pedidoNumero).toBe(6);
    expect(aviso.depositoNome).toBe("Loja Fantasia");
    expect(aviso.depositoLogo).toBe("https://x/logo.png");
    expect("venda" in aviso).toBe(false);
  });
  it("aceita a venda em lista e sem configuração da loja", () => {
    const aviso = aceitePendenteEntregador({ ...entrega, venda: [{ numero: 9 }] }, undefined, { nome: "Loja Um" });
    expect(aviso.pedidoNumero).toBe(9);
    expect(aviso.depositoNome).toBe("Loja Um");
    expect(aviso.depositoLogo).toBeNull();
  });
  it("sem venda nem loja usa valores neutros", () => {
    const aviso = aceitePendenteEntregador({ ...entrega, venda: null }, undefined, undefined);
    expect(aviso.pedidoNumero).toBeNull();
    expect(aviso.depositoNome).toBe("Estabelecimento");
  });
});

import { itemDoPedidoEntregador } from "../src/lib/tracking.shared";
import { retratoMassa } from "./escolhas-fixtures";

describe("verPedidoEntregador: o item que vai ao navegador", () => {
  it("leva só as linhas das escolhas e a observação, nunca o retrato cru com acréscimos", () => {
    const item = itemDoPedidoEntregador({
      quantidade: 2, preco_unitario: 39.9, subtotal: 79.8, escolhas: retratoMassa, observacoes: "sem cebola",
      produto: { descricao: "Monte sua massa" },
    });
    expect(item).toEqual({
      descricao: "Monte sua massa", quantidade: 2, subtotal: 79.8,
      linhas: ["Massa: Penne", "Acompanhamentos: Alho, Bacon, Milho, Tomate", "+ Camarão", "+ Frango desfiado", "Molho: Sugo", "Parmesão: Sim"],
      observacoes: "sem cebola",
    });
    expect(JSON.stringify(item)).not.toContain("acrescimo");
    expect(JSON.stringify(item)).not.toContain("opcao_id");
  });
  it("item antigo sem escolhas: linhas vazias; produto em lista (join) também serve", () => {
    expect(itemDoPedidoEntregador({ quantidade: 1, preco_unitario: 5, subtotal: null, escolhas: null, observacoes: null, produto: [{ descricao: "Água" }] }))
      .toEqual({ descricao: "Água", quantidade: 1, subtotal: 5, linhas: [], observacoes: null });
  });
});
