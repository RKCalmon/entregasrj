import { useQuery, type QueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { MSG_SEM_PERMISSAO } from "./acesso.shared";

/**
 * Tela do dono (Bloco 3, Task 10): grupos de opções, opções, preços por outra escolha, grupos do
 * produto e embalagens. O gerente grava direto nas tabelas da 0066, pela RLS "Gerente edita a loja
 * ativa"; a equipe só lê. As funções puras validam (zod) e montam o que vai para o banco; os
 * wrappers lançam Error(mensagem do banco), e a recusa da RLS vira "Você não tem permissão para isso.".
 * As regras que só o banco confere (dois grupos de sabores, condição no mesmo grupo, produto de
 * outra loja) chegam com a mensagem do banco, sem tradução.
 */

// ---------------------------------------------------------------------------------------------
// Números digitados ("14,90", "1.234,56", "8.9").

/** Texto do campo em número: vazio → null; inválido → NaN. */
export function paraNumero(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  let s = v.replace(/R\$/g, "").replace(/\s+/g, "");
  if (s === "") return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

const centavos = (n: number) => Math.round(n * 100) / 100;

/** Valor em reais para o campo de texto ("8,90"). */
export function paraCampo(n: number | string | null | undefined): string {
  if (n === null || n === undefined || n === "") return "";
  return Number(n).toFixed(2).replace(".", ",");
}

/** Preço de cada unidade da embalagem, em centavos com meio para cima. */
export function precoPorUnidade(preco: number, unidades: number): number {
  if (!(unidades > 0)) return 0;
  return Math.round(Math.round(preco * 100) / unidades) / 100;
}

// Campo numérico: aceita número ou texto; vazio cai no "obrigatório" do zod.
const numero = (obrigatorio: string) =>
  z.preprocess((v) => {
    const n = paraNumero(v as string | number | null | undefined);
    return n === null ? undefined : n;
  }, z.number({ required_error: obrigatorio, invalid_type_error: obrigatorio }));

const textoOpcional = z.preprocess(
  (v) => (typeof v === "string" ? v.trim() || null : v ?? null),
  z.string().max(200, "Instrução muito longa (máximo 200 letras).").nullable(),
);
const nome = z.string({ required_error: "Informe o nome." }).trim().min(1, "Informe o nome.").max(80, "Nome muito longo (máximo 80 letras).");
const ordem = numero("Ordem inválida.").pipe(z.number().int("Ordem inválida.")).default(0);

// ---------------------------------------------------------------------------------------------
// Validação antes de gravar.

export const grupoSchema = z.object({
  nome,
  instrucao: textoOpcional,
  tipo: z.enum(["comum", "sabores"], { errorMap: () => ({ message: "Tipo inválido." }) }),
  minimo: numero("Informe o mínimo.").pipe(z.number().int("O mínimo é um número inteiro.").min(0, "O mínimo não pode ser negativo.")),
  maximo: numero("Informe o máximo.").pipe(z.number().int("O máximo é um número inteiro.").min(1, "O máximo precisa ser pelo menos 1.")),
  permite_repetir: z.boolean().default(false),
  ativo: z.boolean().default(true),
}).superRefine((g, ctx) => {
  if (g.maximo < g.minimo) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["maximo"], message: "O máximo não pode ser menor que o mínimo." });
  if (g.tipo === "sabores" && g.permite_repetir) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["permite_repetir"], message: "Sabores não podem repetir." });
});
export type GrupoDados = z.infer<typeof grupoSchema>;

export const opcaoSchema = z.object({
  nome,
  acrescimo: numero("Informe o acréscimo.").pipe(z.number().min(0, "O acréscimo não pode ser negativo.")).transform(centavos),
  produto_id: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().uuid("Produto inválido.").nullable()),
  ativo: z.boolean().default(true),
  ordem,
});
export type OpcaoDados = z.infer<typeof opcaoSchema>;

