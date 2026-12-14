import { describe, expect, test } from 'bun:test';
import { MSG_CPF_COM_OUTRO_CELULAR, contaDoCadastro, contaForteDoCadastro, contasDoCadastro, editarCadastroEConta, exigirCelularDoCadastroNaConta, garantirCpfDoPerfil } from '../src/lib/cadastro-identidade.server';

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

function adminDePerfil(cpfAtual: string | null, atualizadas = 1) {
  const updates: any[] = [];
  const filtros: Array<[string, string, unknown]> = [];
  return { updates, filtros, from: () => {
    let atualizando = false;
    const chain: any = {
      select: () => chain,
      eq: (k: string, v: unknown) => { if (atualizando) filtros.push(['eq', k, v]); return chain; },
      is: (k: string, v: unknown) => { if (atualizando) filtros.push(['is', k, v]); return chain; },
      or: (f: string) => { if (atualizando) filtros.push(['or', f, null]); return chain; },
      maybeSingle: async () => ({ data: { cpf: cpfAtual }, error: null }),
      update: (v: any) => { atualizando = true; updates.push(v); return chain; },
      then: (done: any) => Promise.resolve({ data: Array.from({ length: atualizadas }, () => ({ id: 'conta' })), error: null }).then(done),
    };
    return chain;
  } };
}

test('CPF do perfil: grava quando vazio, não regrava o mesmo e recusa outro (R9)', async () => {
  const vazio = adminDePerfil(null);
  await garantirCpfDoPerfil(vazio, 'conta', '16383586807');
  expect(vazio.updates).toEqual([{ cpf: '16383586807' }]);
  const igual = adminDePerfil('16383586807');
  await garantirCpfDoPerfil(igual, 'conta', '16383586807');
  expect(igual.updates).toEqual([]);
  const outro = adminDePerfil('11111111111');
  await expect(garantirCpfDoPerfil(outro, 'conta', '16383586807')).rejects.toThrow();
  expect(outro.updates).toEqual([]);
});

test('CPF do perfil: grava comparando com o valor lido (nulo ou texto vazio) e exige a linha', async () => {
  const nulo = adminDePerfil(null);
  await garantirCpfDoPerfil(nulo, 'conta', '16383586807');
  expect(nulo.filtros).toEqual([['eq', 'id', 'conta'], ['is', 'cpf', null]]);
  const branco = adminDePerfil('');
  await garantirCpfDoPerfil(branco, 'conta', '16383586807');
  expect(branco.updates).toEqual([{ cpf: '16383586807' }]);
  expect(branco.filtros).toEqual([['eq', 'id', 'conta'], ['eq', 'cpf', '']]);
  await expect(garantirCpfDoPerfil(adminDePerfil(null, 0), 'conta', '16383586807')).rejects.toThrow();
});

test('edição que não muda nome, CPF nem celulares só grava o cadastro, sem tocar a conta', async () => {
  const toques: string[] = [];
  const writes: any[] = [];
  const admin = {
    auth: { admin: {
      getUserById: async () => { toques.push('getUserById'); return { data: { user: { email: 'x', user_metadata: {} } } }; },
      updateUserById: async () => { toques.push('updateUserById'); return {}; },
    } },
    from: (table: string) => ({
      update: (data: any) => {
        writes.push({ table, data });
        const chain: any = { eq: () => chain, then: (done: any) => Promise.resolve({}).then(done) };
        return chain;
      },
    }),
  };
  const conferidas: string[] = [];
  await editarCadastroEConta(admin, 'clientes',
    { id: 'c', deposito_id: 'teste', portal_usuario_id: 'conta', nome: 'Cliente', cpf: null, telefone: '21988875052', whatsapp: null },
    { nome: 'Cliente', cpf: null, telefone: '21988875052', whatsapp: null, logradouro: 'Rua Nova' },
    async (conta) => { conferidas.push(conta); });
  expect(conferidas).toEqual([]);
  expect(toques).toEqual([]);
  expect(writes).toEqual([{ table: 'clientes', data: { nome: 'Cliente', cpf: null, telefone: '21988875052', whatsapp: null, logradouro: 'Rua Nova' } }]);
});

