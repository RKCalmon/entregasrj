// Grupos de opções do pedido (Bloco 3): a prévia do preço e o texto das escolhas.
// O preço que vale é o do banco (item_preco_calcular, migração 0067); aqui é só prévia, com a
// mesma conta e as mesmas mensagens, para a tela avisar antes de enviar. Dinheiro em centavos
// inteiros (Math.round), devolvido em reais.

import { formatarReais } from './dinheiro-br';

export type RegraSabores = 'maior' | 'media';

export interface PrecoCondicional {
  quando_opcao_id: string;
  acrescimo: number;
}

export interface Opcao {
  id: string;
  nome: string;
  acrescimo: number;
  ordem: number;
  precos: PrecoCondicional[];
}

export interface GrupoOpcoes {
  id: string;
  nome: string;
  instrucao: string | null;
  tipo: 'comum' | 'sabores';
  minimo: number;
  maximo: number;
  permite_repetir: boolean;
  opcoes: Opcao[];
}

export interface VinculoGrupo {
  produto_id: string;
  grupo_id: string;
  ordem: number;
  depende_opcao_id: string | null;
}

export interface Embalagem {
  id: string;
  produto_id: string;
  nome: string;
  unidades: number;
  preco: number;
  preco_loja: number | null;
}

/** O formato de catalogo_opcoes(loja): só grupos, opções e embalagens ativos. */
export interface CatalogoOpcoes {
  regra_sabores: RegraSabores;
  grupos: GrupoOpcoes[];
  vinculos: VinculoGrupo[];
  embalagens: Embalagem[];
}

export interface EscolhaEnviada {
  opcao_id: string;
  quantidade: number;
}

export interface RetratoOpcao {
  opcao_id: string;
  nome: string;
  quantidade: number;
  acrescimo: number;
  produto_id: string | null;
}

export interface RetratoGrupo {
  grupo_id: string;
  nome: string;
  tipo: 'comum' | 'sabores';
  valor: number;
  opcoes: RetratoOpcao[];
}

/** O retrato v1 gravado pelo banco em venda_itens.escolhas e em cada item de pedidos_app.itens. */
export interface RetratoEscolhas {
  v: 1;
  preco_base: number;
  embalagem: { id: string; nome: string; unidades: number } | null;
  regra_sabores: RegraSabores | null;
  grupos: RetratoGrupo[];
  acrescimo: number;
}

const centavos = (v: number) => Math.round(v * 100);

// Vínculos do produto na ordem (ordem, nome do grupo, id), só de grupos presentes no catálogo.
function vinculosDoProduto(catalogo: CatalogoOpcoes, produtoId: string) {
  const grupos = new Map(catalogo.grupos.map((g) => [g.id, g]));
  return catalogo.vinculos
    .filter((v) => v.produto_id === produtoId && grupos.has(v.grupo_id))
    .map((v) => ({ vinculo: v, grupo: grupos.get(v.grupo_id)! }))
    .sort((a, b) => a.vinculo.ordem - b.vinculo.ordem || a.grupo.nome.localeCompare(b.grupo.nome)
      || a.grupo.id.localeCompare(b.grupo.id));
}

// Grupo (ligado ao produto) de cada opção do catálogo.
function grupoDaOpcao(ligados: { grupo: GrupoOpcoes }[]) {
  const mapa = new Map<string, GrupoOpcoes>();
  for (const { grupo } of ligados) for (const o of grupo.opcoes) mapa.set(o.id, grupo);
  return mapa;
}

/**
 * Os grupos que valem para o produto, na ordem: os sem condição e os condicionais cuja opção da
 * condição foi escolhida e é de OUTRO grupo ligado ao produto. Uma condição que não pode ser
 * cumprida (o grupo dela foi desligado, ou a opção mudou de grupo) faz o grupo nunca valer.
 */
