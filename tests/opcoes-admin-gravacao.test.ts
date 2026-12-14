import { afterEach, describe, expect, mock, test } from 'bun:test';

// Supabase falso que registra cada requisição (tabela, operação e filtros) na ordem em que ela é
// enviada, e responde com o que o teste mandar.
type Op = { tabela: string; op: string; filtros: Array<[string, string, unknown]>; linhas?: unknown };
const ops: Op[] = [];
let responder: (op: Op) => { data: unknown; error: { message: string; code?: string } | null } = () => ({ data: [{ id: 'x' }], error: null });
function consulta(op: Op) {
  const q: Record<string, unknown> = {};
  q.eq = (c: string, v: unknown) => { op.filtros.push(['eq', c, v]); return q; };
  q.in = (c: string, v: unknown) => { op.filtros.push(['in', c, v]); return q; };
  q.select = () => q;
  q.then = (ok: (r: unknown) => unknown, erro: (e: unknown) => unknown) => {
    ops.push(op);
    return Promise.resolve(responder(op)).then(ok, erro);
  };
  return q;
}
mock.module('@/integrations/supabase/client', () => ({
  supabase: {
    from: (tabela: string) => ({
      select: () => consulta({ tabela, op: 'select', filtros: [] }),
      insert: (linhas: unknown) => consulta({ tabela, op: 'insert', filtros: [], linhas }),
      upsert: (linhas: unknown) => consulta({ tabela, op: 'upsert', filtros: [], linhas }),
      update: (linhas: unknown) => consulta({ tabela, op: 'update', filtros: [], linhas }),
      delete: () => consulta({ tabela, op: 'delete', filtros: [] }),
    }),
  },
}));
const { excluirGrupo, excluirOpcao, desligarGrupo, excluirEmbalagem, salvarPrecos, salvarOrdem, salvarOrdemDosGrupos } =
  await import('../src/lib/opcoes-admin');

afterEach(() => { ops.length = 0; responder = () => ({ data: [{ id: 'x' }], error: null }); });

// Borda (grupo b) com preço por Tamanho (grupo t: p, g) ou por Massa (grupo m: fina).
const opcoes = [
  { id: 'borda', grupo_id: 'b' }, { id: 'cheddar', grupo_id: 'b' },
  { id: 'p', grupo_id: 't' }, { id: 'g', grupo_id: 't' }, { id: 'fina', grupo_id: 'm' },
];
const existentes = [
  { opcao_id: 'borda', quando_opcao_id: 'p', acrescimo: 8.9 },
  { opcao_id: 'borda', quando_opcao_id: 'g', acrescimo: 14.9 },
];

describe('salvarPrecos (T10 I2)', () => {
  test('mesma condição: grava (upsert) primeiro e apaga as sobras por último', async () => {
    await salvarPrecos('d1', existentes, [{ opcao_id: 'borda', quando_opcao_id: 'g', acrescimo: 15 }], opcoes);
    expect(ops.map((o) => o.op)).toEqual(['upsert', 'delete']);
    expect(ops[1].filtros).toContainEqual(['eq', 'opcao_id', 'borda']);
    expect(ops[1].filtros).toContainEqual(['in', 'quando_opcao_id', ['p']]);
  });
  test('falha no upsert: nada é apagado (as opções não ficam sem preço)', async () => {
    responder = (op) => op.op === 'upsert' ? { data: null, error: { message: 'falhou' } } : { data: [{}], error: null };
    await expect(salvarPrecos('d1', existentes, [{ opcao_id: 'borda', quando_opcao_id: 'g', acrescimo: 15 }], opcoes)).rejects.toThrow('falhou');
    expect(ops.map((o) => o.op)).toEqual(['upsert']);
  });
  test('troca do grupo da condição: UM delete com .in() das opções que trocam, depois o upsert', async () => {
    await salvarPrecos('d1', existentes, [{ opcao_id: 'borda', quando_opcao_id: 'fina', acrescimo: 3 }], opcoes);
    expect(ops.map((o) => o.op)).toEqual(['delete', 'upsert']);
    expect(ops[0].filtros).toContainEqual(['in', 'opcao_id', ['borda']]);
    expect(ops[0].filtros).toContainEqual(['eq', 'deposito_id', 'd1']);
  });
  test('tirar toda a condição ("Não muda"): só apaga, no fim', async () => {
    await salvarPrecos('d1', existentes, [], opcoes);
    expect(ops.map((o) => o.op)).toEqual(['delete']);
    expect(ops[0].filtros).toContainEqual(['in', 'quando_opcao_id', ['p', 'g']]);
  });
});

describe('apagar o que outro aparelho já apagou (T10 M1)', () => {
  test('delete sem linha de volta é sucesso, não "sem permissão"', async () => {
    responder = () => ({ data: [], error: null });
    await expect(excluirGrupo('d1', 'g1')).resolves.toBeUndefined();
    await expect(excluirOpcao('d1', 'o1')).resolves.toBeUndefined();
    await expect(desligarGrupo('d1', 'p1', 'g1')).resolves.toBeUndefined();
    await expect(excluirEmbalagem('d1', 'e1')).resolves.toBeUndefined();
  });
  test('erro do banco no delete continua aparecendo', async () => {
    responder = () => ({ data: null, error: { message: "Antes, mude o 'só aparece se…' de Sabor do refri." } });
    await expect(desligarGrupo('d1', 'p1', 'g1')).rejects.toThrow("Antes, mude o 'só aparece se…' de Sabor do refri.");
  });
});

describe('ordem parcial (T10 I2)', () => {
  test('salvarOrdem que falha no meio avisa que a ordem ficou pela metade', async () => {
    let n = 0;
    responder = () => (++n === 2 ? { data: null, error: { message: 'caiu' } } : { data: [{ id: 'x' }], error: null });
    await expect(salvarOrdem('d1', 'opcoes', [{ id: 'a', ordem: 0 }, { id: 'b', ordem: 1 }]))
      .rejects.toThrow('A nova ordem não foi gravada inteira (caiu). A lista foi recarregada; confira e tente de novo.');
  });
  test('salvarOrdemDosGrupos (mover no produto) tem o mesmo aviso', async () => {
    responder = () => ({ data: null, error: { message: 'caiu' } });
    await expect(salvarOrdemDosGrupos('d1', 'p1', [{ id: 'g1', ordem: 0 }]))
      .rejects.toThrow('A nova ordem não foi gravada inteira (caiu).');
  });
});