// telefones: app_metadata.telefones de cada conta no Auth (padrão: o celular dos cadastros de teste).
function adminDeContas(contas: Record<string, string>, naLoja: string[], telefones: Record<string, string[]> = {}) {
  return { auth: { admin: {
    getUserById: async (id: string) => ({ data: { user: { id, email: 'x', app_metadata: { telefones: telefones[id] ?? ['21988875052'] } } }, error: null }),
  } }, from: (table: string) => {
    const filtros: Record<string, string> = {};
    const chain: any = {
      select: () => chain,
      eq: (k: string, v: string) => { filtros[k] = v; return chain; },
      single: async () => ({ data: { nome: 'Fulano', cpf: null, email: 'x' }, error: null }),
      maybeSingle: async () => {
        if (table === 'profiles') return { data: contas[filtros.email] ? { id: contas[filtros.email] } : null, error: null };
        return { data: naLoja.includes(filtros.user_id) && filtros.deposito_id === 'loja' ? { user_id: filtros.user_id } : null, error: null };
      },
    };
    return chain;
  } };
}

test('sem vínculo salvo, todos os e-mails do cadastro (CPF, telefone, whatsapp) são candidatos do reset; vale o ligado à loja', async () => {
  const row = { cpf: '16383586807', telefone: '21988875052', whatsapp: '21977774444', deposito_id: 'loja' };
  // Conta antiga criada pelo celular; o cadastro ganhou CPF depois (conta do CPF não existe).
  expect(await contasDoCadastro(adminDeContas({ 'tel21988875052@gestao.local': 'conta-tel' }, ['conta-tel']), row, false)).toEqual(['conta-tel']);
  // Pelo whatsapp, quando a conta do CPF existe mas não é desta loja.
  expect(await contasDoCadastro(adminDeContas({ '16383586807@gestao.local': 'conta-cpf', 'tel21977774444@gestao.local': 'conta-zap' }, ['conta-zap']), row, true)).toEqual(['conta-zap']);
  expect(await contasDoCadastro(adminDeContas({ '16383586807@gestao.local': 'conta-cpf', 'tel21988875052@gestao.local': 'conta-tel' }, ['conta-cpf', 'conta-tel']), row, false)).toEqual(['conta-cpf', 'conta-tel']);
  expect(await contasDoCadastro(adminDeContas({ 'tel21988875052@gestao.local': 'conta-tel' }, []), row, false)).toEqual([]);
});

test('R22: conta forte (vínculo ou CPF do próprio cadastro) e conta só pelo celular', async () => {
  const row = { cpf: '16383586807', telefone: '21988875052', deposito_id: 'loja' };
  const soCelular = adminDeContas({ 'tel21988875052@gestao.local': 'conta-tel' }, ['conta-tel']);
  expect(await contaForteDoCadastro(soCelular, row, true)).toBeNull();
  expect(await contaDoCadastro(soCelular, row, true)).toBeNull();
  const ambas = adminDeContas({ '16383586807@gestao.local': 'conta-cpf', 'tel21988875052@gestao.local': 'conta-tel' }, ['conta-cpf', 'conta-tel']);
  expect(await contaForteDoCadastro(ambas, row, true)).toBe('conta-cpf');
  expect(await contaForteDoCadastro(soCelular, { ...row, user_id: 'conta-ligada' }, true)).toBe('conta-ligada');
  // Cadastro sem CPF: o celular é fraco para editar/excluir (R22), mas segue no aviso (push).
  const semCpf = { telefone: '21988875052', deposito_id: 'loja' };
  expect(await contaForteDoCadastro(soCelular, semCpf, false)).toBeNull();
  expect(await contaDoCadastro(soCelular, semCpf, false)).toBe('conta-tel');
});

function adminDeEdicao(contas: Record<string, string>, naLoja: string[], telefones: string[] = ['21988875052']) {
  const toques: string[] = [];
  const writes: any[] = [];
  const busca = adminDeContas(contas, naLoja);
  return { toques, writes,
    auth: { admin: {
      getUserById: async (id: string) => { toques.push(`getUserById:${id}`); return { data: { user: { email: 'x', user_metadata: {}, app_metadata: { telefones } } } }; },
      updateUserById: async (id: string) => { toques.push(`updateUserById:${id}`); return {}; },
    } },
    from: (table: string) => ({
      ...busca.from(table),
      update: (data: any) => {
        writes.push({ table, data });
        const chain: any = { eq: () => chain, then: (done: any) => Promise.resolve({ error: null }).then(done) };
        return chain;
      },
    }),
  };
}