export function gruposDoProduto(catalogo: CatalogoOpcoes, produtoId: string, escolhas: EscolhaEnviada[]): GrupoOpcoes[] {
  const ligados = vinculosDoProduto(catalogo, produtoId);
  const grupoDe = grupoDaOpcao(ligados);
  const escolhidas = new Set(escolhas.map((e) => e.opcao_id));
  return ligados
    .filter(({ vinculo, grupo }) => {
      const dep = vinculo.depende_opcao_id;
      if (!dep) return true;
      const grupoDep = grupoDe.get(dep);
      return escolhidas.has(dep) && !!grupoDep && grupoDep.id !== grupo.id;
    })
    .map(({ grupo }) => grupo);
}

// Escolhas somadas por opção, na ordem de chegada.
function somarEscolhas(escolhas: EscolhaEnviada[]) {
  const soma = new Map<string, number>();
  for (const e of escolhas) soma.set(e.opcao_id, (soma.get(e.opcao_id) ?? 0) + e.quantidade);
  return soma;
}

function ordenarOpcoes(a: Opcao, b: Opcao) {
  return a.ordem - b.ordem || a.nome.localeCompare(b.nome) || a.id.localeCompare(b.id);
}

/** A primeira recusa, com as mesmas mensagens e a mesma ordem do banco; null se está tudo certo. */
export function conferirEscolhas(catalogo: CatalogoOpcoes, produtoId: string, escolhas: EscolhaEnviada[]): string | null {
  if (escolhas.some((e) => !e || typeof e.opcao_id !== 'string' || !Number.isInteger(e.quantidade)
      || e.quantidade < 1 || e.quantidade > 1000)) {
    return 'Escolhas inválidas.';
  }
  const ligados = vinculosDoProduto(catalogo, produtoId);
  const grupoDe = grupoDaOpcao(ligados);
  // Opção válida: de um grupo ligado ao produto (e ativa, já que o catálogo só tem as ativas).
  for (const e of escolhas) {
    if (!grupoDe.has(e.opcao_id)) {
      const nome = catalogo.grupos.flatMap((g) => g.opcoes).find((o) => o.id === e.opcao_id)?.nome;
      return `${nome ?? 'Opção'} não está disponível.`;
    }
  }
  const ativos = new Set(gruposDoProduto(catalogo, produtoId, escolhas).map((g) => g.id));
  const soma = somarEscolhas(escolhas);
  const doGrupo = (g: GrupoOpcoes) => g.opcoes.filter((o) => soma.has(o.id)).sort(ordenarOpcoes);

  for (const { grupo } of ligados) {
    if (!ativos.has(grupo.id) && doGrupo(grupo).length > 0) return `${grupo.nome} não vale para esta escolha.`;
  }
  for (const { grupo } of ligados) {
    if (grupo.permite_repetir) continue;
    const repetida = doGrupo(grupo).find((o) => (soma.get(o.id) ?? 0) > 1);
    if (repetida) return `${grupo.nome}: não pode repetir ${repetida.nome}.`;
  }
  for (const { grupo } of ligados) {
    const total = doGrupo(grupo).reduce((s, o) => s + (soma.get(o.id) ?? 0), 0);
    if (total > grupo.maximo) return `${grupo.nome}: escolha até ${grupo.maximo}.`;
  }
  for (const { grupo } of ligados) {
    if (!ativos.has(grupo.id)) continue;
    const total = doGrupo(grupo).reduce((s, o) => s + (soma.get(o.id) ?? 0), 0);
    if (total < grupo.minimo) {
      return grupo.maximo === 1 ? `${grupo.nome}: escolha 1.` : `${grupo.nome}: escolha pelo menos ${grupo.minimo}.`;
    }
  }
  return null;
}

// Acréscimo da opção em centavos: o preço pela outra escolha (o maior, se houver mais de um), senão o da opção.
function acrescimoCentavos(o: Opcao, escolhidas: Set<string>) {
  const condicionais = o.precos.filter((p) => escolhidas.has(p.quando_opcao_id)).map((p) => centavos(p.acrescimo));
  return condicionais.length > 0 ? Math.max(...condicionais) : centavos(o.acrescimo);
}

