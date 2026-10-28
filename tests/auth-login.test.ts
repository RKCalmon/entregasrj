import { expect, test } from "bun:test";
import { emailDeIdentificador, mapearCandidatos } from "../src/lib/auth-login.shared";

test('telefone 21988875050 do Entregador teste 1 resolve a mesma conta do CPF', () => {
  const [c] = mapearCandidatos([{ nome: 'Entregador teste 1', telefone: '21988875050', cpf: '16383586807', email_acesso: '16383586807@gestao.local' }]);
  expect(c.email).toBe('16383586807@gestao.local');
  expect(c.identificador).toBe('16383586807');
});

test('WhatsApp da equipe identifica a conta mesmo sem telefone', () => {
  const [c] = mapearCandidatos([{ telefone: null, whatsapp: '21988875050', cpf: '16383586807' }]);
  expect(emailDeIdentificador(c.identificador, c.tipo)).toBe('16383586807@gestao.local');
});

test('conta vinculada prevalece sobre CPF ou telefone antigos', () => {
  const [c] = mapearCandidatos([{ cpf: '40621290947', telefone: '21988875050', email_acesso: 'tel21988875052@gestao.local' }]);
  expect(c.identificador).toBe('21988875052');
  expect(c.tipo).toBe('telefone');
});

test("o mesmo celular usado por pessoas diferentes vira lista de escolha, nunca bloqueio", () => {
  const candidatos = mapearCandidatos([
    { cpf: "09290905190", nome: "beto", deposito_id: "a", depositos: { nome: "CALMON" } },
    { cpf: "83840419700", nome: "Beto", deposito_id: "b", depositos: { nome: "DEPÓSITO TESTE" } },
  ]);
  expect(candidatos.length).toBe(2);
  expect(candidatos.map((c) => c.cpf)).toEqual(["09290905190", "83840419700"]);
  expect(candidatos[1].deposito_nome).toBe("DEPÓSITO TESTE");
});

test("cliente cadastrado em vários depósitos é oferecido uma única vez", () => {
  const candidatos = mapearCandidatos([
    { cpf: "20071329749", nome: "Miriam", deposito_id: "a", depositos: { nome: "DEPÓSITO TESTE" } },
    { cpf: "20071329749", nome: "Miriam", deposito_id: "b", depositos: { nome: "CALMON" } },
  ]);
  expect(candidatos.length).toBe(1);
  expect(candidatos[0].cpf).toBe("20071329749");
});

test("cliente sem CPF é identificado pelo celular e não colide com CPF", () => {
  const candidatos = mapearCandidatos([
    { cpf: null, telefone: "21999891560", nome: "Sem CPF", deposito_id: "a", depositos: { nome: "CALMON" } },
    { cpf: null, telefone: "21999891560", nome: "Sem CPF", deposito_id: "b", depositos: { nome: "TESTE" } },
  ]);
  expect(candidatos.length).toBe(1);
  expect(candidatos[0].identificador).toBe("21999891560");
  expect(candidatos[0].tipo).toBe("telefone");
  expect(emailDeIdentificador("21999891560", "telefone")).toBe("tel21999891560@gestao.local");
  expect(emailDeIdentificador("20071329749", "cpf")).toBe("20071329749@gestao.local");
});