test('R22: edição com conta só pelo celular (CPF sem conta) grava só o cadastro e nunca mexe nessa conta', async () => {
  const admin = adminDeEdicao({ 'tel21988875052@gestao.local': 'conta-tel' }, ['conta-tel']);
  const conferidas: string[] = [];
  await editarCadastroEConta(admin, 'funcionarios',
    { id: 'f', deposito_id: 'loja', user_id: null, nome: 'Fulano', cpf: '16383586807', telefone: '21988875052', whatsapp: null },
    { nome: 'Fulano de Tal', cpf: '16383586807', telefone: '21988875052', whatsapp: null }, async (c) => { conferidas.push(c); });
  expect(conferidas).toEqual([]);
  expect(admin.toques).toEqual([]);
  expect(admin.writes).toEqual([{ table: 'funcionarios', data: { nome: 'Fulano de Tal', cpf: '16383586807', telefone: '21988875052', whatsapp: null } }]);
});

test('R22: edição com conta ligada ainda leva a mudança à conta', async () => {
  const admin = adminDeEdicao({ 'tel21988875052@gestao.local': 'conta-tel' }, ['conta-tel']);
  const conferidas: string[] = [];
  await editarCadastroEConta(admin, 'funcionarios',
    { id: 'f', deposito_id: 'loja', user_id: 'conta-ligada', nome: 'Fulano', cpf: '16383586807', telefone: '21988875052', whatsapp: null },
    { nome: 'Fulano de Tal', cpf: '16383586807', telefone: '21988875052', whatsapp: null }, async (c) => { conferidas.push(c); });
  expect(conferidas).toEqual(['conta-ligada']);
  expect(admin.toques).toContain('updateUserById:conta-ligada');
  expect(admin.toques.some((t) => t.includes('conta-tel'))).toBe(false);
});

test('R22 (0b): com a conta do CPF e a do celular existindo, a edição só altera a conta do CPF', async () => {
  const admin = adminDeEdicao({ '16383586807@gestao.local': 'conta-cpf', 'tel21988875052@gestao.local': 'conta-tel' }, ['conta-cpf', 'conta-tel']);
  const conferidas: string[] = [];
  await editarCadastroEConta(admin, 'clientes',
    { id: 'c', deposito_id: 'loja', portal_usuario_id: null, nome: 'Fulano', cpf: '16383586807', telefone: '21988875052', whatsapp: null },
    { nome: 'Fulano de Tal', cpf: '16383586807', telefone: '21988875052', whatsapp: null }, async (c) => { conferidas.push(c); });
  expect(conferidas).toEqual(['conta-cpf']);
  expect(admin.toques).toEqual(['getUserById:conta-cpf', 'updateUserById:conta-cpf']);
  expect(admin.toques.some((t) => t.includes('conta-tel'))).toBe(false);
  expect(admin.writes.map((w: any) => w.table)).toEqual(['profiles', 'clientes']);
  expect(admin.writes[1].data.portal_usuario_id).toBe('conta-cpf');
});

