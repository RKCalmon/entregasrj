import { expect, test } from 'bun:test';
import { cadastrosDoCliente } from '../src/lib/vinculo-cliente.shared';

const base = { cpf: null, telefone: null, whatsapp: null, portal_usuario_id: null };
const conta = { userId: 'eu', cpf: '11111111111', celularLogin: null };

test('conta por CPF: liga só o cadastro com o mesmo CPF; o achado pelo celular dele só lista a loja (R15)', () => {
  const r = cadastrosDoCliente([
    { ...base, id: 'a', deposito_id: 'L1', cpf: '11111111111', telefone: '21999990000' },
    { ...base, id: 'b', deposito_id: 'L2', telefone: '21999990000' },
  ], conta);
  expect(r.ligar).toEqual(['a']);
  expect(r.lojas.sort()).toEqual(['L1', 'L2']);
});

test('conta por celular: liga o cadastro com o celular do login; outro celular do cadastro só lista (R15)', () => {
  const r = cadastrosDoCliente([
    { ...base, id: 'a', deposito_id: 'L1', telefone: '21988887777', whatsapp: '21955554444' },
    { ...base, id: 'b', deposito_id: 'L2', whatsapp: '21988887777' },
    { ...base, id: 'c', deposito_id: 'L3', telefone: '21955554444' },
  ], { userId: 'eu', cpf: null, celularLogin: '21988887777' });
  expect(r.ligar.sort()).toEqual(['a', 'b']);
  expect(r.lojas.sort()).toEqual(['L1', 'L2', 'L3']);
});

test('não toma cadastro de outra conta nem com outro CPF', () => {
  const r = cadastrosDoCliente([
    { ...base, id: 'a', deposito_id: 'L1', cpf: '11111111111', portal_usuario_id: 'outro' },
    { ...base, id: 'b', deposito_id: 'L2', cpf: '22222222222', telefone: '21999990000' },
    { ...base, id: 'c', deposito_id: 'L3', portal_usuario_id: 'eu' },
  ], conta);
  expect(r.ligar).toEqual([]);
  expect(r.lojas).toEqual(['L3']);
});

// ---- Minor da revisão final: a sincronização lê a identidade da conta como o banco ----
import { identidadeDaConta } from '../src/lib/acesso.shared';
import { sincronizarLojasDaConta } from '../src/lib/depositos.server';

test('identidadeDaConta: CPF do perfil ou, sem ele, o do e-mail <cpf>@; celular só do e-mail tel<dígitos>@', () => {
  expect(identidadeDaConta({ email: '12345678901@gestao.local', cpf: null })).toEqual({ cpf: '12345678901', celular: null });
  expect(identidadeDaConta({ email: '12345678901@gestao.local', cpf: '' })).toEqual({ cpf: '12345678901', celular: null });
  expect(identidadeDaConta({ email: 'x@gestao.local', cpf: '123.456.789-01' })).toEqual({ cpf: '12345678901', celular: null });
  expect(identidadeDaConta({ email: 'TEL21988887777@gestao.local', cpf: null })).toEqual({ cpf: null, celular: '21988887777' });
  expect(identidadeDaConta({ email: null, cpf: null })).toEqual({ cpf: null, celular: null });
});

function adminDaSincronizacao(clientes: any[]) {
  const filtros: string[] = [];
  const ligados: string[] = [];
  const lojasGravadas: string[] = [];
  return {
    filtros, ligados, lojasGravadas,
    from(table: string) {
      const chain: any = {
        select: () => chain,
        or: (expr: string) => {
          filtros.push(expr);
          const conds = expr.split(',').map((c) => c.split('.eq.'));
          return Promise.resolve({ data: clientes.filter((r) => conds.some(([k, v]) => String(r[k] ?? '') === v)), error: null });
        },
        update: () => ({ in: (_k: string, ids: string[]) => ({ is: async () => { ligados.push(...ids); return { error: null }; } }) }),
        eq: () => Promise.resolve({ data: [], error: null }),
        upsert: async (rows: any[]) => { lojasGravadas.push(...rows.map((r) => r.deposito_id)); return { error: null }; },
      };
      return chain;
    },
  };
}

test('sincronização: conta por CPF com profiles.cpf vazio usa o CPF do e-mail de login (como atualizar_meu_cadastro)', async () => {
  const admin = adminDaSincronizacao([
    { ...base, id: 'a', deposito_id: 'L1', cpf: '12345678901', telefone: '21999990000' },
    { ...base, id: 'b', deposito_id: 'L2', telefone: '21999990000' },
  ]);
  const r = await sincronizarLojasDaConta(admin, 'eu', { email: '12345678901@gestao.local', cpf: null });
  expect(admin.filtros[0]).toBe('cpf.eq.12345678901,portal_usuario_id.eq.eu');
  expect(admin.ligados).toEqual(['a']);  // o achado pelo celular dele (b) só lista a loja (R15)
  expect(r.depositos.sort()).toEqual(['L1', 'L2']);
  expect(admin.lojasGravadas.sort()).toEqual(['L1', 'L2']);
});

test('sincronização: conta por celular continua achando pelo celular do login; sem identidade, nada', async () => {
  const admin = adminDaSincronizacao([{ ...base, id: 'a', deposito_id: 'L1', telefone: '21988887777' }]);
  const r = await sincronizarLojasDaConta(admin, 'eu', { email: 'tel21988887777@gestao.local', cpf: null });
  expect(admin.filtros[0]).toBe('portal_usuario_id.eq.eu,telefone.eq.21988887777,whatsapp.eq.21988887777');
  expect(admin.ligados).toEqual(['a']);
  expect(r.depositos).toEqual(['L1']);
  const vazio = adminDaSincronizacao([]);
  expect(await sincronizarLojasDaConta(vazio, 'eu', { email: 'outro@exemplo.com', cpf: null })).toEqual({ depositos: [] });
  expect(vazio.filtros).toEqual([]);
});
