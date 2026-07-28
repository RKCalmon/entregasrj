import { createServerFn } from "@tanstack/react-start";

/**
 * Dados públicos usados na tela "Fazer pedido" quando o cliente ainda
 * não está autenticado (ex.: recebeu um link direto para /portal/pedido).
 */
export const listarPortalPedidoDados = createServerFn({ method: "GET" }).handler(
  async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [prod, cat, sub, emp] = await Promise.all([
      supabaseAdmin
        .from("produtos")
        .select(
          "id, descricao, unidade, preco_loja, preco_venda, categoria_id, subcategoria_id",
        )
        .eq("ativo", true)
        .eq("mostrar_app", true)
        .order("descricao"),
      supabaseAdmin.from("categorias").select("id, nome").order("nome"),
      supabaseAdmin
        .from("subcategorias")
        .select("id, nome, categoria_id")
        .order("nome"),
      supabaseAdmin
        .from("empresa_config")
        .select("taxa_entrega_padrao")
        .eq("id", true)
        .maybeSingle(),
    ]);
    return {
      produtos: (prod.data ?? []) as Array<{
        id: string;
        descricao: string;
        unidade: string;
        preco_loja: number;
        preco_venda: number;
        categoria_id: string | null;
        subcategoria_id: string | null;
      }>,
      categorias: (cat.data ?? []) as Array<{ id: string; nome: string }>,
      subcategorias: (sub.data ?? []) as Array<{
        id: string;
        nome: string;
        categoria_id: string;
      }>,
      taxaEntrega: Number((emp.data as any)?.taxa_entrega_padrao ?? 0),
    };
  },
);
