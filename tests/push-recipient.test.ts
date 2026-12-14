import { expect, test } from 'bun:test';
import { destinatarioCliente } from '../src/lib/push-recipient.server';

const cliente = { id: 'cliente', deposito_id: 'teste', cpf: null, telefone: '21988875052', whatsapp: '21988875052', portal_usuario_id: null };
// nivel: o que nivel_usuario(conta, loja do cadastro) devolve.
function fakeAdmin(nivel: string | null = 'cliente', depot = true) {
  const writes: any[] = [];
  const filters: any[] = [];
  const rpcs: any[] = [];
  return { writes, filters, rpcs, rpc: async (fn: string, args: any) => {
    rpcs.push({ fn, args });
    return { data: fn === 'nivel_usuario' ? nivel : null, error: null };
  }, from: (table: string) => {
    const chain: any = {
      select: () => chain,
      eq: (key: string, value: string) => { filters.push({ table, key, value }); return chain; },
      is: () => chain,
      update: (value: any) => { writes.push(value); return chain; },
      maybeSingle: async () => ({ data: table === 'profiles' ? { id: 'conta' } : table === 'user_roles' ? { user_id: 'conta' } : depot ? { user_id: 'conta' } : null }),
      then: (done: any) => Promise.resolve({}).then(done),
    }; return chain;
  } };
}
test('cliente que nunca editou os dados recebe aviso pela conta atual e ganha vínculo', async () => {
  // Sem vínculo ainda, a conta não tem nível na loja (nivel_usuario nulo): é o cliente legado.
  const admin = fakeAdmin(null);
  expect(await destinatarioCliente(admin, cliente)).toBe('conta');
  expect(admin.filters).toContainEqual({ table: 'profiles', key: 'email', value: 'tel21988875052@gestao.local' });
  expect(admin.writes).toEqual([{ portal_usuario_id: 'conta' }]);
  expect(admin.rpcs).toContainEqual({ fn: 'nivel_usuario', args: { _user_id: 'conta', _deposito_id: 'teste' } });
  expect(admin.filters.some(f => f.table === 'user_roles')).toBe(false);
});
test('não envia aviso para conta de outro depósito', async () => {
  const admin = fakeAdmin(null, false);
  expect(await destinatarioCliente(admin, cliente)).toBeNull();
  expect(admin.writes).toEqual([]);
});
test('não envia aviso de cliente para conta de equipe', async () => {
  for (const nivel of ['admin', 'gerente', 'equipe', 'entregador']) {
    const admin = fakeAdmin(nivel);
    expect(await destinatarioCliente(admin, cliente)).toBeNull();
    expect(admin.writes).toEqual([]);
  }
});
test('vínculo persistido prevalece sobre telefone editado', async () => {
  const admin = fakeAdmin('cliente');
  expect(await destinatarioCliente(admin, { ...cliente, portal_usuario_id: 'conta' })).toBe('conta');
  expect(admin.filters.some(f => f.table === 'profiles')).toBe(false);
  expect(admin.writes).toEqual([]);
});
test('conta vinculada sem nível cliente na loja do cadastro não recebe aviso', async () => {
  expect(await destinatarioCliente(fakeAdmin(null), { ...cliente, portal_usuario_id: 'conta' })).toBeNull();
});
