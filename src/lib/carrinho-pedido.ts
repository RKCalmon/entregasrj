import { chaveLinha, type EscolhaEnviada } from './opcoes.shared';
import { SUBTITULO_SEM_GELO } from './sem-gelo';

// Carrinho do cliente (app, link e cardápio): uma linha por produto + modo de preço + embalagem +
// escolhas + observação (chaveLinha, Bloco 3). O preço da linha é a prévia (previaPreco); quem
// decide é o servidor (item_preco_calcular), que recusa com "o preço mudou" quando difere.

export type ModoPrecoCarrinho = 'deposito' | 'loja';

/** Limite da observação do item, o mesmo do banco (0068). */
const OBSERVACAO_MAX = 140;

export interface AdicionalCarrinhoPedido {
  id: string;
  descricao: string;
  unidade: string;
  preco: number;
  qtd: number;
  subcategoria?: string;
}

export interface ItemCarrinhoPedido {
  /** A chave da linha (chaveLinha); no carrinho antigo sem modo, o id do produto. */
  id: string;
  produto_id: string;
  descricao: string;
  unidade: string;
  /** Preço unitário mostrado: a prévia, com os acréscimos das escolhas. */
  preco: number;
  qtd: number;
  /** Ausente só no carrinho antigo de um produto desconhecido: o servidor tenta os dois modos. */
  modo_preco?: ModoPrecoCarrinho;
  embalagem_id?: string | null;
  escolhas?: EscolhaEnviada[];
  observacao?: string | null;
  /** O texto das escolhas mostrado na linha (linhasDasEscolhas). */
  linhas?: string[];
  sem_gelo?: boolean;
  adicionais?: AdicionalCarrinhoPedido[];
}

/** Item a incluir: o id da linha é calculado; `id` sozinho (formato antigo) vale como produto. */
export type NovoItemCarrinho = Omit<ItemCarrinhoPedido, 'id' | 'produto_id' | 'qtd'> & { id?: string; produto_id?: string };

export interface ItemPedidoCarrinho {
  produto_id: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  preco: number;
  modo_preco?: ModoPrecoCarrinho;
  embalagem_id?: string;
  escolhas?: EscolhaEnviada[];
  observacao?: string;
  sem_gelo?: boolean;
  produto_principal_id?: string;
  produto_principal_descricao?: string;
}

export function chaveCarrinhoPedido(estabelecimento: string) {
  return `carrinho_pedido_${estabelecimento}`;
}

// Sem os espaços das pontas, a mesma regra do banco (0068) e de apararObservacao.
const aparar = (texto: string | null | undefined) => (texto ?? '').replace(/^\s+|\s+$/g, '');

/**
 * A observação enviada ao servidor. O banco (vincular_pedido_app, 0069) grava a observação do
 * item e só usa o "(sem gelo)" quando ela falta; com as duas, o "(sem gelo)" entra no começo da
 * observação, cortada nas 140 letras do banco, para a venda guardar as duas.
 */
/**
 * O limite da observação na folha de escolhas: o do banco (140), menos o "(sem gelo) " que o
 * pedido põe na frente quando a linha é da tag sem gelo. Assim nada do que o cliente digitou é cortado.
 */
export function limiteDaObservacao(semGelo: boolean): number {
  return semGelo ? OBSERVACAO_MAX - SUBTITULO_SEM_GELO.length - 1 : OBSERVACAO_MAX;
}

export function observacaoDoPedido(item: { sem_gelo?: boolean; observacao?: string | null }): string | null {
  const obs = aparar(item.observacao);
  if (!obs) return null;
  if (!item.sem_gelo) return obs;
  return aparar(`${SUBTITULO_SEM_GELO} ${obs}`.slice(0, OBSERVACAO_MAX));
}

/**
 * A chave da linha: chaveLinha com a observação que vai para o pedido ("sem gelo" separa a
 * linha da gelada). Sem modo e sem escolhas (carrinho antigo), continua o id do produto.
 */
