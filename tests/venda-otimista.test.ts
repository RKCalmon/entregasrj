import { describe, expect, test } from "bun:test";
import { adicionarItemOtimista, avisoEstoque, precoDoItem, type ItemVenda } from "../src/lib/venda-otimista";

const refri = { id: "00000000-0000-0000-0000-0000000000d4", descricao: "Refri", codigo: "B2REFR", estoque_atual: 3, preco_venda: 6, preco_loja: 7 };

describe("Venda aberta: item otimista", () => {
  test("preço de loja quando existe; senão o de estabelecimento", () => {
    expect(precoDoItem({ preco_venda: 6, preco_loja: 7 }, "loja")).toBe(7);
    expect(precoDoItem({ preco_venda: 6, preco_loja: 0 }, "loja")).toBe(6);
    expect(precoDoItem({ preco_venda: 6, preco_loja: null }, "loja")).toBe(6);
    expect(precoDoItem({ preco_venda: 6, preco_loja: 7 }, "deposito")).toBe(6);
  });

  test("o mesmo produto e preço soma na linha", () => {
    let itens: ItemVenda[] = [];
    itens = adicionarItemOtimista(itens, refri, "deposito");
    itens = adicionarItemOtimista(itens, refri, "deposito");
    expect(itens.length).toBe(1);
    expect(itens[0].quantidade).toBe(2);
    expect(itens[0].preco_unitario).toBe(6);
    expect(itens[0].produto?.descricao).toBe("Refri");
  });

  test("outro preço cria outra linha", () => {
    let itens: ItemVenda[] = [];
    itens = adicionarItemOtimista(itens, refri, "deposito");
    itens = adicionarItemOtimista(itens, refri, "deposito");
    itens = adicionarItemOtimista(itens, refri, "loja");
    expect(itens.length).toBe(2);
    expect(itens[1].preco_unitario).toBe(7);
    expect(itens[1].quantidade).toBe(1);
    expect(itens[0].quantidade).toBe(2);
  });

  test("não muda a lista recebida", () => {
    const antes: ItemVenda[] = [{ id: "a", produto_id: refri.id, quantidade: 1, preco_unitario: 6 }];
    adicionarItemOtimista(antes, refri, "deposito");
    expect(antes[0].quantidade).toBe(1);
  });

  test("aviso de estoque só quando passa do estoque do sistema", () => {
    expect(avisoEstoque(4, 3)).toBe("estoque do sistema: 3");
    expect(avisoEstoque(3, 3)).toBeNull();
  });
});
