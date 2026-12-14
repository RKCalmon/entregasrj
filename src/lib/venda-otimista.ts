/**
 * Resposta imediata da tela da venda (Bloco 2, Task 3): o item entra no cache antes da
 * chamada a venda_item_adicionar, pela mesma regra de preço do banco. O banco decide o preço
 * de verdade; a consulta é recarregada depois de cada chamada.
 */
import { chaveLinha, type EscolhaEnviada, type RetratoEscolhas } from "./opcoes.shared";

export type ModoPreco = "deposito" | "loja";

export type ItemVenda = {
  id: string;
  produto_id: string;
  quantidade: number;
  preco_unitario: number;
  produto?: { descricao: string; codigo: string | null; estoque_atual: number };
  /** Retrato das escolhas gravado pelo banco (0068); na linha provisória, a prévia dele. */
  escolhas?: RetratoEscolhas | null;
  embalagem_id?: string | null;
  /** Unidades de estoque por unidade vendida (a embalagem, 0068); sem ela, a da prévia ou 1. */
  unidades_estoque?: number;
  observacoes?: string | null;
  /** Quantidade já enviada à cozinha: a linha com algo enviado não junta mais (0068). */
  cozinha_qtd?: number;
  /** Só na linha provisória: as escolhas enviadas (ids e quantidades), para juntar pela chave. */
  escolhas_enviadas?: EscolhaEnviada[];
};

export type ProdutoVenda = {
  id: string;
  descricao: string;
  codigo: string | null;
  estoque_atual: number;
  preco_venda: number;
  preco_loja: number | null;
};

/** O que a folha de escolhas manda junto do produto. Sem nada, é o clique do Bloco 2. */
export type ExtraItem = {
  escolhas?: EscolhaEnviada[];
  embalagemId?: string | null;
  observacao?: string | null;
  /** Preço unitário da prévia (previaPreco); sem ele, a regra de preço do produto. */
  previa?: number;
  /** Prévia do retrato, só para o texto da linha provisória. */
  retrato?: RetratoEscolhas | null;
  quantidade?: number;
};

/** Apara a observação como o banco (regexp_replace('^\s+|\s+$'), 0068). */
export function apararObservacao(texto: string | null | undefined): string {
  return (texto ?? "").replace(/^\s+|\s+$/g, "");
}

/** Prefixo do id de uma linha que ainda não voltou do banco. */
export const PREFIXO_OTIMISTA = "otimista:";

/** Mesma regra de venda_item_adicionar: preco_loja no modo loja quando > 0, senão preco_venda. */
export function precoDoItem(p: { preco_venda: number; preco_loja: number | null }, modo: ModoPreco): number {
  const loja = Number(p.preco_loja ?? 0);
  return modo === "loja" && loja > 0 ? loja : Number(p.preco_venda);
}

// O retrato traz as opções por grupo; para a chave valem só os ids e as quantidades.
function escolhasDoRetrato(r: RetratoEscolhas | null | undefined): EscolhaEnviada[] {
  return (r?.grupos ?? []).flatMap((g) => g.opcoes.map((o) => ({ opcao_id: o.opcao_id, quantidade: Number(o.quantidade) })));
}

/**
 * Chave da linha da venda, pela chaveLinha do carrinho. A venda não guarda o modo de preço; no
 * lugar dele entra o preço unitário, como no banco (venda_item_adicionar junta por produto, preço,
 * embalagem, retrato e observação).
 */
function chaveDaLinha(produtoId: string, preco: number, embalagemId: string | null | undefined,
                      escolhas: EscolhaEnviada[], observacao: string | null | undefined): string {
  return chaveLinha({ produtoId, modo: String(Math.round(preco * 100)), embalagemId: embalagemId ?? null, escolhas, observacao });
}

function chaveDoItem(i: ItemVenda): string {
  return chaveDaLinha(i.produto_id, Number(i.preco_unitario), i.embalagem_id,
    i.escolhas_enviadas ?? escolhasDoRetrato(i.escolhas), i.observacoes);
}

function chaveDoPedido(produto: ProdutoVenda, modo: ModoPreco, extra?: ExtraItem) {
  const preco = extra?.previa ?? precoDoItem(produto, modo);
  const observacao = apararObservacao(extra?.observacao) || null;
  return { preco, observacao, chave: chaveDaLinha(produto.id, preco, extra?.embalagemId, extra?.escolhas ?? [], observacao) };
}

/**
 * Soma na linha de mesma chave (produto, preço, embalagem, escolhas e observação) que ainda não foi
 * à cozinha, ou acrescenta uma linha provisória.
 */