export function chaveDoItemCarrinho(item: {
  produto_id: string; modo_preco?: ModoPrecoCarrinho; embalagem_id?: string | null;
  escolhas?: EscolhaEnviada[]; observacao?: string | null; sem_gelo?: boolean;
}): string {
  if (!item.modo_preco && !item.embalagem_id && !item.escolhas?.length && !aparar(item.observacao)) return item.produto_id;
  return chaveLinha({
    produtoId: item.produto_id, modo: item.modo_preco ?? '', embalagemId: item.embalagem_id ?? null,
    escolhas: item.escolhas ?? [], observacao: observacaoDoPedido(item) ?? (item.sem_gelo ? SUBTITULO_SEM_GELO : null),
  });
}

function juntarAdicionais(
  atuais: AdicionalCarrinhoPedido[] = [],
  novos: AdicionalCarrinhoPedido[] = [],
): AdicionalCarrinhoPedido[] {
  const itens = new Map(atuais.map(item => [item.id, item]));
  for (const novo of novos) {
    const atual = itens.get(novo.id);
    itens.set(novo.id, atual ? { ...atual, qtd: atual.qtd + novo.qtd } : novo);
  }
  return [...itens.values()];
}

function normalizarNovo(item: NovoItemCarrinho): Omit<ItemCarrinhoPedido, 'qtd'> {
  const { id, produto_id, escolhas, observacao, ...resto } = item;
  const obs = aparar(observacao);
  const base = {
    ...resto,
    produto_id: produto_id ?? id ?? '',
    ...(escolhas?.length ? { escolhas } : {}),
    ...(obs ? { observacao: obs } : {}),
  };
  return { ...base, id: chaveDoItemCarrinho(base) };
}

/**
 * Inclui `quantidade` do item: junta na linha da mesma chave (os adicionais por subcategoria
 * continuam dentro da linha) ou cria uma linha nova. O preço da linha existente é mantido.
 */
export function incluirItemCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  item: NovoItemCarrinho,
  quantidade = 1,
): Record<string, ItemCarrinhoPedido> {
  const novo = normalizarNovo(item);
  const qtd = Math.max(1, Math.trunc(quantidade));
  const existente = carrinho[novo.id];
  if (!existente) {
    const adicionais = juntarAdicionais([], novo.adicionais);
    const { adicionais: _a, ...semAdicionais } = novo;
    return { ...carrinho, [novo.id]: { ...semAdicionais, qtd, ...(adicionais.length ? { adicionais } : {}) } };
  }
  const adicionais = juntarAdicionais(existente.adicionais, novo.adicionais);
  return {
    ...carrinho,
    [novo.id]: { ...existente, qtd: existente.qtd + qtd, ...(adicionais.length ? { adicionais } : {}) },
  };
}

export function removerItemCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  id: string,
): Record<string, ItemCarrinhoPedido> {
  const restante = { ...carrinho };
  delete restante[id];
  return restante;
}

/** Contador do carrinho: grava a quantidade inteira; zero ou menos tira o item; os adicionais ficam como estão. */
export function definirQuantidadeCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  id: string,
  qtd: number,
): Record<string, ItemCarrinhoPedido> {
  const item = carrinho[id];
  if (!item) return carrinho;
  const inteira = Math.floor(qtd);
  if (!(inteira > 0)) return removerItemCarrinho(carrinho, id);
  return { ...carrinho, [id]: { ...item, qtd: inteira } };
}

/** "Desfazer" no carrinho: devolve só o item que saiu, sobre o carrinho lido agora, e só se ele não voltou. */
export function desfazerRemocaoCarrinho(
  atual: Record<string, ItemCarrinhoPedido>,
  removido: ItemCarrinhoPedido,
): Record<string, ItemCarrinhoPedido> {
  if (atual[removido.id]) return atual;
  return { ...atual, [removido.id]: removido };
}

export function removerAdicionalCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  linhaId: string,
  adicionalId: string,
): Record<string, ItemCarrinhoPedido> {
  const produto = carrinho[linhaId];
  if (!produto?.adicionais) return carrinho;
  const adicionais = produto.adicionais.filter(item => item.id !== adicionalId);
  const { adicionais: _adicionais, ...semAdicionais } = produto;
  return {
    ...carrinho,
    [linhaId]: adicionais.length ? { ...produto, adicionais } : semAdicionais,
  };
}

