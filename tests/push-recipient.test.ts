import { expect, test } from 'bun:test';
import { destinatarioCliente } from '../src/lib/push-recipient.server';

const cliente = { id: 'cliente', deposito_id: 'teste', cpf: null, telefone: '21988875052', whatsapp: '21988875052', portal_usuario_id: null };
// nivel: o que nivel_usuario(conta, loja do cadastro) devolve.
// perfil: e-mail de login e CPF do perfil da conta achada (o que decide se o vínculo é gravado).
// telefones: app_metadata.telefones da conta no Auth (só o servidor grava).
function fakeAdmin(nivel: string | null = 'cliente', depot = true, perfil: { email: string; cpf: string | null } = { email: 'tel21988875052@gestao.local', cpf: null }, telefones: string[] = ['21988875052']) {
  const writes: any[] = [];
  const filters: any[] = [];
  const rpcs: any[] = [];
  return { writes, filters, rpcs, auth: { admin: {
    getUserById: async (id: string) => ({ data: { user: { id, email: perfil.email, app_metadata: { telefones } } }, error: null }),
  } }, rpc: async (fn: string, args: any) => {
    rpcs.push({ fn, args });
    return { data: fn === 'nivel_usuario' ? nivel : null, error: null };
  }, from: (table: string) => {
    const chain: any = {
      select: () => chain,
      eq: (key: string, value: string) => { filters.push({ table, key, value }); return chain; },
      is: () => chain,
      update: (value: any) => { writes.push(value); return chain; },
      maybeSingle: async () => ({ data: table === 'profiles' ? { id: 'conta', ...perfil } : table === 'user_roles' ? { user_id: 'conta' } : depot ? { user_id: 'conta' } : null }),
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
test('0c: celular da casa compartilhado: a conta (com CPF próprio) recebe o aviso, mas o cadastro sem CPF não é ligado a ela', async () => {
  const admin = fakeAdmin(null, true, { email: 'tel21988875052@gestao.local', cpf: '16383586807' });
  expect(await destinatarioCliente(admin, cliente)).toBe('conta');
  expect(admin.writes).toEqual([]);
});
test('0c: cadastro com CPF liga só a conta do mesmo CPF', async () => {
  const comCpf = { ...cliente, cpf: '163.835.868-07' };
  const mesma = fakeAdmin(null, true, { email: '16383586807@gestao.local', cpf: '16383586807' });
  expect(await destinatarioCliente(mesma, comCpf)).toBe('conta');
  expect(mesma.writes).toEqual([{ portal_usuario_id: 'conta' }]);
  // C1: a conta achada pelo e-mail do CPF que não é a pessoa do cadastro não recebe o aviso.
  const outroCpfNoPerfil = fakeAdmin(null, true, { email: '16383586807@gestao.local', cpf: '22222222222' });
  expect(await destinatarioCliente(outroCpfNoPerfil, comCpf)).toBeNull();
  expect(outroCpfNoPerfil.writes).toEqual([]);
});
test('C1: estranho com o CPF da vítima (loja A) e celular próprio na loja B não recebe o aviso nem é ligado ao cadastro da vítima na B', async () => {
  // 1) O estranho se cadastrou na loja A com o CPF da vítima e o celular dele (P = 21955550000):
  //    a conta é 16383586807@gestao.local, com app_metadata.telefones = [P].
  // 2) Cadastrou-se na loja B só pelo celular P: o segundo salto pôs a loja B na lista da conta
  //    (usuario_depositos), sem nível.
  // 3) Uma entrega para o cadastro da VÍTIMA na loja B (CPF dela, celular dela) acha a conta
  //    do estranho pelo e-mail do CPF.
  const vitimaNaB = { id: 'cadastro-vitima', deposito_id: 'loja-b', cpf: '163.835.868-07', telefone: '21988875052', whatsapp: null, portal_usuario_id: null };
  const estranho = fakeAdmin(null, true, { email: '16383586807@gestao.local', cpf: '16383586807' }, ['21955550000']);
  expect(await destinatarioCliente(estranho, vitimaNaB)).toBeNull();
  expect(estranho.writes).toEqual([]);
  // A dona do celular do cadastro (celular nos telefones da conta) recebe e é ligada.
  const dona = fakeAdmin(null, true, { email: '16383586807@gestao.local', cpf: '16383586807' }, ['21988875052']);
  expect(await destinatarioCliente(dona, vitimaNaB)).toBe('conta');
  expect(dona.writes).toEqual([{ portal_usuario_id: 'conta' }]);
});
test('0c: conta de celular só é ligada quando o celular de login é o telefone ou whatsapp do cadastro', async () => {
  const outroCelular = fakeAdmin(null, true, { email: 'tel21900000000@gestao.local', cpf: null });
  expect(await destinatarioCliente(outroCelular, cliente)).toBe('conta');
  expect(outroCelular.writes).toEqual([]);
});
