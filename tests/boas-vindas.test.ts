import { describe, expect, test } from "bun:test";
import { MENSAGEM_BOAS_VINDAS_PADRAO, montarMensagemBoasVindas, linkWhatsAppBoasVindas } from "@/lib/boas-vindas";

describe("mensagem de boas-vindas", () => {
  test("texto padrão informa senha inicial 123456 e o link de instalação", () => {
    expect(MENSAGEM_BOAS_VINDAS_PADRAO).toContain("123456");
    expect(MENSAGEM_BOAS_VINDAS_PADRAO).toContain("www.entregas.net.br/instalar");
    expect(MENSAGEM_BOAS_VINDAS_PADRAO).toContain("{cliente}");
  });

  test("o marcador {cliente} é substituído pelo nome do cliente", () => {
    const msg = montarMensagemBoasVindas(MENSAGEM_BOAS_VINDAS_PADRAO, "Maria Silva");
    expect(msg.startsWith("Olá Maria Silva,")).toBe(true);
    expect(msg).not.toContain("{cliente}");
  });

  test("mensagem editada pelo usuário também recebe o nome", () => {
    const msg = montarMensagemBoasVindas("Bem-vindo, {cliente}! Acesse já.", "Beto");
    expect(msg).toBe("Bem-vindo, Beto! Acesse já.");
  });

  test("link do WhatsApp usa DDI 55 e a mensagem codificada", () => {
    const link = linkWhatsAppBoasVindas("(21) 99988-7505", "Olá Beto");
    expect(link).toBe("https://wa.me/5521999887505?text=Ol%C3%A1%20Beto");
  });

  test("sem número válido não há envio", () => {
    expect(linkWhatsAppBoasVindas("123", "Olá")).toBeNull();
    expect(linkWhatsAppBoasVindas("", "Olá")).toBeNull();
  });
});