const centavos = (valor: number) => Math.round(valor * 100);

/** Valor da linha: a prévia × quantidade mais os adicionais, em centavos inteiros. */
export function valorItemCarrinho(item: ItemCarrinhoPedido) {
  return (centavos(item.preco) * item.qtd
    + (item.adicionais ?? []).reduce((total, adicional) => total + centavos(adicional.preco) * adicional.qtd, 0)) / 100;
}

export function quantidadeItemCarrinho(item: ItemCarrinhoPedido) {
  return item.qtd;
}

/** Quantas unidades do produto há no carrinho, somando todas as linhas dele. */
export function quantidadeDoProdutoNoCarrinho(carrinho: Record<string, ItemCarrinhoPedido>, produtoId: string) {
  return Object.values(carrinho).reduce((s, item) => s + (item.produto_id === produtoId ? item.qtd : 0), 0);
}

export function itensParaPedido(carrinho: Record<string, ItemCarrinhoPedido>): ItemPedidoCarrinho[] {
  return Object.values(carrinho).flatMap(item => {
    const observacao = observacaoDoPedido(item);
    return [
      {
        produto_id: item.produto_id,
        descricao: item.descricao,
        unidade: item.unidade,
        quantidade: item.qtd,
        preco: item.preco,
        ...(item.modo_preco ? { modo_preco: item.modo_preco } : {}),
        ...(item.embalagem_id ? { embalagem_id: item.embalagem_id } : {}),
        ...(item.escolhas?.length ? { escolhas: item.escolhas.map(e => ({ opcao_id: e.opcao_id, quantidade: e.quantidade })) } : {}),
        ...(observacao ? { observacao } : {}),
        ...(item.sem_gelo !== undefined ? { sem_gelo: item.sem_gelo } : {}),
      },
      ...(item.adicionais ?? []).map(adicional => ({
        produto_id: adicional.id,
        descricao: adicional.descricao,
        unidade: adicional.unidade,
        quantidade: adicional.qtd,
        preco: adicional.preco,
        produto_principal_id: item.produto_id,
        produto_principal_descricao: item.descricao,
      })),
    ];
  });
}

/**
 * "O preço mudou": troca o preço do item `indice` (na ordem de itensParaPedido) pelo do servidor.
 * Linha sem modo (carrinho antigo) ganha o modo em que o servidor precificou. Null se não achar.
 */
export function atualizarPrecoDoItemDoPedido(
  carrinho: Record<string, ItemCarrinhoPedido>,
  indice: number,
  preco: number,
  modo: ModoPrecoCarrinho | null,
): { carrinho: Record<string, ItemCarrinhoPedido>; descricao: string; anterior: number } | null {
  let posicao = 0;
  const linhas = Object.entries(carrinho);
  for (const [chave, item] of linhas) {
    if (posicao === indice) {
      const atualizado = { ...item, preco, ...(!item.modo_preco && modo ? { modo_preco: modo } : {}) };
      const id = chaveDoItemCarrinho(atualizado);
      const outra = id !== chave ? carrinho[id] : undefined;
      if (outra) {
        // A chave nova já existe (linha antiga que ganhou o modo): soma na outra, com o preço do servidor.
        const adicionais = juntarAdicionais(outra.adicionais, item.adicionais);
        const somada = { ...outra, preco, qtd: outra.qtd + item.qtd, ...(adicionais.length ? { adicionais } : {}) };
        const novo = Object.fromEntries(linhas.filter(([k]) => k !== chave).map(([k, v]) => (k === id ? [k, somada] : [k, v])));
        return { carrinho: novo, descricao: item.descricao, anterior: item.preco };
      }
      const novo = Object.fromEntries(linhas.map(([k, v]) => (k === chave ? [id, { ...atualizado, id }] : [k, v])));
      return { carrinho: novo, descricao: item.descricao, anterior: item.preco };
    }
    posicao += 1;
    const adicionais = item.adicionais ?? [];
    if (indice < posicao + adicionais.length) {
      const alvo = adicionais[indice - posicao]!;
      const atualizado = { ...item, adicionais: adicionais.map(a => (a === alvo ? { ...a, preco } : a)) };
      return { carrinho: { ...carrinho, [chave]: atualizado }, descricao: alvo.descricao, anterior: alvo.preco };
    }
    posicao += adicionais.length;
  }
  return null;
}