export const embalagemSchema = z.object({
  nome,
  unidades: numero("Informe as unidades.").pipe(z.number().int("As unidades são um número inteiro.").min(2, "A embalagem precisa ter pelo menos 2 unidades.")),
  preco: numero("Informe o preço.").pipe(z.number().gt(0, "O preço precisa ser maior que zero.")).transform(centavos),
  preco_loja: z.preprocess((v) => {
    const n = paraNumero(v as string | number | null | undefined);
    return n === null ? null : n;
  }, z.number({ invalid_type_error: "Preço da loja inválido." }).gt(0, "O preço da loja precisa ser maior que zero.").nullable())
    .transform((n) => (n === null ? null : centavos(n))),
  ativo: z.boolean().default(true),
  ordem,
});
export type EmbalagemDados = z.infer<typeof embalagemSchema>;

/** Primeira mensagem do zod, ou os dados validados. */
export function validar<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, dados: unknown): T {
  const r = schema.safeParse(dados);
  if (!r.success) throw new Error(r.error.issues[0]?.message ?? "Dados inválidos.");
  return r.data;
}

// ---------------------------------------------------------------------------------------------
// "Preço muda conforme…": a grade opção × opção da outra escolha.

export interface PrecoLinha { opcao_id: string; quando_opcao_id: string; acrescimo: number }
export type Grade = Record<string, Record<string, number | "" | string>>;

/** Células preenchidas da grade em linhas de opcao_precos. Célula vazia não grava. */
export function precosPorOpcao(grade: Grade): PrecoLinha[] {
  const linhas: PrecoLinha[] = [];
  for (const [opcao_id, colunas] of Object.entries(grade)) {
    for (const [quando_opcao_id, valor] of Object.entries(colunas)) {
      const n = paraNumero(valor as string | number);
      if (n === null) continue;
      if (Number.isNaN(n) || n < 0) throw new Error(`Acréscimo inválido: ${String(valor).trim()}.`);
      linhas.push({ opcao_id, quando_opcao_id, acrescimo: centavos(n) });
    }
  }
  return linhas;
}

/** A grade a partir das linhas gravadas das opções do grupo, no formato do campo ("8,90"). */
export function gradeDosPrecos(existentes: { opcao_id: string; quando_opcao_id: string; acrescimo: number | string }[],
                               opcaoIds: string[]): Record<string, Record<string, string>> {
  const doGrupo = new Set(opcaoIds);
  const grade: Record<string, Record<string, string>> = {};
  for (const p of existentes) {
    if (!doGrupo.has(p.opcao_id)) continue;
    (grade[p.opcao_id] ??= {})[p.quando_opcao_id] = paraCampo(p.acrescimo);
  }
  return grade;
}

/** O grupo das colunas da grade (o grupo de que o preço depende), ou null se não há preço gravado. */
export function grupoDaCondicao(existentes: { opcao_id: string; quando_opcao_id: string }[], opcaoIds: string[],
                                opcoes: { id: string; grupo_id: string }[]): string | null {
  const doGrupo = new Set(opcaoIds);
  const grupoDe = new Map(opcoes.map((o) => [o.id, o.grupo_id]));
  for (const p of existentes) {
    if (doGrupo.has(p.opcao_id)) return grupoDe.get(p.quando_opcao_id) ?? null;
  }
  return null;
}

/**
 * O que muda no banco: apaga primeiro o que saiu da grade (inclusive tudo do grupo antigo, quando a
 * condição troca de grupo, porque o gatilho só aceita um grupo por opção) e grava o que é novo ou mudou.
 */
export function diffPrecos(existentes: { opcao_id: string; quando_opcao_id: string; acrescimo: number | string }[],
                           novos: PrecoLinha[]): { apagar: { opcao_id: string; quando_opcao_id: string }[]; gravar: PrecoLinha[] } {
  const chave = (p: { opcao_id: string; quando_opcao_id: string }) => `${p.opcao_id}::${p.quando_opcao_id}`;
  const novosPorChave = new Map(novos.map((p) => [chave(p), p]));
  const atuais = new Map(existentes.map((p) => [chave(p), Math.round(Number(p.acrescimo) * 100)]));
  return {
    apagar: existentes.filter((p) => !novosPorChave.has(chave(p))).map((p) => ({ opcao_id: p.opcao_id, quando_opcao_id: p.quando_opcao_id })),
    gravar: novos.filter((p) => atuais.get(chave(p)) !== Math.round(p.acrescimo * 100)),
  };
}

