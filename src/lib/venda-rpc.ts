import { supabase } from "@/integrations/supabase/client";
import type { ModoPreco } from "./venda-otimista";
import type { EscolhaEnviada, RetratoEscolhas } from "./opcoes.shared";
import type { MotivoAutorizacao } from "./autorizacao.shared";
import { partesParaRpc, type ParteDePagamento } from "./venda-totais.shared";

/**
 * Venda aberta só por função do banco (0058). O preço do item é decidido pelo banco; a tela
 * manda só o produto e o modo de preço. Cada chamada lança Error(mensagem do banco).
 */

// TODO(tipos do Lovable): as funções da 0058 e da 0059 entram nos tipos gerados na regeneração.
type FnVendaAberta = "venda_criar" | "venda_item_adicionar" | "venda_item_quantidade" | "venda_item_remover"
  // Observação do item (0068).
  | "venda_item_observacao"
  // Comanda da cozinha (0071).
  | "venda_itens_cozinha_marcar"
  | "venda_atualizar" | "venda_descartar_rascunho" | "venda_conferir_finalizacao" | "finalizar_venda"
  // cancelar_venda mudou de assinatura na 0062 (motivo e código do gerente).
  | "cancelar_venda"
  // Estoque e cortesias (0063).
  | "estoque_ajustar" | "cortesia_salvar" | "cortesia_excluir";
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
  comandaNome?: string | null;
}): Promise<string> {
  const comandaNome = p.comandaNome?.trim();
  return chamar<string>("venda_criar", {
    _tipo: p.tipo, _cliente_id: p.clienteId ?? null, _mesa_numero: p.mesaNumero ?? null, _taxa_entrega: p.taxaEntrega ?? 0,
    // Só vai quando há texto livre (0074): sem ele, a chamada é a mesma de antes.
    ...(comandaNome ? { _comanda_nome: comandaNome } : {}),
  });
}

/**
 * Lança o item (0068). Escolhas (só ids e quantidades), embalagem e observação são opcionais; o preço,
 * as conferências e o retrato são do banco. A mesma escolha junta na linha que ainda não foi para a
 * cozinha; outra escolha ou observação abre linha nova. Devolve o id da linha.
 */
export function adicionarItem(vendaId: string, produtoId: string, modo: ModoPreco, extra?: {
  escolhas?: EscolhaEnviada[]; embalagemId?: string | null; observacao?: string | null; quantidade?: number;
}): Promise<string> {
  return chamar<string>("venda_item_adicionar", {
    _venda: vendaId, _produto: produtoId, _modo_preco: modo, _quantidade: extra?.quantidade ?? 1,
    _escolhas: extra?.escolhas?.length ? extra.escolhas.map((e) => ({ opcao_id: e.opcao_id, quantidade: e.quantidade })) : null,
    _embalagem: extra?.embalagemId ?? null,
    _observacao: extra?.observacao?.trim() || null,
  });
}

/** Muda a observação de um item de venda aberta (0068). Vazia tira a observação. */
export async function mudarObservacao(itemId: string, observacao: string | null): Promise<void> {
  await chamar<null>("venda_item_observacao", { _item: itemId, _observacao: observacao?.trim() || null });
}

/**
 * Marca as linhas como enviadas à cozinha (0071): cozinha_qtd = quantidade. Venda aberta ou
 * finalizada da loja ativa; uma linha de outra venda é ignorada.
 */
/** O que venda_itens_cozinha_marcar separou para a cozinha (e já marcou): a comanda leva só isso. */
export type SeparadoParaCozinha = {
  id: string; quantidade: number | string; descricao: string | null;
  escolhas: RetratoEscolhas | null; observacoes: string | null;
};
/**
 * Reserve-e-imprima: separa e marca, sob a trava da venda, o que falta ir para a cozinha e devolve
 * exatamente isso. A segunda chamada (outro aparelho, duplo clique) recebe [].
 */
