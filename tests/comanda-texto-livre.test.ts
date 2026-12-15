import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { chaveDaComanda, tituloDaComanda } from '../src/lib/comanda-titulo';

const ler = (caminho: string) => readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n');

describe('título da comanda', () => {
  test('mesa vem primeiro, depois o texto livre, depois o cliente', () => {
    expect(tituloDaComanda({ mesa_numero: 4, comanda_nome: 'Balcão', cliente: { nome: 'Ana' } })).toBe('Mesa 4');
    expect(tituloDaComanda({ mesa_numero: null, comanda_nome: ' João camisa azul ', cliente: { nome: 'Ana' } })).toBe('João camisa azul');
    expect(tituloDaComanda({ mesa_numero: null, comanda_nome: null, cliente: { nome: 'Ana' } })).toBe('Ana');
    expect(tituloDaComanda({ mesa_numero: null, comanda_nome: '  ', cliente: null })).toBe('Comanda');
  });
  test('o mesmo texto com outra caixa ou espaços é a mesma comanda', () => {
    expect(chaveDaComanda('  Balcão   2 ')).toBe(chaveDaComanda('balcão 2'));
    expect(chaveDaComanda('Balcão 2')).not.toBe(chaveDaComanda('Balcão 3'));
  });
});

describe('abrir comanda por texto livre', () => {
  const tela = ler('src/routes/_authenticated/comandas.tsx');
  test('a tela oferece a terceira opção, com limite de 40 caracteres', () => {
    expect(tela).toContain('<TabsTrigger value="texto">Texto livre</TabsTrigger>');
    expect(tela).toContain('maxLength={COMANDA_NOME_MAX}');
    expect(tela).toContain('comandaNome: pendingTexto');
  });
  test('texto igual ao de uma comanda aberta abre a existente', () => {
    expect(tela).toContain('chaveDaComanda(v.comanda_nome) === chaveDaComanda(nome)');
  });
  test('o RPC só manda o texto quando existe (mesa e cliente seguem como antes)', () => {
    expect(ler('src/lib/venda-rpc.ts')).toContain('...(comandaNome ? { _comanda_nome: comandaNome } : {})');
  });
  test('a comanda da cozinha mostra o texto em vez de "Mesa" vazio', () => {
    const cozinha = ler('src/lib/comanda-cozinha.ts');
    expect(cozinha).toContain('v.mesa_numero == null && v.comanda_nome ? v.comanda_nome');
    expect(cozinha).toContain('mesa_numero, comanda_nome, deposito_id');
  });
});

describe('migração 0074', () => {
  const sql = ler('drizzle/migrations/0074_comanda_texto_livre.sql');
  test('coluna com limite e sem espaços nas pontas', () => {
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS comanda_nome text');
    expect(sql).toContain('char_length(comanda_nome) BETWEEN 1 AND 40 AND comanda_nome = btrim(comanda_nome)');
  });
  test('troca a assinatura de venda_criar sem deixar duas versões, e libera só para a equipe logada', () => {
    expect(sql).toContain('DROP FUNCTION IF EXISTS public.venda_criar(text, uuid, int, numeric);');
    expect(sql).toContain("IF auth.uid() IS NULL OR NOT public.sou_equipe() THEN");
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.venda_criar(text, uuid, int, numeric, text) FROM PUBLIC, anon, authenticated;');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.venda_criar(text, uuid, int, numeric, text) TO authenticated;');
  });
  test('o texto só vale para comanda (tipo mesa)', () => {
    expect(sql).toContain("CASE WHEN _tipo = 'mesa' THEN v_nome END");
  });
  test('está no journal do drizzle', () => {
    expect(ler('drizzle/migrations/meta/_journal.json')).toContain('"tag": "0074_comanda_texto_livre"');
  });
});