// ---- I2: os caminhos da equipe aplicam a regra do D1 (CPF + celular da conta) ----
describe('I2: conta achada pelo CPF só é a do cadastro se o celular também é da conta', () => {
  test('mensagem de recusa', () => {
    expect(MSG_CPF_COM_OUTRO_CELULAR).toBe('Este CPF já tem um acesso com outro celular; confira com a pessoa.');
  });

  test('contaForteDoCadastro (exclusão): CPF com outro celular não é identidade; sem celular, é', async () => {
    const row = { cpf: '16383586807', telefone: '21988875052', deposito_id: 'loja' };
    const admin = adminDeContas({ '16383586807@gestao.local': 'conta-cpf' }, ['conta-cpf'], { 'conta-cpf': ['21955550000'] });
    expect(await contaForteDoCadastro(admin, row, false)).toBeNull();
    expect(await contaForteDoCadastro(admin, { ...row, telefone: null }, false)).toBe('conta-cpf');
    expect(await contaForteDoCadastro(admin, { ...row, whatsapp: '(21) 95555-0000' }, false)).toBe('conta-cpf');
  });

  test('editarCadastroEConta: trocar o celular por outro que não é da conta do CPF é recusado, sem ligar nem gravar nada', async () => {
    const admin = adminDeEdicao({ '16383586807@gestao.local': 'conta-cpf' }, ['conta-cpf'], ['21955550000']);
    await expect(editarCadastroEConta(admin, 'clientes',
      { id: 'c', deposito_id: 'loja', portal_usuario_id: null, nome: 'Fulano', cpf: '16383586807', telefone: '21988875052', whatsapp: null },
      { nome: 'Fulano', cpf: '16383586807', telefone: '21977776666', whatsapp: null }, async () => {}))
      .rejects.toThrow(MSG_CPF_COM_OUTRO_CELULAR);
    expect(admin.writes).toEqual([]);
    expect(admin.toques.some((t) => t.startsWith('updateUserById'))).toBe(false);
  });

  test('celular de fora da conta sem mudar na edição (só o nome): grava só o cadastro, sem ligar nem mexer na conta', async () => {
    const admin = adminDeEdicao({ '16383586807@gestao.local': 'conta-cpf' }, ['conta-cpf'], ['21955550000']);
    await editarCadastroEConta(admin, 'clientes',
      { id: 'c', deposito_id: 'loja', portal_usuario_id: null, nome: 'Fulano', cpf: '16383586807', telefone: '21988875052', whatsapp: null },
      { nome: 'Fulano de Tal', cpf: '16383586807', telefone: '(21) 98887-5052', whatsapp: null }, async () => {});
    expect(admin.writes).toEqual([{ table: 'clientes', data: { nome: 'Fulano de Tal', cpf: '16383586807', telefone: '(21) 98887-5052', whatsapp: null } }]);
    expect(admin.toques.some((t) => t.startsWith('updateUserById'))).toBe(false);
  });

  test('I3: a equipe corrige o celular do cadastro para o celular real da pessoa: liga à conta', async () => {
    const admin = adminDeEdicao({ '16383586807@gestao.local': 'conta-cpf' }, ['conta-cpf'], ['21955550000']);
    await editarCadastroEConta(admin, 'clientes',
      { id: 'c', deposito_id: 'loja', portal_usuario_id: null, nome: 'Fulano', cpf: '16383586807', telefone: '21988875052', whatsapp: null },
      { nome: 'Fulano', cpf: '16383586807', telefone: '(21) 95555-0000', whatsapp: null }, async () => {});
    expect(admin.writes.map((w: any) => w.table)).toEqual(['profiles', 'clientes']);
    expect(admin.writes[1].data.portal_usuario_id).toBe('conta-cpf');
  });

  test('a equipe trocar o celular do cadastro não grava esse celular na conta (app_metadata)', async () => {
    const updates: any[] = [];
    const admin = adminDeEdicao({}, [], ['21955550000']);
    admin.auth.admin.updateUserById = async (_id: string, dados: any) => { updates.push(dados); return {}; };
    await editarCadastroEConta(admin, 'clientes',
      { id: 'c', deposito_id: 'loja', portal_usuario_id: 'conta', nome: 'Fulano', cpf: null, telefone: '21955550000', whatsapp: null },
      { nome: 'Fulano', cpf: null, telefone: '21955550000', whatsapp: '21966660000' }, async () => {});
    expect(updates.length).toBe(1);
    expect(updates[0]).not.toHaveProperty('app_metadata');
  });

  test('exigirCelularDoCadastroNaConta (criar acesso): cada cadastro sem celular ou com um celular da conta', async () => {
    const admin = adminDeContas({}, [], { conta: ['21955550000'] });
    await exigirCelularDoCadastroNaConta(admin, 'conta', [{ telefone: '(21) 95555-0000', whatsapp: null }, { telefone: null, whatsapp: null }]);
    await expect(exigirCelularDoCadastroNaConta(admin, 'conta', [{ telefone: '21955550000', whatsapp: null }, { telefone: '21988875052', whatsapp: null }]))
      .rejects.toThrow(MSG_CPF_COM_OUTRO_CELULAR);
    // Conta por celular: o celular do login também é da conta.
    const doLogin = { auth: { admin: { getUserById: async () => ({ data: { user: { email: 'tel21988875052@gestao.local', app_metadata: {} } }, error: null }) } } };
    await exigirCelularDoCadastroNaConta(doLogin, 'conta', [{ telefone: '21988875052', whatsapp: null }]);
  });
});