export async function marcarCozinha(vendaId: string): Promise<SeparadoParaCozinha[]> {
  const r = await chamar<SeparadoParaCozinha[] | null>("venda_itens_cozinha_marcar", { _venda: vendaId });
  return Array.isArray(r) ? r : [];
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

/**
 * A venda já teve pagamento lançado (reaberta pelo "Voltar" ou pela correção)? Ela não é
 * descartada e cancelar pede o motivo e o código do gerente, como a finalizada (0062).
 */
export async function vendaTemLancamentos(vendaId: string): Promise<boolean> {
  // TODO(tipos do Lovable): venda_pagamentos entra nos tipos gerados na regeneração.
  const contar = (tabela: string) => (supabase as unknown as {
    from: (t: string) => { select: (c: string, o: { count: "exact"; head: true }) => { eq: (k: string, v: string) => PromiseLike<{ count: number | null; error: { message: string } | null }> } };
  }).from(tabela).select("id", { count: "exact", head: true }).eq("venda_id", vendaId);
  const [pagamentos, movimentos] = await Promise.all([contar("venda_pagamentos"), contar("caixa_movimentos")]);
  if (pagamentos.error || movimentos.error) throw new Error((pagamentos.error ?? movimentos.error)!.message);
  return (pagamentos.count ?? 0) > 0 || (movimentos.count ?? 0) > 0;
}

/** Chaves devolvidas por venda_conferir_finalizacao (0059), em reais. */
export type ConferenciaFinalizacao = {
  subtotal: number; desconto: number; taxa_entrega: number; taxa_servico: number; total: number;
  pago: number; falta: number; troco: number;
  limite_desconto: number; desconto_efetivo: number;
  motivos: MotivoAutorizacao[];
  /** Só quando há parte fiado. Limite 0 é sem limite. */
  fiado: { saldo: number; limite: number; depois: number } | null;
  avisos_estoque: Array<{ produto_id: string; descricao: string; pedido: number; estoque: number }>;
  /** Venda reaberta: o total da última finalização (abaixo dele, motivo total_menor_que_original). */
  total_original: number | null;
};

type DadosFinalizacao = { pagamentos: ParteDePagamento[]; desconto: number; taxaEntrega: number; cobrarServico: boolean };

function argsFinalizacao(vendaId: string, p: DadosFinalizacao) {
  return {
    _venda_id: vendaId, _pagamentos: partesParaRpc(p.pagamentos), _desconto: p.desconto,
    _taxa_entrega: p.taxaEntrega, _cobrar_servico: p.cobrarServico,
  };
}

/** As contas da finalização, sem gravar: totais, falta, troco, motivos do gerente e fiado. */
export function conferirFinalizacao(vendaId: string, p: DadosFinalizacao): Promise<ConferenciaFinalizacao> {
  return chamar<ConferenciaFinalizacao>("venda_conferir_finalizacao", argsFinalizacao(vendaId, p));
}

/** Finaliza numa transação só (pagamentos, caixa, fiado e estoque). Nada é gravado depois. */
export function finalizarVenda(vendaId: string, p: DadosFinalizacao & { autorizacao?: string | null }): Promise<{ venda_id: string; total: number; troco: number }> {
  return chamar<{ venda_id: string; total: number; troco: number }>("finalizar_venda", {
    ...argsFinalizacao(vendaId, p), _autorizacao: p.autorizacao ?? null,
  });
}

/**
 * Cancela a venda (0062). Aberta: sem motivo nem código. Finalizada: motivo e, para quem não é
 * gerente, o código do gerente (motivo "cancelamento"); estorna caixa, fiado, pagamentos e
 * estoque numa transação só. Já cancelada: não faz nada.
 */
export async function cancelarVenda(vendaId: string, p: { motivo?: string; autorizacao?: string | null }): Promise<void> {
  await chamar<string>("cancelar_venda", {
    _venda_id: vendaId, _motivo: p.motivo ?? null, _autorizacao: p.autorizacao ?? null,
  });
}

/** Uma parte de venda_pagamentos (0059), como a equipe da loja ativa lê. */
export type PagamentoDaVenda = {
  id: string; forma: ParteDePagamento["forma"]; valor: number; valor_recebido: number | null; estornado_em: string | null;
};
type Leitura = {
  from: (t: "venda_pagamentos") => {
    select: (c: string) => {
      eq: (k: string, v: string) => { order: (k: string) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
    };
  };
};

/**
 * Partes do pagamento da venda, na ordem em que foram lançadas: só as não estornadas, ou todas
 * (com estornado_em) quando `incluirEstornadas` — o cupom da venda cancelada mostra as estornadas.
 */
export async function buscarPagamentosDaVenda(vendaId: string, opcoes: { incluirEstornadas?: boolean } = {}): Promise<PagamentoDaVenda[]> {
  // TODO(tipos do Lovable): venda_pagamentos entra nos tipos gerados na regeneração.
  const { data, error } = await (supabase as unknown as Leitura).from("venda_pagamentos")
    .select("id, forma, valor, valor_recebido, estornado_em, created_at").eq("venda_id", vendaId).order("created_at");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<PagamentoDaVenda & { valor: number | string; valor_recebido: number | string | null }>)
    .filter((p) => opcoes.incluirEstornadas || !p.estornado_em)
    .map((p) => ({ ...p, valor: Number(p.valor), valor_recebido: p.valor_recebido == null ? null : Number(p.valor_recebido) }));
}

/** Motivos do "Ajustar estoque" (0063). "outro" exige a descrição. */
export type MotivoAjusteEstoque = "contagem" | "perda" | "quebra" | "outro";

/**
 * Ajusta o estoque do produto para a nova quantidade (0063), deixando um movimento com o motivo.
 * Devolve a diferença gravada (nova − atual).
 */
export async function ajustarEstoque(p: {
  produtoId: string; novaQuantidade: number; motivo: MotivoAjusteEstoque; observacao?: string | null;
}): Promise<number> {
  const delta = await chamar<number | string>("estoque_ajustar", {
    _produto: p.produtoId, _nova_quantidade: p.novaQuantidade, _motivo: p.motivo, _observacao: p.observacao?.trim() || null,
  });
  return Number(delta);
}

/**
 * Registra (sem id) ou edita uma cortesia ou desperdício numa transação só (0063): o custo vem do
 * cadastro do produto, a edição devolve o estoque dos itens antigos e baixa os novos. Devolve o id.
 */
export function salvarCortesia(p: {
  id?: string | null; tipo: "cortesia" | "desperdicio"; clienteId?: string | null; justificativa: string;
  itens: Array<{ produto_id: string; quantidade: number }>;
}): Promise<string> {
  return chamar<string>("cortesia_salvar", {
    _id: p.id ?? null, _tipo: p.tipo, _cliente_id: p.clienteId ?? null, _justificativa: p.justificativa,
    _itens: p.itens.map((i) => ({ produto_id: i.produto_id, quantidade: i.quantidade })),
  });
}

/** Apaga a cortesia devolvendo o estoque (0063); os movimentos de estoque ficam. */
export async function excluirCortesia(id: string): Promise<void> {
  await chamar<null>("cortesia_excluir", { _id: id });
}
