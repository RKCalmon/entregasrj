import { expect, test } from 'bun:test';
import { contaDoCadastro, editarCadastroEConta } from '../src/lib/cadastro-identidade.server';

test('exclusão resolve o vínculo real mesmo quando o telefone foi alterado', async () => {
  expect(await contaDoCadastro({}, { portal_usuario_id: 'conta-original', telefone: '21988875052' }, false)).toBe('conta-original');
  expect(await contaDoCadastro({}, { user_id: 'conta-equipe', cpf: '16383586807' }, true)).toBe('conta-equipe');
});

test('edição muda o identificador antigo sem resetar a senha da conta', async () => {
  const authUpdates: any[] = [];
  const writes: any[] = [];
  const admin = {
    auth: { admin: {
      getUserById: async () => ({ data: { user: { email: 'tel21988875050@gestao.local', user_metadata: {} } } }),
      updateUserById: async (_id: string, data: any) => { authUpdates.push(data); return {}; },
    } },
    from: (table: string) => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: { nome: 'Cliente teste 1', cpf: null, email: 'tel21988875050@gestao.local' } }) }) }),
      update: (data: any) => {
        writes.push({ table, data });
        const chain: any = { eq: () => chain, then: (done: any) => Promise.resolve({}).then(done) };
        return chain;
      },
    }),
  };
  const conferidas: string[] = [];
  await editarCadastroEConta(admin, 'clientes', { id: 'cliente', deposito_id: 'teste', portal_usuario_id: 'conta' },
    { nome: 'Cliente teste 1', cpf: null, telefone: '21988875052', whatsapp: '21988875052' }, async (conta) => { conferidas.push(conta); });
  expect(conferidas).toEqual(['conta']);
  expect(authUpdates[0].email).toBe('tel21988875052@gestao.local');
  expect(authUpdates[0]).not.toHaveProperty('password');
  expect(writes[0].data.email).toBe('tel21988875052@gestao.local');
  expect(writes[1].data.portal_usuario_id).toBe('conta');
});
function adminDeBusca(vinculada: boolean) {
  const consultas: Array<{ table: string; filtros: Record<string, string> }> = [];
  return { consultas, from: (table: string) => {
    const filtros: Record<string, string> = {};
    consultas.push({ table, filtros });
    const chain: any = {
      select: () => chain,
      eq: (k: string, v: string) => { filtros[k] = v; return chain; },
      maybeSingle: async () => ({ data: table === 'profiles' ? { id: 'conta' } : vinculada ? { user_id: 'conta' } : null, error: null }),
    };
    return chain;
  } };
}

test('sem vínculo salvo, a busca pelo e-mail derivado só alcança conta ligada à loja do cadastro', async () => {
  const fora = adminDeBusca(false);
  expect(await contaDoCadastro(fora, { cpf: '16383586807', deposito_id: 'loja' }, false)).toBeNull();
  expect(fora.consultas).toContainEqual({ table: 'usuario_depositos', filtros: { user_id: 'conta', deposito_id: 'loja' } });
  expect(await contaDoCadastro(adminDeBusca(true), { cpf: '16383586807', deposito_id: 'loja' }, false)).toBe('conta');
  expect(await contaDoCadastro(adminDeBusca(false), { telefone: '21988875052', deposito_id: 'loja' }, true)).toBeNull();
});

test('edição não toca a conta quando quem chama não pode alterá-la (R11)', async () => {
  const toques: string[] = [];
  const admin = {
    auth: { admin: {
      getUserById: async () => { toques.push('getUserById'); return { data: { user: { email: 'x', user_metadata: {} } } }; },
      updateUserById: async () => { toques.push('updateUserById'); return {}; },
    } },
    from: (table: string) => { toques.push(table); return {} as any; },
  };
  await expect(editarCadastroEConta(admin, 'funcionarios', { id: 'f', deposito_id: 'teste', user_id: 'conta' },
    { nome: 'X', cpf: '16383586807', telefone: null, whatsapp: null },
    async () => { throw new Error('Você não tem permissão para isso.'); })).rejects.toThrow('Você não tem permissão para isso.');
  expect(toques).toEqual([]);
});
