import { describe, expect, test } from 'bun:test';
import { cadastrosDoCliente } from '../src/lib/vinculo-cliente.shared';

const base = { cpf: null, telefone: null, whatsapp: null, portal_usuario_id: null };
const conta = { userId: 'eu', cpf: '11111111111', celularLogin: null, telefones: ['21999990000'] };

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
import { sincronizarLojasDaConta, telefonesDaConta } from '../src/lib/depositos.server';

test('identidadeDaConta: CPF do perfil ou, sem ele, o do e-mail <cpf>@; celular só do e-mail tel<dígitos>@', () => {
  expect(identidadeDaConta({ email: '12345678901@gestao.local', cpf: null })).toEqual({ cpf: '12345678901', celular: null });
  expect(identidadeDaConta({ email: '12345678901@gestao.local', cpf: '' })).toEqual({ cpf: '12345678901', celular: null });
  expect(identidadeDaConta({ email: 'x@gestao.local', cpf: '123.456.789-01' })).toEqual({ cpf: '12345678901', celular: null });
  expect(identidadeDaConta({ email: 'TEL21988887777@gestao.local', cpf: null })).toEqual({ cpf: null, celular: '21988887777' });
  expect(identidadeDaConta({ email: null, cpf: null })).toEqual({ cpf: null, celular: null });
});