function lerAdicionais(valor: unknown): AdicionalCarrinhoPedido[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const adicional = item as Record<string, unknown>;
    if (typeof adicional['id'] !== 'string' || typeof adicional['descricao'] !== 'string'
      || typeof adicional['unidade'] !== 'string' || typeof adicional['preco'] !== 'number'
      || !Number.isFinite(adicional['preco']) || typeof adicional['qtd'] !== 'number'
      || !Number.isInteger(adicional['qtd']) || adicional['qtd'] <= 0) return [];
    return [{
      id: adicional['id'],
      descricao: adicional['descricao'],
      unidade: adicional['unidade'],
      preco: adicional['preco'],
      qtd: adicional['qtd'],
      ...(typeof adicional['subcategoria'] === 'string' ? { subcategoria: adicional['subcategoria'] } : {}),
    }];
  });
}

// Escolhas salvas; null quando o formato é inválido (a linha é descartada).
function lerEscolhas(valor: unknown): EscolhaEnviada[] | null {
  if (valor === undefined || valor === null) return [];
  if (!Array.isArray(valor)) return null;
  const escolhas: EscolhaEnviada[] = [];
  for (const e of valor) {
    if (!e || typeof e !== 'object') return null;
    const { opcao_id, quantidade } = e as Record<string, unknown>;
    if (typeof opcao_id !== 'string' || typeof quantidade !== 'number' || !Number.isInteger(quantidade) || quantidade <= 0) return null;
    escolhas.push({ opcao_id, quantidade });
  }
  return escolhas;
}

/** Preços do produto, para dar o modo à linha do carrinho antigo. */
export type PrecosDoProduto = { id: string; preco_venda: number | null; preco_loja: number | null };

/**
 * Lê o carrinho salvo. O formato antigo (chave = id do produto, sem produto_id) vira produto_id =
 * id; com o produto conhecido, ganha o modo pelo preço (loja se preco = preco_loja, senão
 * depósito) e a chave nova. Linhas com a mesma chave são somadas; nada se perde.
 */
export function lerCarrinhoPedido(salvo: string | null, produtos?: PrecosDoProduto[]): Record<string, ItemCarrinhoPedido> {
  if (!salvo) return {};
  const valor: unknown = JSON.parse(salvo);
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return {};
  const precos = new Map((produtos ?? []).map(p => [p.id, p]));
  let carrinho: Record<string, ItemCarrinhoPedido> = {};
  for (const [chave, bruto] of Object.entries(valor)) {
    if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) continue;
    const item = bruto as Record<string, unknown>;
    const formatoNovo = typeof item['produto_id'] === 'string';
    if (formatoNovo ? typeof item['id'] !== 'string' : item['id'] !== chave) continue;
    if (typeof item['descricao'] !== 'string' || typeof item['unidade'] !== 'string'
      || typeof item['preco'] !== 'number' || !Number.isFinite(item['preco'])
      || typeof item['qtd'] !== 'number' || !Number.isInteger(item['qtd']) || item['qtd'] <= 0) continue;
    const produtoId = (formatoNovo ? item['produto_id'] : item['id']) as string;
    const escolhas = lerEscolhas(item['escolhas']);
    if (!escolhas) continue;
    let modo: ModoPrecoCarrinho | undefined =
      item['modo_preco'] === 'deposito' || item['modo_preco'] === 'loja' ? item['modo_preco'] : undefined;
    const conhecido = precos.get(produtoId);
    if (!modo && conhecido) {
      const loja = Number(conhecido.preco_loja ?? 0);
      modo = loja > 0 && Math.abs(loja - item['preco']) <= 0.005 ? 'loja' : 'deposito';
    }
    const adicionais = lerAdicionais(item['adicionais']);
    const linhas = Array.isArray(item['linhas']) ? item['linhas'].filter((l): l is string => typeof l === 'string') : [];
    carrinho = incluirItemCarrinho(carrinho, {
      produto_id: produtoId,
      descricao: item['descricao'],
      unidade: item['unidade'],
      preco: item['preco'],
      ...(modo ? { modo_preco: modo } : {}),
      ...(typeof item['embalagem_id'] === 'string' && item['embalagem_id'] ? { embalagem_id: item['embalagem_id'] } : {}),
      ...(escolhas.length ? { escolhas } : {}),
      ...(typeof item['observacao'] === 'string' ? { observacao: item['observacao'] } : {}),
      ...(linhas.length ? { linhas } : {}),
      ...(typeof item['sem_gelo'] === 'boolean' ? { sem_gelo: item['sem_gelo'] } : {}),
      ...(adicionais.length ? { adicionais } : {}),
    }, item['qtd']);
  }
  return carrinho;
}

