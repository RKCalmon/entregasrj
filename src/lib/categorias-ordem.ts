/**
 * Ordem das categorias (categorias.ordem, 0073), escolhida pelo dono/gerente em Cadastros →
 * Categorias. A mesma regra em todas as telas: ordem crescente, sem ordem no fim, empate pelo nome.
 */
export interface ComOrdem { nome: string; ordem?: number | null }

export function compararCategorias(a: ComOrdem, b: ComOrdem): number {
  const oa = a.ordem ?? Number.POSITIVE_INFINITY;
  const ob = b.ordem ?? Number.POSITIVE_INFINITY;
  if (oa !== ob) return oa < ob ? -1 : 1;
  return a.nome.localeCompare(b.nome, 'pt-BR');
}

/** Cópia da lista na ordem visível. */
export function ordenarCategorias<T extends ComOrdem>(lista: readonly T[]): T[] {
  return [...lista].sort(compararCategorias);
}

/**
 * Troca a categoria com a vizinha de cima (subir) ou de baixo, na ordem visível, e renumera de 10
 * em 10 — o mesmo que o RPC categoria_mover grava. Nulo quando não há o que mover (ponta ou id
 * ausente). A tela usa para mostrar a troca antes da resposta do banco.
 */
export function moverCategoria<T extends ComOrdem & { id: string }>(lista: readonly T[], id: string, subir: boolean): T[] | null {
  const ordenada = ordenarCategorias(lista);
  const pos = ordenada.findIndex((c) => c.id === id);
  if (pos < 0) return null;
  const viz = pos + (subir ? -1 : 1);
  if (viz < 0 || viz >= ordenada.length) return null;
  [ordenada[pos], ordenada[viz]] = [ordenada[viz], ordenada[pos]];
  return ordenada.map((c, i) => ({ ...c, ordem: (i + 1) * 10 }));
}
