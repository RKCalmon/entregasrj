import { afterEach, describe, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// Gravação da categoria (T10 M2): "Vai para a cozinha" (imprime_cozinha) exige linha de volta.
let resposta: { data: unknown; error: { message: string } | null } = { data: [{ id: 'c1' }], error: null };
const chamadas: string[] = [];
function consulta(nome: string) {
  const q: Record<string, unknown> = {};
  q.eq = () => q;
  q.select = () => { chamadas.push(`${nome}.select`); return q; };
  q.then = (ok: (r: unknown) => unknown) => Promise.resolve(resposta).then(ok);
  return q;
}
mock.module('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({ update: () => consulta('update'), insert: () => consulta('insert') }),
    rpc: (fn: string, args: unknown) => { chamadas.push(`${fn} ${JSON.stringify(args)}`); return Promise.resolve(resposta); },
  },
}));
const { gravarCategoria, moverCategoriaNoBanco } = await import('../src/lib/categoria-gravacao');
afterEach(() => { resposta = { data: [{ id: 'c1' }], error: null }; chamadas.length = 0; });

const payload = { nome: 'Massas', prefixo: 31, imagem_url: null, mostrar_cardapio: true, mostrar_app: true, imprime_cozinha: true };
describe('gravarCategoria', () => {
  test('pede a linha de volta e aceita quando ela vem', async () => {
    await expect(gravarCategoria(payload, 'c1')).resolves.toBeUndefined();
    await expect(gravarCategoria(payload, null)).resolves.toBeUndefined();
    expect(chamadas).toEqual(['update.select', 'insert.select']);
  });
  test('sem linha de volta (a RLS não deixou) não diz que gravou', async () => {
    resposta = { data: [], error: null };
    await expect(gravarCategoria(payload, 'c1')).rejects.toThrow('Você não tem permissão para isso.');
  });
  test('erro do banco aparece', async () => {
    resposta = { data: null, error: { message: 'duplicate key' } };
    await expect(gravarCategoria(payload, null)).rejects.toThrow('duplicate key');
  });
  test('a tela usa gravarCategoria, sem "as any" na gravação da categoria', () => {
    const tela = readFileSync(new URL('../src/routes/_authenticated/categorias.tsx', import.meta.url), 'utf8');
    expect(tela).toContain('await gravarCategoria(payload, editId)');
    expect(tela.includes('(supabase as any).from("categorias")')).toBe(false);
  });
});

describe('moverCategoriaNoBanco', () => {
  test('chama categoria_mover com a categoria e o sentido', async () => {
    resposta = { data: true, error: null };
    await expect(moverCategoriaNoBanco('c1', true)).resolves.toBe(true);
    expect(chamadas).toEqual(['categoria_mover {"_categoria_id":"c1","_subir":true}']);
  });
  test('na ponta devolve false', async () => {
    resposta = { data: false, error: null };
    await expect(moverCategoriaNoBanco('c1', false)).resolves.toBe(false);
  });
  test('erro do banco (sem permissão) sobe', async () => {
    resposta = { data: null, error: { message: 'Você não tem permissão para isso.' } };
    await expect(moverCategoriaNoBanco('c1', true)).rejects.toThrow('Você não tem permissão para isso.');
  });
});
