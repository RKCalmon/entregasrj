import { describe, expect, mock, test } from "bun:test";

const filters: Array<[string, string]> = [];
const deborah = { id: "28da8eec-7d3f-4748-835c-6baf6a2008a6", cliente_nome: "Deborah Figueiredo", status: "pendente", total: 63 };
let failure: { message: string } | null = null;
const query = {
  select: () => query,
  eq: (key: string, value: string) => { filters.push([key, value]); return query; },
  order: async () => ({ data: failure ? null : [deborah], error: failure }),
};
mock.module("@/integrations/supabase/client", () => ({ supabase: { from: () => query } }));
const { itemPedidoComSemGelo, linhasDoItemPedido, pedidosAppPendentesOptions } = await import("../src/lib/pedidos-app-pendentes");
const { linhasMassa, retratoEngradado, retratoMassa } = await import("./escolhas-fixtures");
describe("caixa de entrada dos pedidos do app", () => {
  test("pedido da Déborah continua acessível independentemente de avisos fechados", async () => {
    const options = pedidosAppPendentesOptions("b2e026c4-2fc7-4ac2-8901-332a234e669e");
    const result = await (options.queryFn as () => Promise<typeof deborah[]>)();
    expect(result).toEqual([deborah]);
    expect(filters).toContainEqual(["deposito_id", "b2e026c4-2fc7-4ac2-8901-332a234e669e"]);
    expect(filters).toContainEqual(["status", "pendente"]);
  });
  test("falha de leitura não aparece como lista vazia", async () => {
    failure = { message: "Falha de conexão" };
    const options = pedidosAppPendentesOptions("b2e026c4-2fc7-4ac2-8901-332a234e669e");
    await expect((options.queryFn as () => Promise<unknown>)()).rejects.toEqual(failure);
    failure = null;
  });
});
describe("escolhas dos itens do pedido do app", () => {
  test("um pedido com escolhas mostra as linhas abaixo do item", () => {
    const item = { produto_id: "p", descricao: "Monte sua massa", unidade: "UN", quantidade: 1, preco: 39.9,
      escolhas: retratoMassa, observacao: "sem cebola" };
    expect(linhasDoItemPedido(item)).toEqual(linhasMassa);
    expect(linhasDoItemPedido({ ...item, escolhas: retratoEngradado, observacao: null })).toEqual(["Engradado 24 (24 un)"]);
  });
  test("pedido antigo sem escolhas: nenhuma linha; o \"(sem gelo)\" continua aparecendo", () => {
    expect(linhasDoItemPedido({ descricao: "Água", quantidade: 1, preco: 2 })).toEqual([]);
    expect(linhasDoItemPedido({ descricao: "Coca", quantidade: 1, preco: 6, sem_gelo: true })).toEqual(["OBS: (sem gelo)"]);
    // Com observação, o "(sem gelo)" já vem dentro dela (observacaoDoPedido): não repete.
    expect(linhasDoItemPedido({ descricao: "Coca", sem_gelo: true, observacao: "(sem gelo) com limão" }))
      .toEqual(["OBS: (sem gelo) com limão"]);
    expect(linhasDoItemPedido(null)).toEqual([]);
    expect(linhasDoItemPedido({ escolhas: "x" })).toEqual([]);
  });
  test("aviso de pedido novo: o \"(sem gelo)\" sai à parte, para o destaque, e sem o \"OBS:\"", () => {
    expect(itemPedidoComSemGelo({ descricao: "Coca", sem_gelo: true })).toEqual({ semGelo: true, linhas: [] });
    expect(itemPedidoComSemGelo({ descricao: "Coca", sem_gelo: true, observacao: "(sem gelo) com limão" }))
      .toEqual({ semGelo: true, linhas: ["OBS: com limão"] });
    expect(itemPedidoComSemGelo({ descricao: "Água" })).toEqual({ semGelo: false, linhas: [] });
    const massa = { descricao: "Monte sua massa", escolhas: retratoMassa, observacao: "sem cebola" };
    expect(itemPedidoComSemGelo(massa)).toEqual({ semGelo: false, linhas: linhasMassa });
  });
});
