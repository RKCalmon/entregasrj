import { describe, expect, test } from "bun:test";
import { autorizacaoOperacaoSchema, MOTIVOS_AUTORIZACAO, ROTULO_MOTIVO } from "../src/lib/autorizacao.shared";

const id = "00000000-0000-4000-8000-000000000001";

describe("Autorização do gerente", () => {
  test("sessão só autoriza fechar", () => {
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "sessao", id, action: "finalizar", motivos: ["cancelamento"] }).success).toBe(false);
  });
  test("exige ao menos um motivo", () => {
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "cancelar", motivos: [] }).success).toBe(false);
  });
  test("venda pode ser cancelada com o motivo cancelamento", () => {
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "cancelar", motivos: ["cancelamento"] }).success).toBe(true);
  });
  test("aceita só venda+finalizar, venda+cancelar e sessao+fechar", () => {
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "finalizar", motivos: ["desconto_acima_limite"] }).success).toBe(true);
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "sessao", id, action: "fechar", motivos: ["fechamento_entrega_na_rua"] }).success).toBe(true);
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "fechar", motivos: ["cancelamento"] }).success).toBe(false);
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "sessao", id, action: "cancelar", motivos: ["cancelamento"] }).success).toBe(false);
  });
  test("aceita os valores autorizados (desconto e taxa de entrega)", () => {
    const r = autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "finalizar", motivos: ["desconto_acima_limite"], valores: { desconto: 6, taxa_entrega: 2 } });
    expect(r.success).toBe(true);
    expect(r.success && r.data.valores).toEqual({ desconto: 6, taxa_entrega: 2 });
  });
  test("aceita o saldo devedor do fiado autorizado", () => {
    const r = autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "finalizar", motivos: ["fiado_acima_limite"], valores: { fiado: 53 } });
    expect(r.success && r.data.valores).toEqual({ fiado: 53 });
  });
  test("recusa valor autorizado negativo ou chave desconhecida", () => {
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "finalizar", motivos: ["desconto_acima_limite"], valores: { desconto: -1 } }).success).toBe(false);
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "finalizar", motivos: ["desconto_acima_limite"], valores: { outro: 1 } }).success).toBe(false);
  });
  test("recusa motivo desconhecido", () => {
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "cancelar", motivos: ["outro"] }).success).toBe(false);
  });
  test("tem um rótulo para cada um dos cinco motivos", () => {
    expect(Object.keys(ROTULO_MOTIVO).length).toBe(5);
    expect(Object.keys(ROTULO_MOTIVO).sort()).toEqual([...MOTIVOS_AUTORIZACAO].sort());
    expect(ROTULO_MOTIVO.desconto_acima_limite).toBe("Desconto acima do limite");
  });
});