// Valor do grupo em centavos: comum soma acréscimo × quantidade; sabores pega o maior ou a média.
// `todas`: as opções escolhidas no item inteiro (decidem o preço pela outra escolha).
function valorGrupoCentavos(grupo: GrupoOpcoes, escolhidas: Map<string, number>, regra: RegraSabores,
                            todas: Set<string> = new Set(escolhidas.keys())) {
  const opcoes = grupo.opcoes.filter((o) => escolhidas.has(o.id));
  if (opcoes.length === 0) return 0;
  const valores = opcoes.map((o) => acrescimoCentavos(o, todas));
  if (grupo.tipo === 'sabores') {
    return regra === 'media' ? Math.round(valores.reduce((s, v) => s + v, 0) / valores.length) : Math.max(...valores);
  }
  return opcoes.reduce((s, o, i) => s + valores[i] * (escolhidas.get(o.id) ?? 0), 0);
}

/** Prévia do preço unitário (reais), a mesma conta do banco. Escolhas fora dos grupos que valem não contam. */
export function previaPreco(p: { precoBase: number; catalogo: CatalogoOpcoes; produtoId: string; escolhas: EscolhaEnviada[] }): number {
  const soma = somarEscolhas(p.escolhas);
  const total = gruposDoProduto(p.catalogo, p.produtoId, p.escolhas)
    .reduce((s, g) => s + valorGrupoCentavos(g, soma, p.catalogo.regra_sabores), centavos(p.precoBase));
  return total / 100;
}

/** Preço base no modo da tag: preco_loja no modo "loja" quando > 0; com embalagem, o preço dela. */
export function precoBase(produto: { preco_venda: number; preco_loja: number | null },
                          modo: 'deposito' | 'loja', embalagem?: Embalagem | null): number {
  const [normal, loja] = embalagem ? [embalagem.preco, embalagem.preco_loja] : [produto.preco_venda, produto.preco_loja];
  return modo === 'loja' && (loja ?? 0) > 0 ? (loja as number) : (normal ?? 0);
}

/**
 * O menor preço possível do produto (o "a partir de" da pizza), no modo depósito, sem embalagem.
 * Para cada opção dos grupos obrigatórios que decidem o preço de outra opção (o tamanho), pega as
 * opções mais baratas dos outros grupos obrigatórios; só conta um preço final maior que zero.
 */
export function precoAPartirDe(catalogo: CatalogoOpcoes,
                               produto: { id: string; preco_venda: number; preco_loja?: number | null }): number {
  const base = centavos(precoBase({ preco_venda: produto.preco_venda, preco_loja: produto.preco_loja ?? null }, 'deposito'));
  const obrigatorios = vinculosDoProduto(catalogo, produto.id)
    .filter(({ vinculo, grupo }) => !vinculo.depende_opcao_id && grupo.minimo > 0 && grupo.opcoes.length > 0)
    .map(({ grupo }) => grupo);
  const quandos = new Set(obrigatorios.flatMap((g) => g.opcoes.flatMap((o) => o.precos.map((p) => p.quando_opcao_id))));
  const decisores = obrigatorios.filter((g) => g.opcoes.some((o) => quandos.has(o.id)));

  // Combinações de uma opção de cada grupo decisor (limitadas, para catálogos grandes).
  let contextos: Opcao[][] = [[]];
  for (const g of decisores) {
    contextos = contextos.flatMap((c) => g.opcoes.map((o) => [...c, o])).slice(0, 1000);
  }

  const totais = contextos.map((contexto) => {
    const ids = new Set(contexto.map((o) => o.id));
    let total = base;
    for (const g of obrigatorios) {
      const fixa = contexto.find((o) => g.opcoes.some((x) => x.id === o.id));
      const outras = g.opcoes.filter((o) => o.id !== fixa?.id)
        .map((o) => ({ o, v: acrescimoCentavos(o, ids) }))
        .sort((a, b) => a.v - b.v)
        .slice(0, g.minimo - (fixa ? 1 : 0));
      const escolhidas = new Map<string, number>([...(fixa ? [fixa] : []), ...outras.map((x) => x.o)].map((o) => [o.id, 1]));
      total += valorGrupoCentavos(g, escolhidas, catalogo.regra_sabores, ids);
    }
    return total;
  });
  const validos = totais.filter((t) => t > 0);
  return (validos.length > 0 ? Math.min(...validos) : base) / 100;
}

