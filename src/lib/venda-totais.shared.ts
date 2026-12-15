/**
 * Contas do pagamento da venda, em centavos inteiros (Math.round, meio para cima), iguais às do
 * banco (venda_calcular, 0059). Servem só de pré-visualização: a tela mostra os totais que
 * conferirFinalizacao e finalizarVenda devolvem.
 */

export type FormaPagamento = "dinheiro" | "pix" | "debito" | "credito" | "fiado";
export type ParteDePagamento = { forma: FormaPagamento; valor: number; recebido?: number | null };

export const FORMAS_PAGAMENTO: FormaPagamento[] = ["dinheiro", "pix", "debito", "credito", "fiado"];
/** Nome de cada forma na tela e no cupom. */
export const ROTULO_FORMA: Record<FormaPagamento, string> = {
  dinheiro: "Dinheiro",
  pix: "PIX",
  debito: "Cartão Débito",
  credito: "Cartão Crédito",
  fiado: "Fiado",
};

/**
 * A primeira parte do pagamento de uma venda aberta: a forma já gravada nela (a do pedido do app,
 * que vincular_pedido_app copia, com o troco em valor_recebido), senão dinheiro. Fiado nunca vem
 * sozinho: exige escolher o cliente autorizado na tela.
 */
export function parteInicialDaVenda(venda: { forma_pagamento?: string | null; valor_recebido?: number | string | null } | null | undefined,
                                    total: number): ParteDePagamento {
  const forma = venda?.forma_pagamento as FormaPagamento | null | undefined;
  if (!forma || forma === "fiado" || !FORMAS_PAGAMENTO.includes(forma)) return { forma: "dinheiro", valor: total };
  // O troco do pedido (troco_para) não é conferido contra o total: só vale se cobre a parte (o banco
  // recusa recebido menor que a parte em dinheiro).
  const recebido = Number(venda?.valor_recebido ?? 0);
  return forma === "dinheiro" && recebido > 0 && centavos(recebido) >= centavos(total)
    ? { forma, valor: total, recebido } : { forma, valor: total };
}

/** A parte única recebe o novo total; o "recebido" que deixou de cobrir a parte sai (o banco o recusaria). */
export function parteComTotal(parte: ParteDePagamento, total: number): ParteDePagamento {
  const nova: ParteDePagamento = { ...parte, valor: total };
  if (nova.recebido != null && centavos(nova.recebido) < centavos(total)) delete nova.recebido;
  return nova;
}

const centavos = (n: number) => Math.round(Number(n || 0) * 100);
const reais = (c: number) => c / 100;

/** A única conta de total em TS. Serviço = round((subtotal − desconto) × 10%), só em mesa. */
export function calcularTotaisVenda(e: {
  subtotal: number; desconto: number; taxaEntrega: number; cobrarServico: boolean; tipo: "balcao" | "mesa" | "entrega";
}): { subtotal: number; desconto: number; taxaEntrega: number; taxaServico: number; total: number } {
  const subtotal = centavos(e.subtotal);
  const desconto = centavos(e.desconto);
  const taxaEntrega = e.tipo === "entrega" ? centavos(e.taxaEntrega) : 0;
  const taxaServico = e.tipo === "mesa" && e.cobrarServico ? Math.round((subtotal - desconto) / 10) : 0;
  return {
    subtotal: reais(subtotal),
    desconto: reais(desconto),
    taxaEntrega: reais(taxaEntrega),
    taxaServico: reais(taxaServico),
    total: reais(subtotal - desconto + taxaEntrega + taxaServico),
  };
}

/** N partes iguais; a diferença de centavos fica na última. */
export function dividirEmPartes(total: number, n: number): number[] {
  const t = centavos(total);
  const qtd = Math.max(1, Math.floor(n));
  const base = Math.floor(t / qtd);
  return Array.from({ length: qtd }, (_, i) => reais(i === qtd - 1 ? t - base * (qtd - 1) : base));
}

/**
 * Nova parte com a forma escolhida: se falta valor, ela recebe o que falta; senão, divide a
 * última parte ao meio, com o centavo a mais na nova.
 */
export function adicionarForma(partes: ParteDePagamento[], forma: FormaPagamento, total: number): ParteDePagamento[] {
  const falta = centavos(total) - partes.reduce((s, p) => s + centavos(p.valor), 0);
  if (falta > 0 || partes.length === 0) return [...partes, { forma, valor: reais(Math.max(falta, 0)) }];
  const ultima = partes[partes.length - 1]!;
  const valorUltima = centavos(ultima.valor);
  const fica = Math.floor(valorUltima / 2);
  return [...partes.slice(0, -1), { ...ultima, valor: reais(fica) }, { forma, valor: reais(valorUltima - fica) }];
}

/** Quanto foi pago, quanto falta e o troco (só das partes em dinheiro com valor recebido). */
export function resumoPagamentos(partes: ParteDePagamento[], total: number): { pago: number; falta: number; troco: number } {
  const pago = partes.reduce((s, p) => s + centavos(p.valor), 0);
  const troco = partes.reduce((s, p) => (p.forma === "dinheiro" && p.recebido != null
    ? s + Math.max(centavos(p.recebido) - centavos(p.valor), 0) : s), 0);
  return { pago: reais(pago), falta: reais(Math.max(centavos(total) - pago, 0)), troco: reais(troco) };
}

/** Formato de _pagamentos das funções do banco: "recebido" só na parte em dinheiro. */
export function partesParaRpc(partes: ParteDePagamento[]): Array<{ forma: FormaPagamento; valor: number; recebido?: number }> {
  return partes.map((p) => {
    const parte: { forma: FormaPagamento; valor: number; recebido?: number } = { forma: p.forma, valor: reais(centavos(p.valor)) };
    if (p.forma === "dinheiro" && p.recebido != null && centavos(p.recebido) > 0) parte.recebido = reais(centavos(p.recebido));
    return parte;
  });
}

/**
 * Os itens da venda na ordem em que foram lançados: created_at e, no empate (itens gravados na
 * mesma transação, como os do pedido do app), o id — a mesma ordem com que o banco separa a
 * comanda (venda_itens_cozinha_marcar). Sem ordem explícita o PostgREST devolve a ordem física, que
 * muda a cada UPDATE. Item sem created_at (provisório da tela) fica no fim, na ordem em que veio.
 */
export function ordenarItensDaVenda<T extends { id?: string | null; created_at?: string | null }>(itens: readonly T[]): T[] {
  const ms = (t: string) => { const n = Date.parse(t); return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY; };
  return itens.map((item, pos) => ({ item, pos })).sort((a, b) => {
    const ca = a.item.created_at ?? null, cb = b.item.created_at ?? null;
    if (!ca || !cb) return (ca ? 0 : 1) - (cb ? 0 : 1) || a.pos - b.pos;
    const ida = String(a.item.id ?? ""), idb = String(b.item.id ?? "");
    return ms(ca) - ms(cb) || (ca < cb ? -1 : ca > cb ? 1 : 0) || (ida < idb ? -1 : ida > idb ? 1 : 0) || a.pos - b.pos;
  }).map((x) => x.item);
}
