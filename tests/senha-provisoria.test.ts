import { expect, test } from 'bun:test';
import { criarAcessoProvisorio, gerarSenhaProvisoria, redefinirAcessosProvisorios } from '../src/lib/senha-provisoria.server';

test('senha provisória individual atende às regras da equipe', () => {
  const senha = gerarSenhaProvisoria();
  expect(senha.length).toBeGreaterThanOrEqual(8);
  expect(senha).toMatch(/[A-Z]/);
  expect(senha).toMatch(/[a-z]/);
  expect(senha).toMatch(/\d/);
  expect(senha).toMatch(/[^A-Za-z0-9]/);
  expect(senha).not.toBe('123456');
  expect(gerarSenhaProvisoria()).not.toBe(senha);
});
test('cadastro provisório entrega a mesma senha enviada ao serviço somente após sucesso', async () => {
  let payload: any;
  const admin = { auth: { admin: { createUser: async (data: any) => { payload = data; return { data: { user: { id: 'novo' } }, error: null }; } } } };
  const result = await criarAcessoProvisorio(admin, { email: 'teste@app.local' });
  expect(result.senhaProvisoria).toBe(payload.password);
  expect(result.senhaProvisoria).not.toBe('123456');
  admin.auth.admin.createUser = async () => ({ data: { user: null }, error: { message: 'erro' } }) as any;
  expect((await criarAcessoProvisorio(admin, {})).senhaProvisoria).toBeNull();
});
test('reset mantém a mesma senha em todos os acessos e exige troca no primeiro acesso', async () => {
  const updates: any[] = [];
  const profiles: any[] = [];
  const admin = { auth: { admin: { updateUserById: async (id: string, data: any) => { updates.push({ id, ...data }); return {}; } } }, from: () => ({ update: (data: any) => ({ eq: async (_: string, id: string) => { profiles.push({ id, ...data }); return {}; } }) }) };
  const senha = await redefinirAcessosProvisorios(admin, [{ id: 'um' }, { id: 'dois' }]);
  expect(updates.map(u => u.password)).toEqual([senha, senha]);
  expect(profiles).toEqual([{ id: 'um', must_change_password: true }, { id: 'dois', must_change_password: true }]);
});