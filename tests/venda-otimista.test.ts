import { describe, expect, test } from "bun:test";
import { adicionarItemOtimista, avisoEstoque, desfazerItemOtimista, precoDoItem, type ItemVenda } from "../src/lib/venda-otimista";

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

describe("Venda aberta: item otimista com escolhas (Bloco 3)", () => {
  const massa = { id: "00000000-0000-0000-0000-b30000000001", descricao: "Monte sua massa", codigo: null, estoque_atual: 0, preco_venda: 29.9, preco_loja: null };
  const penne = [{ opcao_id: "op-penne", quantidade: 1 }, { opcao_id: "op-camarao", quantidade: 1 }];
  const fusilli = [{ opcao_id: "op-fusilli", quantidade: 1 }, { opcao_id: "op-camarao", quantidade: 1 }];

  test("a mesma massa duas vezes: 1 linha com quantidade 2 e o preço da prévia", () => {
    let itens: ItemVenda[] = [];
    itens = adicionarItemOtimista(itens, massa, "deposito", { escolhas: penne, previa: 36.9 });
    itens = adicionarItemOtimista(itens, massa, "deposito", { escolhas: [...penne].reverse(), previa: 36.9 });
    expect(itens.length).toBe(1);
    expect(itens[0].quantidade).toBe(2);
    expect(itens[0].preco_unitario).toBe(36.9);
    expect(itens[0].escolhas_enviadas).toEqual(penne);
  });

  test("escolhas, observação ou embalagem diferentes: linhas separadas", () => {
    let itens: ItemVenda[] = [];
    itens = adicionarItemOtimista(itens, massa, "deposito", { escolhas: penne, previa: 36.9 });
    itens = adicionarItemOtimista(itens, massa, "deposito", { escolhas: fusilli, previa: 36.9 });
    itens = adicionarItemOtimista(itens, massa, "deposito", { escolhas: penne, previa: 36.9, observacao: "sem cebola" });
    itens = adicionarItemOtimista(itens, refri, "deposito", { embalagemId: "eng", previa: 120 });
    itens = adicionarItemOtimista(itens, refri, "deposito");
    expect(itens.length).toBe(5);
    expect(itens[2].observacoes).toBe("sem cebola");
    expect(itens[3].embalagem_id).toBe("eng");
    expect(itens[3].preco_unitario).toBe(120);
    expect(itens[4].preco_unitario).toBe(6);
  });

  test("a linha que veio do banco junta pelo retrato; a que já foi à cozinha não junta", () => {
    const retrato = { v: 1 as const, preco_base: 29.9, embalagem: null, regra_sabores: null, acrescimo: 7, grupos: [
      { grupo_id: "g", nome: "Massa", tipo: "comum" as const, valor: 0, opcoes: [
        { opcao_id: "op-penne", nome: "Penne", quantidade: 1, acrescimo: 0, produto_id: null },
        { opcao_id: "op-camarao", nome: "Camarão", quantidade: 1, acrescimo: 7, produto_id: null }] }] };
    const doBanco: ItemVenda = { id: "linha", produto_id: massa.id, quantidade: 1, preco_unitario: 36.9, escolhas: retrato,
      embalagem_id: null, observacoes: null, cozinha_qtd: 0 };
    const juntou = adicionarItemOtimista([doBanco], massa, "deposito", { escolhas: penne, previa: 36.9 });
    expect(juntou.length).toBe(1);
    expect(juntou[0].quantidade).toBe(2);
    const naCozinha = adicionarItemOtimista([{ ...doBanco, cozinha_qtd: 1 }], massa, "deposito", { escolhas: penne, previa: 36.9 });
    expect(naCozinha.length).toBe(2);
  });

  test("quantidade da folha e desfazer só o que entrou", () => {
    let itens: ItemVenda[] = [];
    itens = adicionarItemOtimista(itens, massa, "deposito", { escolhas: penne, previa: 36.9, quantidade: 3 });
    expect(itens[0].quantidade).toBe(3);
    itens = adicionarItemOtimista(itens, massa, "deposito", { escolhas: penne, previa: 36.9, quantidade: 2 });
    expect(itens[0].quantidade).toBe(5);
    itens = desfazerItemOtimista(itens, massa, "deposito", { escolhas: penne, previa: 36.9, quantidade: 2 });
    expect(itens[0].quantidade).toBe(3);
    itens = desfazerItemOtimista(itens, massa, "deposito", { escolhas: penne, previa: 36.9, quantidade: 3 });
    expect(itens).toEqual([]);
    // Sem escolhas: o desfazer do Bloco 2 (tira 1 da linha do mesmo produto e preço).
    let simples = adicionarItemOtimista(adicionarItemOtimista([], refri, "loja"), refri, "loja");
    simples = desfazerItemOtimista(simples, refri, "loja");
    expect(simples.length).toBe(1);
    expect(simples[0].quantidade).toBe(1);
  });
});