// telefonesAuth: app_metadata.telefones da conta no Auth (só o servidor grava, I1).
function adminDaSincronizacao(clientes: any[], telefonesAuth: unknown = []) {
  const filtros: string[] = [];
  const ligados: string[] = [];
  const lojasGravadas: string[] = [];
  const tabelas: string[] = [];
  return {
    filtros, ligados, lojasGravadas, tabelas,
    auth: { admin: {
      getUserById: async (id: string) => ({ data: { user: { id, email: 'qualquer@gestao.local', app_metadata: { telefones: telefonesAuth } } }, error: null }),
    } },
    from(table: string) {
      tabelas.push(table);
      const chain: any = {
        select: () => chain,
        or: (expr: string) => {
          filtros.push(expr);
          const conds = expr.split(',').map((c) => c.split('.eq.'));
          return Promise.resolve({ data: clientes.filter((r) => conds.some(([k, v]) => String(r[k] ?? '') === v)), error: null });
        },
        update: () => ({ in: (_k: string, ids: string[]) => ({ is: async () => { ligados.push(...ids); return { error: null }; } }) }),
        // usuario_depositos começa vazio.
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
  ], ['(21) 99999-0000']);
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

// ---- D1 (decisões do Ryan): CPF sozinho não prova a identidade; CPF mais celular prova ----
describe('D1: cadastro com o CPF da conta só é ligado se o celular também for da conta', () => {
  const vitima = { userId: 'eu', cpf: '11111111111', celularLogin: null, telefones: ['21999990000'] };

  test('CPF igual e celular diferente: não liga nem lista a loja', () => {
    const r = cadastrosDoCliente([
      { ...base, id: 'estranho', deposito_id: 'L2', cpf: '111.111.111-11', telefone: '21977776666' },
    ], vitima);
    expect(r.ligar).toEqual([]);
    expect(r.lojas).toEqual([]);
    expect(r.recusados).toEqual(['estranho']);
  });

  test('CPF igual e celular (telefone ou whatsapp, só dígitos) igual: liga', () => {
    const r = cadastrosDoCliente([
      { ...base, id: 'a', deposito_id: 'L1', cpf: '11111111111', telefone: '(21) 99999-0000' },
      { ...base, id: 'b', deposito_id: 'L2', cpf: '11111111111', telefone: '21900000000', whatsapp: '21999990000' },
    ], vitima);
    expect(r.ligar).toEqual(['a', 'b']);
    expect(r.lojas.sort()).toEqual(['L1', 'L2']);
  });

  test('CPF igual e cadastro sem celular nenhum: liga (cadastro da equipe sem telefone)', () => {
    const r = cadastrosDoCliente([{ ...base, id: 'a', deposito_id: 'L1', cpf: '11111111111' }],
      { ...vitima, telefones: [] });
    expect(r.ligar).toEqual(['a']);
    expect(r.lojas).toEqual(['L1']);
  });

  test('sincronização (I1): celulares da conta vêm só do login e de app_metadata.telefones', async () => {
    const admin = adminDaSincronizacao([
      // já da conta (vínculo salvo): o whatsapp dele é editável (cliente e equipe) e NÃO conta
      { ...base, id: 'meu', deposito_id: 'L1', cpf: '11111111111', whatsapp: '21944443333', portal_usuario_id: 'eu' },
      // mesmo CPF e o whatsapp do cadastro já dela: não liga nem lista (o celular não é da conta)
      { ...base, id: 'cel-do-cadastro', deposito_id: 'L2', cpf: '11111111111', telefone: '21944443333' },
      // mesmo CPF e um celular de app_metadata.telefones: liga
      { ...base, id: 'cel-da-conta', deposito_id: 'L3', cpf: '11111111111', telefone: '(21) 92222-1111' },
      // mesmo CPF, sem celular: liga
      { ...base, id: 'sem-cel', deposito_id: 'L4', cpf: '11111111111' },
      // mesmo CPF e celular de outra pessoa (cadastro feito por um estranho): nem liga nem lista
      { ...base, id: 'estranho', deposito_id: 'L5', cpf: '11111111111', telefone: '21900001111' },
      // o celular do estranho não puxa a loja dele pelo segundo salto
      { ...base, id: 'do-estranho', deposito_id: 'L6', telefone: '21900001111' },
    ], ['21922221111']);
    const r = await sincronizarLojasDaConta(admin, 'eu', { email: '11111111111@gestao.local', cpf: '11111111111' });
    expect(admin.ligados.sort()).toEqual(['cel-da-conta', 'sem-cel']);
    expect(r.depositos.sort()).toEqual(['L1', 'L3', 'L4']);
    expect(admin.filtros.join(' ')).not.toContain('21900001111');
    // Os celulares não são lidos de funcionarios (editável pela equipe).
    expect(admin.tabelas).not.toContain('funcionarios');
  });

  test('I1: o cliente trocar o próprio celular não amplia o que a conta reivindica', async () => {
    // O cliente pôs, no cadastro dele, o celular X da vítima (atualizar_meu_cadastro).
    const admin = adminDaSincronizacao([
      { ...base, id: 'meu', deposito_id: 'L1', cpf: '11111111111', telefone: '21966660000', portal_usuario_id: 'eu' },
      { ...base, id: 'da-vitima', deposito_id: 'L2', cpf: '11111111111', telefone: '21966660000' },
    ], ['21999990000']);
    const r = await sincronizarLojasDaConta(admin, 'eu', { email: '11111111111@gestao.local', cpf: '11111111111' });
    expect(admin.ligados).toEqual([]);
    expect(r.depositos).toEqual(['L1']);
  });

  test('I1: a equipe preencher o celular de um cadastro sem celular já ligado não amplia a conta', async () => {
    // Conta ligada a um cadastro sem celular (exceção do D1); depois a equipe preencheu o
    // celular da vítima nesse cadastro.
    const admin = adminDaSincronizacao([
      { ...base, id: 'ligado', deposito_id: 'L1', cpf: '11111111111', telefone: '21966660000', portal_usuario_id: 'eu' },
      { ...base, id: 'da-vitima', deposito_id: 'L2', cpf: '11111111111', whatsapp: '21966660000' },
    ], []);
    const r = await sincronizarLojasDaConta(admin, 'eu', { email: '11111111111@gestao.local', cpf: '11111111111' });
    expect(admin.ligados).toEqual([]);
    expect(r.depositos).toEqual(['L1']);
  });

  test('telefonesDaConta: login + app_metadata.telefones; erro do Auth é erro, não lista vazia', async () => {
    const admin = adminDaSincronizacao([], ['(21) 92222-1111', 'lixo', 21933334444]);
    expect(await telefonesDaConta(admin, 'eu', '21988887777')).toEqual(['21988887777', '21922221111', '21933334444']);
    const quebrado = { auth: { admin: { getUserById: async () => ({ data: null, error: { message: 'falhou' } }) } } };
    await expect(telefonesDaConta(quebrado, 'eu', null)).rejects.toThrow();
  });
});

// ---- D3: cadastro desativado (cliente "excluído" com histórico) não volta pela sincronização ----
test('D3: cadastro inativo sem vínculo não é ligado nem listado, mesmo com CPF e celular da conta', async () => {
  const r = cadastrosDoCliente([
    { ...base, id: 'inativo', deposito_id: 'L2', cpf: '11111111111', telefone: '21999990000', ativo: false },
  ], conta);
  expect(r).toEqual({ ligar: [], lojas: [], recusados: ['inativo'] });
  const admin = adminDaSincronizacao([
    { ...base, id: 'inativo', deposito_id: 'L2', cpf: '11111111111', telefone: '21999990000', ativo: false },
  ], ['21999990000']);
  expect(await sincronizarLojasDaConta(admin, 'eu', { email: '11111111111@gestao.local', cpf: '11111111111' })).toEqual({ depositos: [] });
  expect(admin.ligados).toEqual([]);
});