/**
 * O preço do botão do balcão (VendaEditor): com preço base, o preço; produto com preço só nas
 * opções (base 0, como a pizza) mostra "a partir de R$ X" (precoAPartirDe) ou, sem preço possível
 * nas opções obrigatórias, "escolher", em vez de R$ 0,00.
 */
export function rotuloPrecoBalcao(catalogo: CatalogoOpcoes | undefined, produto: { id: string; preco_venda: number | null }): string {
  const base = Number(produto.preco_venda ?? 0);
  const temOpcoes = !!catalogo && (catalogo.vinculos.some((v) => v.produto_id === produto.id)
    || catalogo.embalagens.some((e) => e.produto_id === produto.id));
  if (base > 0 || !catalogo || !temOpcoes) return formatarReais(base);
  const minimo = precoAPartirDe(catalogo, { id: produto.id, preco_venda: 0 });
  return minimo > 0 ? `a partir de ${formatarReais(minimo)}` : 'escolher';
}

/**
 * O sinal antes do valor da opção na folha de escolhas: num grupo obrigatório de produto sem preço
 * base (a opção É o preço, "Grande R$ 47,90"), sem "+"; nos demais, "+ ".
 */
export function sinalDoAcrescimo(precoBaseProduto: number, grupo: { minimo: number }): string {
  return precoBaseProduto <= 0 && grupo.minimo > 0 ? '' : '+ ';
}

/** Chave das escolhas: ids ordenados com a quantidade somada ("id1x1|id2x1"), ou "". */
export function chaveEscolhas(escolhas: EscolhaEnviada[]): string {
  return [...somarEscolhas(escolhas)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, q]) => `${id}x${q}`).join('|');
}

/** Chave da linha do carrinho: produto + modo + embalagem + escolhas + observação. */
export function chaveLinha(p: { produtoId: string; modo: string; embalagemId?: string | null;
                                escolhas?: EscolhaEnviada[]; observacao?: string | null }): string {
  return [p.produtoId, p.modo, p.embalagemId ?? '', chaveEscolhas(p.escolhas ?? []), (p.observacao ?? '').trim()].join('::');
}

const nomeComQuantidade = (o: RetratoOpcao) => (o.quantidade > 1 ? `${o.quantidade}x ${o.nome}` : o.nome);

// "Sim"/"Não" sozinhos não dizem nada: saem sempre com o nome do grupo ("Transformar em trio?: Sim").
const SIM_NAO = new Set(['sim', 'nao']);
const ehSimNao = (o: RetratoOpcao) => SIM_NAO.has(o.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase());

function textoSabores(g: RetratoGrupo) {
  if (g.opcoes.length === 1) return `${g.nome}: ${g.opcoes[0].nome}`;
  return g.opcoes.map((o) => `1/${g.opcoes.length} ${o.nome}`).join(' / ');
}

/**
 * Linhas das escolhas para cupom, comanda e telas, sem valor em reais: a embalagem, cada grupo
 * ("<Grupo>: <Opção>"; opção com acréscimo vai em "+ <Opção>", menos Sim/Não, que fica com o grupo), os sabores ("1/2 A / 1/2 B") e a
 * observação ("OBS: <texto>").
 */
