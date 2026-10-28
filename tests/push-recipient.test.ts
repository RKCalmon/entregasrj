import { expect, test } from 'bun:test';
import { destinatarioCliente } from '../src/lib/push-recipient.server';

const cliente = { id: 'cliente', deposito_id: 'teste', cpf: null, telefone: '21988875052', whatsapp: '21988875052', portal_usuario_id: null };
function fakeAdmin(role = true, depot = true, linked = false) {
  const writes: any[] = [];
  const filters: any[] = [];
  return { writes, filters, from: (table: string) => {
    const chain: any = {
      select: () => chain,
      eq: (key: string, value: string) => { filters.push({ table, key, value }); return chain; },
      is: () => chain,
      update: (value: any) => { writes.push(value); return chain; },
      maybeSingle: async () => ({ data: table === 'profiles' ? { id: 'conta' } : table === 'user_roles' ? role ? { user_id: 'conta' } : null : depot ? { user_id: 'conta' } : null }),
      then: (done: any) => Promise.resolve({}).then(done),
    }; return chain;
  } };
}
test('cliente que nunca editou os dados recebe aviso pela conta atual e ganha vínculo', async () => {
  const admin = fakeAdmin();
  expect(await destinatarioCliente(admin, cliente)).toBe('conta');
  expect(admin.filters).toContainEqual({ table: 'profiles', key: 'email', value: 'tel21988875052@gestao.local' });
  expect(admin.writes).toEqual([{ portal_usuario_id: 'conta' }]);
});
test('não envia aviso para conta de outro depósito', async () => {
  const admin = fakeAdmin(true, false);
  expect(await destinatarioCliente(admin, cliente)).toBeNull();
  expect(admin.writes).toEqual([]);
});
test('não envia aviso de cliente para conta de equipe', async () => {
  expect(await destinatarioCliente(fakeAdmin(false), cliente)).toBeNull();
});
test('vínculo persistido prevalece sobre telefone editado', async () => {
  const admin = fakeAdmin();
  expect(await destinatarioCliente(admin, { ...cliente, portal_usuario_id: 'conta' })).toBe('conta');
  expect(admin.filters.some(f => f.table === 'profiles')).toBe(false);
  expect(admin.writes).toEqual([]);
});