/**
 * A ordem segura de gravar a grade (salvarPrecos):
 * - `trocam`: opções cuja condição troca de grupo (o gatilho aceita um grupo só por opção): todos os
 *   preços antigos delas saem ANTES, num delete único;
 * - `gravar`: o novo ou mudado (upsert);
 * - `sobras`: o que saiu da grade nas demais opções, apagado POR ÚLTIMO, por opção.
 * Assim uma falha no meio nunca deixa uma opção sem preço por engano (cair no acréscimo base em silêncio).
 */
export function planoDosPrecos(existentes: { opcao_id: string; quando_opcao_id: string; acrescimo: number | string }[],
                               novos: PrecoLinha[], opcoes: { id: string; grupo_id: string }[]):
  { trocam: string[]; gravar: PrecoLinha[]; sobras: { opcao_id: string; quando: string[] }[] } {
  const grupoDe = new Map(opcoes.map((o) => [o.id, o.grupo_id]));
  const grupoDaOpcao = (linhas: { opcao_id: string; quando_opcao_id: string }[], id: string) => {
    const l = linhas.find((x) => x.opcao_id === id);
    return l ? grupoDe.get(l.quando_opcao_id) ?? null : null;
  };
  const ids = [...new Set(existentes.map((p) => p.opcao_id))];
  const trocam = ids.filter((id) => {
    const antes = grupoDaOpcao(existentes, id);
    const depois = grupoDaOpcao(novos, id);
    return depois !== null && antes !== depois;
  });
  const trocou = new Set(trocam);
  const { apagar, gravar } = diffPrecos(existentes.filter((p) => !trocou.has(p.opcao_id)), novos.filter((p) => !trocou.has(p.opcao_id)));
  const sobras = new Map<string, string[]>();
  for (const a of apagar) sobras.set(a.opcao_id, [...(sobras.get(a.opcao_id) ?? []), a.quando_opcao_id]);
  return {
    trocam,
    gravar: [...novos.filter((p) => trocou.has(p.opcao_id)), ...gravar],
    sobras: [...sobras].map(([opcao_id, quando]) => ({ opcao_id, quando })),
  };
}

// ---------------------------------------------------------------------------------------------
// Ordem (setas ↑ ↓) e condição "só aparece se…".

/**
 * Move o item uma posição (-1 sobe, 1 desce) e numera 0, 1, 2… pela posição. Devolve só o que
 * mudou de ordem; na ponta, nada.
 */
export function reordenar<T extends { id: string; ordem: number }>(itens: T[], id: string, direcao: -1 | 1): { id: string; ordem: number }[] {
  const lista = [...itens].sort((a, b) => a.ordem - b.ordem);
  const i = lista.findIndex((x) => x.id === id);
  const j = i + direcao;
  if (i < 0 || j < 0 || j >= lista.length) return [];
  [lista[i], lista[j]] = [lista[j], lista[i]];
  return lista.map((x, ordem) => ({ id: x.id, ordem, antes: x.ordem }))
    .filter((x) => x.ordem !== x.antes)
    .map(({ id: i2, ordem: o }) => ({ id: i2, ordem: o }));
}

interface VinculoLinha { produto_id: string; grupo_id: string; ordem: number; depende_opcao_id: string | null }
interface OpcaoLinhaMin { id: string; grupo_id: string; nome: string; ordem: number; ativo: boolean }

/** Opções que podem ser a condição de um grupo do produto: as dos OUTROS grupos ligados a ele. */
export function opcoesDaCondicao(p: { produtoId: string; grupoId: string; vinculos: VinculoLinha[];
                                      grupos: { id: string; nome: string }[]; opcoes: OpcaoLinhaMin[] }): { id: string; rotulo: string }[] {
  const nomeDo = new Map(p.grupos.map((g) => [g.id, g.nome]));
  const outros = p.vinculos.filter((v) => v.produto_id === p.produtoId && v.grupo_id !== p.grupoId)
    .sort((a, b) => a.ordem - b.ordem);
  return outros.flatMap((v) => p.opcoes.filter((o) => o.grupo_id === v.grupo_id)
    .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
    .map((o) => ({ id: o.id, rotulo: `${nomeDo.get(v.grupo_id) ?? "Grupo"}: ${o.nome}${o.ativo ? "" : " (pausada)"}` })));
}

