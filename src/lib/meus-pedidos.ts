import { linhasDasEscolhas, type RetratoEscolhas } from "./opcoes.shared";

type Pedido = {
  status: string;
  total: number | string | null;
  taxa_entrega?: number | string | null;
  taxa_servico?: number | string | null;
  desconto?: number | string | null;
  itens?: { quantidade: number | string; preco_unitario: number | string }[] | null;
  entrega?: unknown;
};

// Uma entrega em andamento existe antes da finalização financeira da venda.
export function pedidoVisivel(pedido: Pedido): boolean {
  const temEntrega = Array.isArray(pedido.entrega) ? pedido.entrega.length > 0 : !!pedido.entrega;
  return Number(pedido.total || 0) > 0 || !!pedido.itens?.length || temEntrega;
}

export function totalExibidoPedido(pedido: Pedido): number {
  if (pedido.status !== "aberta") return Number(pedido.total || 0);
  const subtotal = (pedido.itens ?? []).reduce(
    (soma, item) => soma + Number(item.quantidade) * Number(item.preco_unitario), 0,
  );
  return Math.max(0, subtotal + Number(pedido.taxa_entrega || 0)
    + Number(pedido.taxa_servico || 0) - Number(pedido.desconto || 0));
}
type LinhaHistorico = {
  id: string; numero: number; tipo: string; status: string;
  total: number | string | null; taxa_entrega: number | string | null; taxa_servico: number | string | null;
  desconto: number | string | null; forma_pagamento: string | null; finalizada_em: string | null; created_at: string;
  itens?: { descricao: string | null; quantidade: number | string; preco_unitario: number | string; observacoes: string | null;
    escolhas?: RetratoEscolhas | null }[] | null;
  entrega?: { id: string; status: string; entregador_primeiro_nome: string | null } | null;
};

/**
 * Compras do cliente pela função cliente_historico() (inclusive as vendas abertas), no formato
 * que "Meus pedidos" já usava: itens com produto.descricao e a entrega com entregador.nome
 * (só o primeiro nome). Cada item traz o retrato das escolhas e as linhas para a tela
 * (linhasDasEscolhas, com a observação). Rascunhos vazios saem (pedidoVisivel).
 */
export function pedidosDoHistorico(dados: unknown) {
  const linhas = (Array.isArray(dados) ? dados : []) as LinhaHistorico[];
  return linhas.map((v) => ({
    ...v,
    itens: (v.itens ?? []).map((i) => ({
      quantidade: i.quantidade, preco_unitario: i.preco_unitario, observacoes: i.observacoes,
      escolhas: i.escolhas ?? null, linhas: linhasDasEscolhas(i.escolhas ?? null, i.observacoes),
      produto: { descricao: i.descricao },
    })),
    entrega: v.entrega
      ? { id: v.entrega.id, status: v.entrega.status, entregador: v.entrega.entregador_primeiro_nome ? { nome: v.entrega.entregador_primeiro_nome } : null }
      : null,
  })).filter(pedidoVisivel);
}
