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
  supabase: { from: () => ({ update: () => consulta('update'), insert: () => consulta('insert') }) },
}));
const { gravarCategoria } = await import('../src/lib/categoria-gravacao');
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