/** Grupos do produto cuja condição é uma opção deste grupo (desligá-lo deixaria a condição sem dono). */
export function dependentesDoGrupo(p: { produtoId: string; grupoId: string; vinculos: VinculoLinha[];
                                        opcoes: { id: string; grupo_id: string }[] }): string[] {
  const doGrupo = new Set(p.opcoes.filter((o) => o.grupo_id === p.grupoId).map((o) => o.id));
  return p.vinculos.filter((v) => v.produto_id === p.produtoId && v.depende_opcao_id && doGrupo.has(v.depende_opcao_id))
    .map((v) => v.grupo_id);
}

/**
 * Os grupos, em qualquer produto, que só aparecem com uma destas opções ("só aparece se…"), como
 * "<Grupo> (<Produto>)". Excluir as opções tira esses grupos dos produtos; pausá-las os esconde.
 */
export function dependentesDasOpcoes(opcaoIds: string[],
                                     dados: { grupos: { id: string; nome: string }[]; vinculos: VinculoLinha[] },
                                     produtos: { id: string; descricao: string }[]): string[] {
  const ids = new Set(opcaoIds);
  const grupo = new Map(dados.grupos.map((g) => [g.id, g.nome]));
  const produto = new Map(produtos.map((p) => [p.id, p.descricao]));
  return dados.vinculos.filter((v) => v.depende_opcao_id && ids.has(v.depende_opcao_id))
    .map((v) => `${grupo.get(v.grupo_id) ?? "Grupo"} (${produto.get(v.produto_id) ?? "produto"})`)
    .sort((a, b) => a.localeCompare(b));
}

/** A confirmação de excluir o grupo, com os grupos de outros produtos que dependem das opções dele. */
export function avisoExcluirGrupo(nomeGrupo: string, dependentes: string[]): string {
  const extra = dependentes.length > 0
    ? ` Os grupos que só aparecem com uma opção dele também saem dos produtos: ${dependentes.join(", ")}.`
    : "";
  return `Excluir o grupo ${nomeGrupo}? As opções, os preços e as ligações com produtos saem juntos.${extra}`
    + ` As vendas já feitas não mudam. Para só esconder, desligue "Ativo".`;
}

/** A confirmação de pausar uma opção ou um grupo com dependentes; sem dependentes, null (não pergunta). */
export function avisoPausar(oQue: "a opção" | "o grupo", nome: string, dependentes: string[]): string | null {
  if (dependentes.length === 0) return null;
  const pausado = oQue === "a opção" ? "pausada" : "pausado";
  const dele = oQue === "a opção" ? "dela" : "dele";
  return `Pausar ${oQue} ${nome}? Enquanto estiver ${pausado}, deixam de aparecer os grupos que dependem ${dele}: ${dependentes.join(", ")}.`;
}

// ---------------------------------------------------------------------------------------------
// Erros do banco.

export interface ErroDb { code?: string; message: string }

/** Recusa da RLS → mensagem de permissão; nome repetido → frase legível; o resto como veio do banco. */
export function mensagemDoErro(e: ErroDb): string {
  if (e.code === "42501" || /row-level security/i.test(e.message)) return MSG_SEM_PERMISSAO;
  if (e.code === "23505") {
    if (e.message.includes("opcoes_grupo_nome_key")) return "Já existe uma opção com esse nome neste grupo.";
    if (e.message.includes("produto_embalagens_produto_nome_key")) return "Já existe uma embalagem com esse nome neste produto.";
    if (e.message.includes("produto_opcao_grupos_pkey")) return "Este grupo já está ligado ao produto.";
  }
  return e.message;
}

// ---------------------------------------------------------------------------------------------
// Leitura e gravação (RLS do gerente).

export interface GrupoLinha { id: string; nome: string; instrucao: string | null; tipo: "comum" | "sabores"; minimo: number;
                              maximo: number; permite_repetir: boolean; ativo: boolean }
