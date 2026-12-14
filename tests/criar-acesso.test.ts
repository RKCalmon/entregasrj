import { describe, expect, test } from 'bun:test';
import { criarAcessoNoServidor } from '../src/lib/criar-acesso.server';
import { MSG_CPF_COM_OUTRO_CELULAR } from '../src/lib/cadastro-identidade.server';

const LOJA = 'loja-b';
const CPF = '12345678901';
const gerente = { userId: 'gerente', depositoId: LOJA, nivel: 'gerente' as const, master: false };

/** Banco em memória: o bastante para criarAcessoNoServidor (filtros eq/or/in/is, select, update, upsert). */
function banco(inicial: Record<string, any[]>) {
  const tabelas: Record<string, any[]> = { ...inicial };
  const gravacoes: Array<{ tabela: string; op: string; dados: any }> = [];
  const criadas: string[] = [];
  const auditorias: any[] = [];
  const d = (v: unknown) => String(v ?? '');
  return {
    tabelas, gravacoes, criadas, auditorias,
    rpc: async (fn: string, args: any) => {
      if (fn === 'registrar_auditoria') auditorias.push(args);
      return { data: fn === 'cadastros_por_identificador' ? [] : null, error: null };
    },
    auth: { admin: {
      createUser: async ({ email, app_metadata }: any) => {
        if ((tabelas.auth ?? []).some((u) => u.email === email)) return { data: { user: null }, error: { message: 'User already registered' } };
        const id = `nova-${criadas.length + 1}`;
        criadas.push(id);
        (tabelas.auth ??= []).push({ id, email, app_metadata });
        (tabelas.profiles ??= []).push({ id, email, cpf: null });
        return { data: { user: { id } }, error: null };
      },
      listUsers: async () => ({ data: { users: tabelas.auth ?? [] }, error: null }),
      getUserById: async (id: string) => {
        const user = (tabelas.auth ?? []).find((u) => u.id === id);
        return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'não achada' } };
      },
      deleteUser: async () => ({ error: null }),
    } },
    from(tabela: string) {
      tabelas[tabela] ??= [];
      const filtros: Array<(r: any) => boolean> = [];
      let op = 'select'; let dados: any = null;
      const linhas = () => tabelas[tabela].filter((r) => filtros.every((f) => f(r)));
      const executar = () => {
        if (op === 'select') return { data: linhas(), error: null };
        gravacoes.push({ tabela, op, dados });
        if (op === 'update') { const alvo = linhas(); for (const r of alvo) Object.assign(r, dados); return { data: alvo, error: null }; }
        if (op === 'upsert') { tabelas[tabela].push(dados); return { data: [dados], error: null }; }
        return { data: null, error: null };
      };
      const chain: any = {
        select: () => chain,
        update: (v: any) => { op = 'update'; dados = v; return chain; },
        upsert: (v: any) => { op = 'upsert'; dados = v; return chain; },
        eq: (k: string, v: unknown) => { filtros.push((r) => r[k] === v); return chain; },
        in: (k: string, v: unknown[]) => { filtros.push((r) => v.includes(r[k])); return chain; },
        is: (k: string, v: unknown) => { filtros.push((r) => (r[k] ?? null) === v); return chain; },
        or: (expr: string) => {
          const conds = expr.split(',').map((c) => c.split('.eq.'));
          filtros.push((r) => conds.some(([k, v]) => d(r[k]) === v));
          return chain;
        },
        maybeSingle: async () => { const r = executar(); return { data: r.data?.[0] ?? null, error: r.error }; },
        single: async () => { const r = executar(); return { data: r.data?.[0] ?? null, error: r.data?.length ? null : { message: 'nenhuma' } }; },
        then: (ok: any, erro: any) => Promise.resolve(executar()).then(ok, erro),
      };
      return chain;
    },
  };
}

/** Conta do CPF com o celular P em app_metadata; na loja B, o cadastro do CPF tem o celular `cel`. */
function comConta(cel: string, comPerfil = true) {
  return banco({
    auth: [{ id: 'conta', email: `${CPF}@gestao.local`, app_metadata: { telefones: ['21955550000'] } }],
    profiles: comPerfil ? [{ id: 'conta', email: `${CPF}@gestao.local`, cpf: CPF }] : [],
    clientes: [{ id: 'cad-b', deposito_id: LOJA, cpf: CPF, telefone: cel, whatsapp: null, portal_usuario_id: null }],
    usuario_depositos: [],
  });
}

describe('I2: criar acesso com o CPF de uma conta que já existe', () => {
  test('pelo perfil do CPF, cadastro com outro celular: recusa e não liga nada', async () => {
    const b = comConta('21966660000');
    await expect(criarAcessoNoServidor(b, gerente, { cpf: CPF, telefone: '21966660000', nome: 'Fulano', role: 'cliente' }))
      .rejects.toThrow(MSG_CPF_COM_OUTRO_CELULAR);
    expect(b.gravacoes).toEqual([]);
    expect(b.criadas).toEqual([]);
    expect(b.tabelas.clientes[0].portal_usuario_id).toBeNull();
  });

  test('conta já no Auth (sem perfil com o CPF), cadastro com outro celular: recusa e não liga nada', async () => {
    const b = comConta('21966660000', false);
    await expect(criarAcessoNoServidor(b, gerente, { cpf: CPF, telefone: '21966660000', nome: 'Fulano', role: 'cliente' }))
      .rejects.toThrow(MSG_CPF_COM_OUTRO_CELULAR);
    expect(b.criadas).toEqual([]);
    expect(b.tabelas.clientes[0].portal_usuario_id).toBeNull();
  });

  test('I3: com o celular da conta no cadastro, liga a conta que já existe sem senha nova', async () => {
    const b = comConta('(21) 95555-0000');
    const r = await criarAcessoNoServidor(b, gerente, { cpf: CPF, telefone: '21955550000', nome: 'Fulano', role: 'cliente' });
    expect(r).toEqual({ userId: 'conta', senhaProvisoria: null });
    expect(b.tabelas.clientes[0].portal_usuario_id).toBe('conta');
    expect(b.tabelas.usuario_depositos).toContainEqual({ user_id: 'conta', deposito_id: LOJA });
  });

  test('conta nova grava os celulares dos cadastros em app_metadata.telefones', async () => {
    const b = banco({ clientes: [{ id: 'cad', deposito_id: LOJA, cpf: CPF, telefone: '21966660000', whatsapp: '(21) 97777-0000', portal_usuario_id: null }], usuario_depositos: [] });
    await criarAcessoNoServidor(b, gerente, { cpf: CPF, telefone: '21966660000', nome: 'Fulano', role: 'cliente' });
    expect(b.tabelas.auth[0].app_metadata).toEqual({ telefones: ['21966660000', '21977770000'] });
  });
});
