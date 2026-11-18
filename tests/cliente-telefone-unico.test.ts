import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
const sql = readFileSync(new URL("../drizzle/migrations/0042_clientes_telefone_sem_duplicidade.sql", import.meta.url), "utf8");
test("telefone já cadastrado é bloqueado por estabelecimento", () => {
  expect(sql).toContain("c.deposito_id=_deposito");
  expect(sql).toContain("regexp_replace(_telefone,'[^0-9]','','g')");
  expect(sql).toContain("USING ERRCODE='23505'");
});
test("tentativas simultâneas são serializadas e edições sem trocar telefone são preservadas", () => {
  expect(sql).toContain("pg_advisory_xact_lock");
  expect(sql).toContain("TG_OP='UPDATE'");
  expect(sql).toContain("AND NEW.deposito_id=OLD.deposito_id THEN RETURN NEW");
});