export interface OpcaoLinha { id: string; grupo_id: string; nome: string; ordem: number; ativo: boolean; acrescimo: number;
                              produto_id: string | null }
export interface EmbalagemLinha { id: string; produto_id: string; nome: string; unidades: number; preco: number;
                                  preco_loja: number | null; ativo: boolean; ordem: number }
export interface DadosOpcoesAdmin {
  grupos: GrupoLinha[];
  opcoes: OpcaoLinha[];
  precos: PrecoLinha[];
  vinculos: VinculoLinha[];
  embalagens: EmbalagemLinha[];
}

// TODO(tipos do Lovable): as tabelas da 0066 entram nos tipos gerados na regeneração.
type TabelaAdmin = "opcao_grupos" | "opcoes" | "opcao_precos" | "produto_opcao_grupos" | "produto_embalagens";
type Resposta = { data: unknown; error: ErroDb | null };
interface Consulta extends PromiseLike<Resposta> {
  eq: (coluna: string, valor: string) => Consulta;
  in: (coluna: string, valores: string[]) => Consulta;
  select: (colunas: string) => Consulta;
}
interface Tabela {
  select: (colunas: string) => Consulta;
  insert: (linhas: object | object[]) => Consulta;
  upsert: (linhas: object | object[], opcoes: { onConflict: string }) => Consulta;
  update: (valores: object) => Consulta;
  delete: () => Consulta;
}
const db = () => supabase as unknown as { from: (t: TabelaAdmin) => Tabela };

/** Lança a mensagem do erro; sem linha devolvida, a RLS não deixou gravar (sem erro). */
async function linhas<T = { id: string }>(consulta: PromiseLike<Resposta>): Promise<T[]> {
  const { data, error } = await consulta;
  if (error) throw new Error(mensagemDoErro(error));
  if (!Array.isArray(data) || data.length === 0) throw new Error(MSG_SEM_PERMISSAO);
  return data as T[];
}

/**
 * Delete: lança a mensagem do erro; sem linha de volta é sucesso (outro aparelho já apagou: o estado
 * final é o pedido). A tela recarrega depois de qualquer gravação.
 */
async function apagar(consulta: PromiseLike<Resposta>): Promise<void> {
  const { error } = await consulta;
  if (error) throw new Error(mensagemDoErro(error));
}

async function ler<T>(consulta: PromiseLike<Resposta>): Promise<T[]> {
  const { data, error } = await consulta;
  if (error) throw new Error(mensagemDoErro(error));
  return (data ?? []) as T[];
}

const n = (v: unknown) => Number(v);

/** Tudo da loja, inclusive o que está pausado (a tela do dono precisa retomar). */
export async function buscarOpcoesAdmin(depositoId: string): Promise<DadosOpcoesAdmin> {
  const daLoja = (t: TabelaAdmin, colunas: string) => db().from(t).select(colunas).eq("deposito_id", depositoId);
  const [grupos, opcoes, precos, vinculos, embalagens] = await Promise.all([
    ler<GrupoLinha>(daLoja("opcao_grupos", "id, nome, instrucao, tipo, minimo, maximo, permite_repetir, ativo")),
    ler<OpcaoLinha>(daLoja("opcoes", "id, grupo_id, nome, ordem, ativo, acrescimo, produto_id")),
    ler<PrecoLinha>(daLoja("opcao_precos", "opcao_id, quando_opcao_id, acrescimo")),
    ler<VinculoLinha>(daLoja("produto_opcao_grupos", "produto_id, grupo_id, ordem, depende_opcao_id")),
    ler<EmbalagemLinha>(daLoja("produto_embalagens", "id, produto_id, nome, unidades, preco, preco_loja, ativo, ordem")),
  ]);
  return {
    grupos: grupos.map((g) => ({ ...g, minimo: n(g.minimo), maximo: n(g.maximo) }))
      .sort((a, b) => a.nome.localeCompare(b.nome) || (a.id < b.id ? -1 : 1)),
    opcoes: opcoes.map((o) => ({ ...o, ordem: n(o.ordem), acrescimo: n(o.acrescimo) }))
      .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome)),
    precos: precos.map((p) => ({ ...p, acrescimo: n(p.acrescimo) })),
    vinculos: vinculos.map((v) => ({ ...v, ordem: n(v.ordem) })).sort((a, b) => a.ordem - b.ordem),
    embalagens: embalagens.map((e) => ({ ...e, unidades: n(e.unidades), preco: n(e.preco), ordem: n(e.ordem),
                                         preco_loja: e.preco_loja == null ? null : n(e.preco_loja) }))
      .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome)),
  };
}

