import { expect, test } from "bun:test";
import { estadoDosAvisos } from "../src/lib/push-activation";

test("a cada acesso sem autorização a opção continua pendente", () => {
  expect(estadoDosAvisos(true, "default")).toBe("pendente");
  expect(estadoDosAvisos(true, "default", true)).toBe("pendente");
});

test("avisos bloqueados continuam exigindo autorização mesmo com inscrição antiga", () => {
  expect(estadoDosAvisos(true, "denied", true)).toBe("bloqueado");
});

test("só considera ativo quando autorizado e salvo; falha de gravação permite tentar novamente", () => {
  expect(estadoDosAvisos(true, "granted", false)).toBe("pendente");
  expect(estadoDosAvisos(true, "granted", true)).toBe("ativo");
});

test("navegador incompatível não é considerado autorizado", () => {
  expect(estadoDosAvisos(false, "granted", true)).toBe("indisponivel");
});