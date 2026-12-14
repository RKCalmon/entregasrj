import { describe, expect, test } from "bun:test";
import { autorizacaoOperacaoSchema, gerenteAprovaSemCodigo, MOTIVOS_AUTORIZACAO, ROTULO_MOTIVO, rotuloTotalMenor } from "../src/lib/autorizacao.shared";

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
  test("tem um rótulo para cada um dos seis motivos", () => {
    expect(Object.keys(ROTULO_MOTIVO).length).toBe(6);
    expect(Object.keys(ROTULO_MOTIVO).sort()).toEqual([...MOTIVOS_AUTORIZACAO].sort());
    expect(ROTULO_MOTIVO.desconto_acima_limite).toBe("Desconto acima do limite");
    expect(ROTULO_MOTIVO.total_menor_que_original).toBe("Total menor que o da venda original");
  });
  test("aceita o total mínimo autorizado da venda reaberta", () => {
    const r = autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "finalizar", motivos: ["total_menor_que_original"], valores: { total_minimo: 16 } });
    expect(r.success && r.data.valores).toEqual({ total_minimo: 16 });
    expect(autorizacaoOperacaoSchema.safeParse({ kind: "venda", id, action: "finalizar", motivos: ["total_menor_que_original"], valores: { total_minimo: -1 } }).success).toBe(false);
  });
  test("rótulo do total menor mostra o total original e o novo", () => {
    const r = rotuloTotalMenor(51, 16).replace(/\u00a0/g, " ");
    expect(r).toBe("Total menor que o da venda original (R$ 51,00 → R$ 16,00)");
  });
  test("o gerente pula o código só quando todos os motivos são de aprovação própria", () => {
    expect(gerenteAprovaSemCodigo(["total_menor_que_original"], true)).toBe(true);
    expect(gerenteAprovaSemCodigo(["fiado_acima_limite", "total_menor_que_original"], true)).toBe(true);
    expect(gerenteAprovaSemCodigo(["total_menor_que_original"], false)).toBe(false);
    expect(gerenteAprovaSemCodigo(["desconto_acima_limite", "total_menor_que_original"], true)).toBe(false);
  });
});
