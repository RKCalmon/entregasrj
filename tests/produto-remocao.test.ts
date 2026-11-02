import { describe, expect, it, vi } from "vitest";
import { removerProdutoPreservandoHistorico } from "../src/lib/produto-remocao";

describe("remoção de produtos", () => {
  it("inativa o produto 0201 quando suas vendas impedem a exclusão", async () => {
    const inativar = vi.fn(async () => ({ error: null }));
    const resultado = await removerProdutoPreservandoHistorico({
      excluir: async () => ({ error: { code: "23503", message: "venda_itens_produto_id_fkey" } }),
      inativar,
    });
    expect(resultado).toBe("inativado");
    expect(inativar).toHaveBeenCalledTimes(1);
  });
  it("exclui definitivamente produtos sem vínculos", async () => {
    const inativar = vi.fn();
    expect(await removerProdutoPreservandoHistorico({ excluir: async () => ({ error: null }), inativar })).toBe("excluido");
    expect(inativar).not.toHaveBeenCalled();
  });
  it("não tenta inativar ao receber erro de permissão", async () => {
    const inativar = vi.fn();
    await expect(removerProdutoPreservandoHistorico({
      excluir: async () => ({ error: { code: "42501", message: "Sem permissão" } }), inativar,
    })).rejects.toThrow("Sem permissão");
    expect(inativar).not.toHaveBeenCalled();
  });
  it("não informa sucesso quando a inativação falha", async () => {
    await expect(removerProdutoPreservandoHistorico({
      excluir: async () => ({ error: { code: "23503", message: "Histórico" } }),
      inativar: async () => ({ error: { message: "Falha ao inativar" } }),
    })).rejects.toThrow("Falha ao inativar");
  });
});