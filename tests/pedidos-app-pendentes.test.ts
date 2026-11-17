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
const { pedidosAppPendentesOptions } = await import("../src/lib/pedidos-app-pendentes");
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