import { describe, expect, test } from 'bun:test';
import { MSG_SEM_PERMISSAO, nivelAtende, podeResetarSenha } from '../src/lib/acesso.shared';

describe('nivelAtende', () => {
  test('equipe não atende o exigido gerente', () => {
    expect(nivelAtende('equipe', 'gerente', false)).toBe(false);
  });
  test('Master atende mesmo sem nível na loja', () => {
    expect(nivelAtende(null, 'equipe', true)).toBe(true);
  });
  test('admin e gerente atendem gerente; equipe atende equipe', () => {
    expect(nivelAtende('admin', 'gerente', false)).toBe(true);
    expect(nivelAtende('gerente', 'gerente', false)).toBe(true);
    expect(nivelAtende('equipe', 'equipe', false)).toBe(true);
    expect(nivelAtende('gerente', 'equipe', false)).toBe(true);
  });
  test('entregador, cliente e sem nível não atendem equipe', () => {
    expect(nivelAtende('entregador', 'equipe', false)).toBe(false);
    expect(nivelAtende('cliente', 'equipe', false)).toBe(false);
    expect(nivelAtende(null, 'equipe', false)).toBe(false);
  });
});

describe('podeResetarSenha', () => {
  test('gerente não reseta admin', () => {
    expect(podeResetarSenha({ nivel: 'gerente', master: false }, { nivel: 'admin', master: false, mesmaLoja: true })).toBe(false);
  });
  test('gerente não reseta equipe de outra loja', () => {
    expect(podeResetarSenha({ nivel: 'gerente', master: false }, { nivel: 'equipe', master: false, mesmaLoja: false })).toBe(false);
  });
  test('admin reseta cliente da própria loja', () => {
    expect(podeResetarSenha({ nivel: 'admin', master: false }, { nivel: 'cliente', master: false, mesmaLoja: true })).toBe(true);
  });
  test('admin não reseta o Master', () => {
    expect(podeResetarSenha({ nivel: 'admin', master: false }, { nivel: null, master: true, mesmaLoja: true })).toBe(false);
  });
  test('Master reseta o Master', () => {
    expect(podeResetarSenha({ nivel: null, master: true }, { nivel: null, master: true, mesmaLoja: false })).toBe(true);
  });
  test('equipe não reseta ninguém', () => {
    expect(podeResetarSenha({ nivel: 'equipe', master: false }, { nivel: 'cliente', master: false, mesmaLoja: true })).toBe(false);
  });
  test('gerente reseta gerente, equipe, entregador e cliente da própria loja', () => {
    for (const nivel of ['gerente', 'equipe', 'entregador', 'cliente'] as const) {
      expect(podeResetarSenha({ nivel: 'gerente', master: false }, { nivel, master: false, mesmaLoja: true })).toBe(true);
    }
  });
});

test('mensagem de permissão negada', () => {
  expect(MSG_SEM_PERMISSAO).toBe('Você não tem permissão para isso.');
});
