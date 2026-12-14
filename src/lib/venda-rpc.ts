import { supabase } from "@/integrations/supabase/client";
import type { ModoPreco } from "./venda-otimista";

/**
 * Venda aberta só por função do banco (0058). O preço do item é decidido pelo banco; a tela
 * manda só o produto e o modo de preço. Cada chamada lança Error(mensagem do banco).
 */

// TODO(Task 11): as funções da 0058 entram nos tipos gerados na regeneração.
type FnVendaAberta = "venda_criar" | "venda_item_adicionar" | "venda_item_quantidade" | "venda_item_remover"
  | "venda_atualizar" | "venda_descartar_rascunho";
type Rpc = {
  rpc: (fn: FnVendaAberta, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
async function chamar<T>(fn: FnVendaAberta, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await (supabase as unknown as Rpc).rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function criarVenda(p: {
  tipo: "balcao" | "mesa" | "entrega"; clienteId?: string | null; mesaNumero?: number | null; taxaEntrega?: number;
}): Promise<string> {
  return chamar<string>("venda_criar", {
    _tipo: p.tipo, _cliente_id: p.clienteId ?? null, _mesa_numero: p.mesaNumero ?? null, _taxa_entrega: p.taxaEntrega ?? 0,
  });
}

export function adicionarItem(vendaId: string, produtoId: string, modo: ModoPreco): Promise<string> {
  return chamar<string>("venda_item_adicionar", { _venda: vendaId, _produto: produtoId, _modo_preco: modo });
}

export async function mudarQuantidade(itemId: string, quantidade: number): Promise<void> {
  await chamar<null>("venda_item_quantidade", { _item: itemId, _quantidade: quantidade });
}

export async function removerItem(itemId: string): Promise<void> {
  await chamar<null>("venda_item_remover", { _item: itemId });
}

export async function atualizarVenda(vendaId: string, dados: { cliente_id?: string | null; observacoes?: string | null }): Promise<void> {
  await chamar<null>("venda_atualizar", { _venda: vendaId, _dados: dados });
}

export async function descartarRascunho(vendaId: string): Promise<boolean> {
  return (await chamar<boolean>("venda_descartar_rascunho", { _venda: vendaId })) === true;
}