export const CHAVE_OPCOES_ADMIN = "opcoes-admin";

export function useOpcoesAdmin(depositoId: string | undefined | null) {
  return useQuery({
    queryKey: [CHAVE_OPCOES_ADMIN, depositoId],
    enabled: !!depositoId,
    queryFn: () => buscarOpcoesAdmin(depositoId!),
    staleTime: 15_000,
  });
}

export type ProdutoDaLoja = { id: string; codigo: string | null; descricao: string; ativo: boolean };

/** Produtos da loja ativa (RLS) para ligar a uma opção: a venda baixa 1 unidade por opção escolhida. */
export function useProdutosDaLoja(depositoId: string | null | undefined) {
  return useQuery({
    queryKey: ["produtos-mini-opcoes", depositoId],
    enabled: !!depositoId,
    queryFn: async () => {
      const { data, error } = await supabase.from("produtos").select("id, codigo, descricao, ativo")
        .eq("deposito_id", depositoId!).order("descricao");
      if (error) throw new Error(error.message);
      return (data ?? []) as ProdutoDaLoja[];
    },
  });
}

/** Depois de gravar: a tela do dono e o catálogo da folha de escolhas (useCatalogoOpcoesEquipe). */
export function recarregarOpcoes(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: [CHAVE_OPCOES_ADMIN] });
  void qc.invalidateQueries({ queryKey: ["catalogo-opcoes"] });
  void qc.invalidateQueries({ queryKey: ["portal-pedido-publico"] });
}

export async function salvarGrupo(depositoId: string, dados: unknown, id?: string | null): Promise<string> {
  const g = validar(grupoSchema, dados);
  const t = db().from("opcao_grupos");
  const r = id
    ? await linhas(t.update(g).eq("id", id).eq("deposito_id", depositoId).select("id"))
    : await linhas(t.insert({ ...g, deposito_id: depositoId }).select("id"));
  return r[0].id;
}

export async function excluirGrupo(depositoId: string, id: string): Promise<void> {
  await apagar(db().from("opcao_grupos").delete().eq("id", id).eq("deposito_id", depositoId).select("id"));
}

export async function salvarOpcao(depositoId: string, grupoId: string, dados: unknown, id?: string | null): Promise<string> {
  const o = validar(opcaoSchema, dados);
  const t = db().from("opcoes");
  const r = id
    ? await linhas(t.update(o).eq("id", id).eq("deposito_id", depositoId).select("id"))
    : await linhas(t.insert({ ...o, grupo_id: grupoId, deposito_id: depositoId }).select("id"));
  return r[0].id;
}

/** Pausar ou retomar a opção ("Camarão acabou"). */
export async function pausarOpcao(depositoId: string, id: string, ativo: boolean): Promise<void> {
  await linhas(db().from("opcoes").update({ ativo }).eq("id", id).eq("deposito_id", depositoId).select("id"));
}

export async function excluirOpcao(depositoId: string, id: string): Promise<void> {
  await apagar(db().from("opcoes").delete().eq("id", id).eq("deposito_id", depositoId).select("id"));
}

// Reordenar são várias requisições: se uma falha no meio, a ordem fica pela metade. A mensagem diz
// isso, e a tela recarrega a lista (executar → recarregarOpcoes) para mostrar o que ficou gravado.
async function emOrdem(mudancas: { id: string; ordem: number }[], gravar: (m: { id: string; ordem: number }) => Promise<unknown>) {
  try {
    for (const m of mudancas) await gravar(m);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`A nova ordem não foi gravada inteira (${msg}). A lista foi recarregada; confira e tente de novo.`);
  }
}

