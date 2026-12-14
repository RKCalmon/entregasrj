import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { telefoneClienteMudou } from "../src/lib/telefone-cliente";
const sql = readFileSync(new URL("../drizzle/migrations/0042_clientes_telefone_sem_duplicidade.sql", import.meta.url), "utf8");
test("telefone já cadastrado é bloqueado por estabelecimento", () => {
  expect(sql).toContain("c.deposito_id=_deposito");
  expect(sql).toContain("regexp_replace(_telefone,'[^0-9]','','g')");
  expect(sql).toContain("USING ERRCODE='23505'");
});
test("editar cadastro legado sem trocar telefone não bloqueia os outros dados", () => {
  expect(telefoneClienteMudou("(21) 96480-8599", "21964808599")).toBe(false);
  expect(telefoneClienteMudou("21964808599", null)).toBe(true);
  expect(telefoneClienteMudou("21964808598", "21964808599")).toBe(true);
});
test("tentativas simultâneas são serializadas e edições sem trocar telefone são preservadas", () => {
  expect(sql).toContain("pg_advisory_xact_lock");
  expect(sql).toContain("TG_OP='UPDATE'");
  expect(sql).toContain("AND NEW.deposito_id=OLD.deposito_id THEN RETURN NEW");
});
import { consultaTelefoneAtiva, estadoTelefoneCadastro } from "../src/lib/telefone-cliente";
test("consulta de telefone (fix 2): só com 11 dígitos", () => {
  expect(consultaTelefoneAtiva(true, "loja", "(21) 9888-7505")).toBe(false);
  expect(consultaTelefoneAtiva(true, "loja", "(21) 98887-5050")).toBe(true);
  expect(consultaTelefoneAtiva(false, "loja", "21988875050")).toBe(false);
  expect(consultaTelefoneAtiva(true, undefined, "21988875050")).toBe(false);
});
test("limite de tentativas na consulta: mostra a mensagem e não bloqueia o cadastro (o servidor decide)", () => {
  const limite = estadoTelefoneCadastro({ enabled: true, carregando: false, erro: new Error("Muitas tentativas. Aguarde um minuto e tente de novo."), cadastrado: undefined });
  expect(limite).toEqual({ bloqueado: false, mensagem: "Muitas tentativas. Aguarde um minuto e tente de novo.", cadastrado: false });
  const outroErro = estadoTelefoneCadastro({ enabled: true, carregando: false, erro: new Error("x"), cadastrado: undefined });
  expect(outroErro.bloqueado).toBe(true);
  expect(estadoTelefoneCadastro({ enabled: true, carregando: false, erro: null, cadastrado: true })).toEqual({
    bloqueado: true, mensagem: "Este telefone já está cadastrado neste estabelecimento. Utilize o cadastro existente.", cadastrado: true });
  expect(estadoTelefoneCadastro({ enabled: false, carregando: true, erro: null, cadastrado: undefined })).toEqual({ bloqueado: false, mensagem: "", cadastrado: false });
});