/**
 * Linhas sem modo de preço (carrinho antigo lido antes de os produtos chegarem) ganham o modo agora,
 * pela mesma regra de lerCarrinhoPedido, e juntam com a linha que já tiver a chave nova (sem
 * duplicar). Sem produtos, ou sem linha sem modo, devolve o mesmo objeto.
 */
export function completarModoDoCarrinho(
  carrinho: Record<string, ItemCarrinhoPedido>,
  produtos: PrecosDoProduto[] | undefined,
): Record<string, ItemCarrinhoPedido> {
  if (!produtos?.length) return carrinho;
  const ids = new Set(produtos.map(p => p.id));
  if (!Object.values(carrinho).some(i => !i.modo_preco && ids.has(i.produto_id))) return carrinho;
  return lerCarrinhoPedido(JSON.stringify(carrinho), produtos);
}

// O alvo do índice de itensParaPedido: a linha (chave) e, se for um adicional, o id dele.
function alvoDoIndice(carrinho: Record<string, ItemCarrinhoPedido>, indice: number): { chave: string; adicional?: string } | null {
  let posicao = 0;
  for (const [chave, item] of Object.entries(carrinho)) {
    if (posicao === indice) return { chave };
    posicao += 1;
    const adicionais = item.adicionais ?? [];
    if (indice < posicao + adicionais.length) return { chave, adicional: adicionais[indice - posicao]!.id };
    posicao += adicionais.length;
  }
  return null;
}

function indiceDoAlvo(carrinho: Record<string, ItemCarrinhoPedido>, alvo: { chave: string; adicional?: string }): number | null {
  let posicao = 0;
  for (const [chave, item] of Object.entries(carrinho)) {
    const adicionais = item.adicionais ?? [];
    if (chave === alvo.chave) {
      if (!alvo.adicional) return posicao;
      const i = adicionais.findIndex(a => a.id === alvo.adicional);
      return i >= 0 ? posicao + 1 + i : null;
    }
    posicao += 1 + adicionais.length;
  }
  return null;
}

/**
 * "O preço mudou" aplicado ao carrinho de agora: o índice do servidor é do carrinho ENVIADO; aqui
 * ele vira a mesma linha (ou adicional) no carrinho atual, para não desfazer o que o cliente mudou
 * durante a requisição. Se a linha saiu do carrinho nesse meio tempo, devolve o carrinho atual.
 */
export function precoMudouNoCarrinhoAtual(
  atual: Record<string, ItemCarrinhoPedido>,
  enviado: Record<string, ItemCarrinhoPedido>,
  indice: number,
  preco: number,
  modo: ModoPrecoCarrinho | null,
): Record<string, ItemCarrinhoPedido> {
  const alvo = alvoDoIndice(enviado, indice);
  const agora = alvo ? indiceDoAlvo(atual, alvo) : null;
  if (agora === null) return atual;
  return atualizarPrecoDoItemDoPedido(atual, agora, preco, modo)?.carrinho ?? atual;
}

/**
 * O nome acessível da linha do carrinho: a descrição e, entre parênteses, as linhas das escolhas.
 * Duas linhas do mesmo produto com escolhas diferentes não ficam com o mesmo nome.
 */
export function rotuloDoItemCarrinho(item: Pick<ItemCarrinhoPedido, 'descricao' | 'linhas'>): string {
  const linhas = (item.linhas ?? []).filter(l => l.trim());
  return linhas.length ? `${item.descricao} (${linhas.join(', ')})` : item.descricao;
}
