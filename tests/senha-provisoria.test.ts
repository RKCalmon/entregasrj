import { expect, test } from 'bun:test';
import { criarAcessoProvisorio, gerarSenhaProvisoria, redefinirAcessosProvisorios } from '../src/lib/senha-provisoria.server';

test('senha provisória individual tem 6 caracteres e atende às regras da equipe', () => {
  const senha = gerarSenhaProvisoria();
  expect(senha.length).toBe(6);
  expect(senha).toMatch(/[A-Z]/);
  expect(senha).toMatch(/[a-z]/);
  expect(senha).toMatch(/\d/);
  expect(senha).toMatch(/[^A-Za-z0-9]/);
  expect(senha).not.toBe('123456');
  expect(gerarSenhaProvisoria()).not.toBe(senha);
});
test('senha provisória: sempre 6 caracteres, sem os que se confundem ao ditar (0/O, 1/l/I)', () => {
  const senhas = Array.from({ length: 500 }, () => gerarSenhaProvisoria());
  for (const s of senhas) {
    expect(s).toMatch(/^[A-Za-z0-9@#*!]{6}$/);
    expect(s).toMatch(/[A-Z]/);
    expect(s).toMatch(/[a-z]/);
    expect(s).toMatch(/\d/);
    // Exatamente 1 caractere especial; os outros 5 são letras e números.
    expect(s.replace(/[A-Za-z0-9]/g, '')).toHaveLength(1);
    expect(s).not.toMatch(/[0O1lI]/);
  }
  // Sem prefixo fixo: o começo varia entre as senhas.
  expect(new Set(senhas.map((s) => s.slice(0, 3))).size).toBeGreaterThan(50);
  expect(new Set(senhas).size).toBeGreaterThan(490);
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