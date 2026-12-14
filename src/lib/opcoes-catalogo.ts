import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { CatalogoOpcoes, GrupoOpcoes, Opcao, RegraSabores } from "./opcoes.shared";

/**
 * Catálogo de opções da loja ativa para a equipe (Bloco 3): lê as cinco tabelas (0066) pela RLS
 * "Equipe lê a loja ativa" e monta o mesmo formato de catalogo_opcoes (0067), com os mesmos
 * filtros (só ativos) e a mesma ordem. O tempo real (REALTIME_TABLES, useRealtimeSync) invalida
 * a consulta quando o gerente muda algo.
 */

type Num = number | string;
export interface LinhasCatalogo {
  regra_sabores: RegraSabores | null;
  grupos: { id: string; nome: string; instrucao: string | null; tipo: string; minimo: number; maximo: number;
            permite_repetir: boolean; ativo: boolean }[];
  opcoes: { id: string; grupo_id: string; nome: string; ordem: number; ativo: boolean; acrescimo: Num }[];
  precos: { opcao_id: string; quando_opcao_id: string; acrescimo: Num }[];
  vinculos: { produto_id: string; grupo_id: string; ordem: number; depende_opcao_id: string | null }[];
  embalagens: { id: string; produto_id: string; nome: string; unidades: number; preco: Num; preco_loja: Num | null;
                ativo: boolean; ordem: number }[];
}

// Ordem do Postgres para os textos de ordenação desempatarem igual em todo lugar (ids e nomes).
const porTexto = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const porOrdemNome = <T extends { ordem: number; nome: string; id: string }>(a: T, b: T) =>
  a.ordem - b.ordem || a.nome.localeCompare(b.nome) || porTexto(a.id, b.id);

/** As linhas das tabelas no formato de catalogo_opcoes: só grupos, opções e embalagens ativos. */
export function montarCatalogoOpcoes(l: LinhasCatalogo): CatalogoOpcoes {
  const opcoesAtivas = l.opcoes.filter((o) => o.ativo);
  const ativa = new Map(opcoesAtivas.map((o) => [o.id, o]));
  const grupos: GrupoOpcoes[] = l.grupos.filter((g) => g.ativo)
    .sort((a, b) => a.nome.localeCompare(b.nome) || porTexto(a.id, b.id))
    .map((g) => ({
      id: g.id, nome: g.nome, instrucao: g.instrucao, tipo: g.tipo === "sabores" ? "sabores" : "comum",
      minimo: Number(g.minimo), maximo: Number(g.maximo), permite_repetir: !!g.permite_repetir,
      opcoes: opcoesAtivas.filter((o) => o.grupo_id === g.id).sort(porOrdemNome).map((o): Opcao => ({
        id: o.id, nome: o.nome, acrescimo: Number(o.acrescimo), ordem: Number(o.ordem),
        precos: l.precos.filter((p) => p.opcao_id === o.id && ativa.has(p.quando_opcao_id))
          .sort((a, b) => porOrdemNome(ativa.get(a.quando_opcao_id)!, ativa.get(b.quando_opcao_id)!))
          .map((p) => ({ quando_opcao_id: p.quando_opcao_id, acrescimo: Number(p.acrescimo) })),
      })),
    }));
  const grupoAtivo = new Map(grupos.map((g) => [g.id, g]));
  const vinculos = l.vinculos.filter((v) => grupoAtivo.has(v.grupo_id))
    .sort((a, b) => porTexto(a.produto_id, b.produto_id) || a.ordem - b.ordem
      || grupoAtivo.get(a.grupo_id)!.nome.localeCompare(grupoAtivo.get(b.grupo_id)!.nome) || porTexto(a.grupo_id, b.grupo_id))
    .map((v) => ({ produto_id: v.produto_id, grupo_id: v.grupo_id, ordem: Number(v.ordem), depende_opcao_id: v.depende_opcao_id }));
  const embalagens = l.embalagens.filter((e) => e.ativo)
    .sort((a, b) => porTexto(a.produto_id, b.produto_id) || porOrdemNome(a, b))
    .map((e) => ({ id: e.id, produto_id: e.produto_id, nome: e.nome, unidades: Number(e.unidades), preco: Number(e.preco),
                   preco_loja: e.preco_loja == null ? null : Number(e.preco_loja) }));
  return { regra_sabores: l.regra_sabores === "media" ? "media" : "maior", grupos, vinculos, embalagens };
}

