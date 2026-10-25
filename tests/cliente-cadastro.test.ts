import { expect, test } from "bun:test";
import { cadastroClienteSchema } from "../src/lib/cliente-cadastro.shared";

const dados = { nome: "Cliente", telefone: "(21) 99989-1566", whatsapp: "", email: "", cep: "", logradouro: "Rua A", numero: "1", complemento: "", bairro: "", cidade: "", uf: "rj", ponto_referencia: "" };
test("cliente pode alterar contato e endereço sem CPF ou e-mail obrigatório", () => {
  const salvo = cadastroClienteSchema.parse(dados);
  expect(salvo.telefone).toBe("21999891566");
  expect(salvo.email).toBeNull();
  expect(salvo.uf).toBe("RJ");
  expect(salvo.logradouro).toBe("Rua A");
});
test("cliente não pode alterar depósito, crédito ou permissões pelo formulário", () => {
  for (const extra of [{ deposito_id: "outro" }, { limite_fiado: 999 }, { ativo: true }, { cpf: "20071329749" }]) {
    expect(cadastroClienteSchema.safeParse({ ...dados, ...extra }).success).toBe(false);
  }
});