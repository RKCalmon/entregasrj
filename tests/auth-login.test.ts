import { expect, test } from "bun:test";
import { mapearCandidatos } from "../src/lib/auth-login.shared";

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