/** Produto que abre a folha de escolhas: tem grupo ligado (ativo) ou embalagem ativa. */
export function temEscolhas(catalogo: CatalogoOpcoes | undefined, produtoId: string): boolean {
  if (!catalogo) return false;
  return catalogo.vinculos.some((v) => v.produto_id === produtoId) || catalogo.embalagens.some((e) => e.produto_id === produtoId);
}

/**
 * Estado do catálogo de opções para os botões de produto da equipe. Só "pronto" libera o botão:
 * sem o catálogo não dá para saber se o produto abre a folha, e um produto com grupo ou embalagem
 * não pode entrar pelo clique simples. Consulta desligada (loja ainda desconhecida) e carregando
 * têm status "pending" no React Query v5; erro pede "Tentar de novo".
 */
export type EstadoCatalogo = "pronto" | "carregando" | "sem-loja" | "erro";
export function estadoDoCatalogo(q: { status: "pending" | "error" | "success"; fetchStatus: "fetching" | "paused" | "idle" },
                                 depositoId: string | null | undefined): EstadoCatalogo {
  if (q.status === "success") return "pronto";
  if (q.status === "error") return "erro";
  return depositoId ? "carregando" : "sem-loja";
}

// TODO(tipos do Lovable): as tabelas da 0066 entram nos tipos gerados na regeneração.
type TabelaOpcoes = "opcao_grupos" | "opcoes" | "opcao_precos" | "produto_opcao_grupos" | "produto_embalagens" | "empresa_config";
type Consulta = PromiseLike<{ data: unknown; error: { message: string } | null }> & {
  eq: (coluna: string, valor: string) => Consulta;
  maybeSingle: () => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
type Cliente = { from: (t: TabelaOpcoes) => { select: (colunas: string) => Consulta } };

async function ler<T>(consulta: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await consulta;
  if (error) throw new Error(error.message);
  return data as T;
}

/** Lê o catálogo de opções da loja (RLS da equipe). Lança Error(mensagem do banco). */
export async function buscarCatalogoOpcoesEquipe(depositoId: string): Promise<CatalogoOpcoes> {
  const db = supabase as unknown as Cliente;
  const daLoja = (t: TabelaOpcoes, colunas: string) => db.from(t).select(colunas).eq("deposito_id", depositoId);
  const [config, grupos, opcoes, precos, vinculos, embalagens] = await Promise.all([
    ler<{ regra_sabores: RegraSabores | null } | null>(daLoja("empresa_config", "regra_sabores").maybeSingle()),
    ler<LinhasCatalogo["grupos"]>(daLoja("opcao_grupos", "id, nome, instrucao, tipo, minimo, maximo, permite_repetir, ativo")),
    ler<LinhasCatalogo["opcoes"]>(daLoja("opcoes", "id, grupo_id, nome, ordem, ativo, acrescimo")),
    ler<LinhasCatalogo["precos"]>(daLoja("opcao_precos", "opcao_id, quando_opcao_id, acrescimo")),
    ler<LinhasCatalogo["vinculos"]>(daLoja("produto_opcao_grupos", "produto_id, grupo_id, ordem, depende_opcao_id")),
    ler<LinhasCatalogo["embalagens"]>(daLoja("produto_embalagens", "id, produto_id, nome, unidades, preco, preco_loja, ativo, ordem")),
  ]);
  return montarCatalogoOpcoes({
    regra_sabores: config?.regra_sabores ?? null,
    grupos: grupos ?? [], opcoes: opcoes ?? [], precos: precos ?? [], vinculos: vinculos ?? [], embalagens: embalagens ?? [],
  });
}

/** Catálogo de opções da loja para a tela da equipe. Desligado até a loja ser conhecida. */
export function useCatalogoOpcoesEquipe(depositoId: string | undefined) {
  return useQuery({
    queryKey: ["catalogo-opcoes", depositoId],
    enabled: !!depositoId,
    queryFn: () => buscarCatalogoOpcoesEquipe(depositoId!),
    staleTime: 30_000,
  });
}
