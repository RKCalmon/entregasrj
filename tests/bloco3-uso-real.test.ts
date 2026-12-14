import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const ler = (caminho: string) => readFileSync(new URL('../' + caminho, import.meta.url), 'utf8');

// Bloco 3, Task 11: o que o teste de uso real no navegador achou.
describe('/opcoes a 375 px', () => {
  test('a grade de grupos encolhe até a tela (a tabela de preços rola dentro do card)', () => {
    const tela = ler('src/routes/_authenticated/opcoes.tsx');
    expect(tela).toContain('grid grid-cols-1 gap-4 md:grid-cols-[280px_minmax(0,1fr)]');
  });
});