/** Grava a nova ordem das linhas que mudaram (resultado de `reordenar`). */
export async function salvarOrdem(depositoId: string, tabela: "opcoes" | "produto_embalagens",
                                  mudancas: { id: string; ordem: number }[]): Promise<void> {
  await emOrdem(mudancas, (m) =>
    linhas(db().from(tabela).update({ ordem: m.ordem }).eq("id", m.id).eq("deposito_id", depositoId).select("id")));
}

/** A nova ordem dos grupos ligados a um produto (as setas da seção "Grupos de opções"). */
export async function salvarOrdemDosGrupos(depositoId: string, produtoId: string,
                                           mudancas: { id: string; ordem: number }[]): Promise<void> {
  await emOrdem(mudancas, (m) => ajustarLigacao(depositoId, produtoId, m.id, { ordem: m.ordem }));
}

/**
 * Grava a grade "Preço muda conforme…" das opções de um grupo, na ordem de planoDosPrecos: se a
 * condição troca de grupo, um delete único (.in) dos preços antigos dessas opções; depois o upsert
 * do novo ou mudado; por último, as sobras. Uma falha no meio nunca apaga antes de gravar (fora da
 * troca de grupo, que o gatilho exige); a tela recarrega a grade depois de qualquer tentativa.
 */
export async function salvarPrecos(depositoId: string, existentes: PrecoLinha[], novos: PrecoLinha[],
                                   opcoes: { id: string; grupo_id: string }[]): Promise<void> {
  const { trocam, gravar, sobras } = planoDosPrecos(existentes, novos, opcoes);
  if (trocam.length > 0) {
    await apagar(db().from("opcao_precos").delete().eq("deposito_id", depositoId).in("opcao_id", trocam).select("opcao_id"));
  }
  if (gravar.length > 0) {
    await linhas(db().from("opcao_precos")
      .upsert(gravar.map((p) => ({ ...p, deposito_id: depositoId })), { onConflict: "opcao_id,quando_opcao_id" })
      .select("opcao_id"));
  }
  for (const s of sobras) {
    await apagar(db().from("opcao_precos").delete().eq("opcao_id", s.opcao_id).in("quando_opcao_id", s.quando)
      .eq("deposito_id", depositoId).select("opcao_id"));
  }
}

export async function ligarGrupo(depositoId: string, produtoId: string, grupoId: string, ordem: number,
                                 dependeOpcaoId: string | null = null): Promise<void> {
  await linhas(db().from("produto_opcao_grupos")
    .insert({ produto_id: produtoId, grupo_id: grupoId, ordem, depende_opcao_id: dependeOpcaoId, deposito_id: depositoId })
    .select("grupo_id"));
}

/** Muda a ordem ou a condição ("só aparece se…") de um grupo já ligado ao produto. */
export async function ajustarLigacao(depositoId: string, produtoId: string, grupoId: string,
                                     valores: { ordem?: number; depende_opcao_id?: string | null }): Promise<void> {
  await linhas(db().from("produto_opcao_grupos").update(valores)
    .eq("produto_id", produtoId).eq("grupo_id", grupoId).eq("deposito_id", depositoId).select("grupo_id"));
}

export async function desligarGrupo(depositoId: string, produtoId: string, grupoId: string): Promise<void> {
  await apagar(db().from("produto_opcao_grupos").delete()
    .eq("produto_id", produtoId).eq("grupo_id", grupoId).eq("deposito_id", depositoId).select("grupo_id"));
}

export async function salvarEmbalagem(depositoId: string, produtoId: string, dados: unknown, id?: string | null): Promise<string> {
  const e = validar(embalagemSchema, dados);
  const t = db().from("produto_embalagens");
  const r = id
    ? await linhas(t.update(e).eq("id", id).eq("deposito_id", depositoId).select("id"))
    : await linhas(t.insert({ ...e, produto_id: produtoId, deposito_id: depositoId }).select("id"));
  return r[0].id;
}

/** Apagar a embalagem não mexe nas vendas: o item guarda o retrato (embalagem_id vira nulo). */
export async function excluirEmbalagem(depositoId: string, id: string): Promise<void> {
  await apagar(db().from("produto_embalagens").delete().eq("id", id).eq("deposito_id", depositoId).select("id"));
}