export function linhasDasEscolhas(retrato: RetratoEscolhas | null, observacao?: string | null): string[] {
  const linhas: string[] = [];
  if (retrato?.embalagem) linhas.push(`${retrato.embalagem.nome} (${retrato.embalagem.unidades} un)`);
  for (const g of retrato?.grupos ?? []) {
    if (g.tipo === 'sabores') {
      linhas.push(textoSabores(g));
      continue;
    }
    const simples = g.opcoes.filter((o) => !(o.acrescimo > 0) || ehSimNao(o));
    if (simples.length > 0) linhas.push(`${g.nome}: ${simples.map(nomeComQuantidade).join(', ')}`);
    for (const o of g.opcoes.filter((x) => x.acrescimo > 0 && !ehSimNao(x))) linhas.push(`+ ${nomeComQuantidade(o)}`);
  }
  const obs = (observacao ?? '').trim();
  if (obs) linhas.push(`OBS: ${obs}`);
  return linhas;
}

// Pontuação comum fora do Latin-1 e a troca dela (o resto fora do Latin-1 vira a letra base ou some).
const TROCAS_LATIN1: Record<string, string> = {
  '\u2018': "'", '\u2019': "'", '\u201A': "'", '\u201C': '"', '\u201D': '"', '\u201E': '"',
  '\u2013': '-', '\u2014': '-', '\u2212': '-', '\u2026': '...', '\u2022': '-', '\u20AC': 'EUR',
};

/**
 * O texto só com caracteres do Latin-1 (o que a SEFAZ aceita no xProd): a pontuação comum vira a
 * equivalente; uma letra fora dele vira a letra base (sem o acento) quando a decomposição a dá;
 * o resto (emoji, símbolos) some. Anda por ponto de código, então nunca parte um par substituto.
 */
export function textoLatin1(texto: string): string {
  let saida = '';
  for (const ch of texto) {
    if (ch.codePointAt(0)! <= 0xff) { saida += ch; continue; }
    const troca = TROCAS_LATIN1[ch];
    if (troca !== undefined) { saida += troca; continue; }
    for (const base of ch.normalize('NFKD')) if (base.codePointAt(0)! <= 0xff) saida += base;
  }
  return saida;
}

/**
 * Descrição para a nota fiscal: descrição, embalagem e escolhas separadas por ", ", em Latin-1 e
 * cortada em `max` sem reticências (o "…" está fora do Latin-1 da SEFAZ), sem vírgula nem espaço no fim.
 * Com `comGrupo`, cada grupo comum sai como "<Grupo>: <Opção>, <Opção>" (o xProd da NFC-e, Task 8).
 */
export function descricaoFiscal(descricao: string, retrato: RetratoEscolhas | null, max = 120,
                                { comGrupo = false }: { comGrupo?: boolean } = {}): string {
  const partes = [descricao];
  if (retrato?.embalagem) partes.push(retrato.embalagem.nome);
  for (const g of retrato?.grupos ?? []) {
    if (g.tipo === 'sabores' && g.opcoes.length > 1) partes.push(textoSabores(g));
    else if (comGrupo && g.opcoes.length > 0) partes.push(`${g.nome}: ${g.opcoes.map(nomeComQuantidade).join(', ')}`);
    else {
      // Sim/Não leva o grupo junto, como no cupom.
      const simNao = g.opcoes.filter(ehSimNao);
      if (simNao.length > 0) partes.push(`${g.nome}: ${simNao.map(nomeComQuantidade).join(', ')}`);
      partes.push(...g.opcoes.filter((o) => !ehSimNao(o)).map(nomeComQuantidade));
    }
  }
  const texto = textoLatin1(partes.join(', '));
  if (texto.length <= max) return texto;
  // Depois do textoLatin1 cada caractere é uma unidade só: o slice não parte nada. Se o corte cai no
  // meio de uma palavra, volta até o último espaço/vírgula dentro do limite (uma palavra só, maior
  // que o limite, é cortada seca). Nunca devolve vazio: sem palavra inteira antes do espaço, corte seco.
  const fim = /[\s,]+$/u;
  const seco = texto.slice(0, max).replace(fim, '');
  if (/[\s,]/u.test(texto[max])) return seco;
  const naPalavra = texto.slice(0, max).replace(/[^\s,]+$/u, '').replace(fim, '');
  return naPalavra.trim() ? naPalavra : seco;
}