export function adicionarItemOtimista(itens: ItemVenda[], produto: ProdutoVenda, modo: ModoPreco, extra?: ExtraItem): ItemVenda[] {
  const { preco, observacao, chave } = chaveDoPedido(produto, modo, extra);
  const qtd = extra?.quantidade ?? 1;
  const i = itens.findIndex((x) => !(Number(x.cozinha_qtd ?? 0) > 0) && chaveDoItem(x) === chave);
  if (i >= 0) return itens.map((x, k) => (k === i ? { ...x, quantidade: Number(x.quantidade) + qtd } : x));
  return [...itens, {
    id: `${PREFIXO_OTIMISTA}${chave}`,
    produto_id: produto.id,
    quantidade: qtd,
    preco_unitario: preco,
    produto: { descricao: produto.descricao, codigo: produto.codigo, estoque_atual: Number(produto.estoque_atual) },
    escolhas: extra?.retrato ?? null,
    embalagem_id: extra?.embalagemId ?? null,
    observacoes: observacao,
    cozinha_qtd: 0,
    ...(extra?.escolhas?.length ? { escolhas_enviadas: extra.escolhas } : {}),
  }];
}

/** Desfaz um adicionarItemOtimista que o banco recusou: tira a quantidade da linha de mesma chave. */
export function desfazerItemOtimista(itens: ItemVenda[], produto: ProdutoVenda, modo: ModoPreco, extra?: ExtraItem): ItemVenda[] {
  const { chave } = chaveDoPedido(produto, modo, extra);
  const qtd = extra?.quantidade ?? 1;
  const i = itens.findIndex((x) => !(Number(x.cozinha_qtd ?? 0) > 0) && chaveDoItem(x) === chave);
  if (i < 0) return itens;
  return itens.flatMap((x, k) => (k !== i ? [x]
    : Number(x.quantidade) > qtd ? [{ ...x, quantidade: Number(x.quantidade) - qtd }] : []));
}

/**
 * Unidades do produto que a venda pede, somando as linhas dele: cada linha conta
 * quantidade × unidades da embalagem do retrato (1 sem embalagem). É a conta do aviso de estoque.
 */
export function unidadesNaVenda(itens: ItemVenda[], produtoId: string): number {
  return itens.filter((x) => x.produto_id === produtoId)
    .reduce((s, x) => s + Number(x.quantidade) * Number(x.escolhas?.embalagem?.unidades ?? 1), 0);
}

/** Aviso (sem bloquear) quando a venda pede mais do que o estoque do sistema. */
export function avisoEstoque(quantidadeNaVenda: number, estoqueSistema: number): string | null {
  return Number(quantidadeNaVenda) > Number(estoqueSistema) ? `estoque do sistema: ${Number(estoqueSistema)}` : null;
}

/**
 * Unidades que a venda tira de cada produto, pela mesma conta de venda_baixas_estoque (0068):
 * quantidade × unidades_estoque da linha (a embalagem), mais quantidade × quantidade da opção para
 * cada opção ligada a um produto. A linha provisória ainda sem unidades_estoque usa a embalagem da prévia.
 */
export function unidadesPorProduto(itens: ItemVenda[]): Map<string, number> {
  const soma = new Map<string, number>();
  const somar = (id: string, qtd: number) => soma.set(id, (soma.get(id) ?? 0) + qtd);
  for (const i of itens) {
    const qtd = Number(i.quantidade);
    const unidades = Number(i.unidades_estoque ?? i.escolhas?.embalagem?.unidades ?? 1);
    somar(i.produto_id, qtd * unidades);
    for (const g of i.escolhas?.grupos ?? []) {
      for (const o of g.opcoes ?? []) {
        if (o.produto_id) somar(o.produto_id, qtd * Number(o.quantidade ?? 1));
      }
    }
  }
  for (const [id, qtd] of soma) soma.set(id, Math.round(qtd * 1000) / 1000);
  return soma;
}

/**
 * Avisos (sem bloquear) da linha, em unidades: o produto da linha e os produtos ligados às opções
 * dela, cada um pelo total da venda inteira contra o estoque do sistema. O do produto da linha é o
 * "estoque do sistema: N" do Bloco 2; o de um produto ligado leva o nome dele na frente.
 */
export function avisosEstoqueDaLinha(item: ItemVenda, unidades: Map<string, number>,
                                     estoque: Map<string, { descricao: string; estoque_atual: number }>): string[] {
  const avisos: string[] = [];
  const proprio = estoque.get(item.produto_id)?.estoque_atual ?? item.produto?.estoque_atual;
  if (proprio !== undefined) {
    const aviso = avisoEstoque(unidades.get(item.produto_id) ?? 0, Number(proprio));
    if (aviso) avisos.push(aviso);
  }
  const ligados = new Set<string>();
  for (const g of item.escolhas?.grupos ?? []) {
    for (const o of g.opcoes ?? []) {
      if (!o.produto_id || o.produto_id === item.produto_id || ligados.has(o.produto_id)) continue;
      ligados.add(o.produto_id);
      const p = estoque.get(o.produto_id);
      const aviso = p ? avisoEstoque(unidades.get(o.produto_id) ?? 0, Number(p.estoque_atual)) : null;
      if (aviso) avisos.push(`${p!.descricao}: ${aviso}`);
    }
  }
  return avisos;
}
