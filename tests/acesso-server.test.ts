import { describe, expect, test } from 'bun:test';
import {
  contasComIdentidadeNaLoja, exigirCargoPermitido, exigirContaParaCargoAdmin, exigirCpfSemCargoAdmin,
  cadastrosPorIdentificador, exigirPodeAlterarConta, exigirPodeExcluirCadastro, lojasDaConta,
} from '../src/lib/acesso.server';
import { excluirCadastroDaLoja, ligarContaAosCadastros } from '../src/lib/cadastro-identidade.server';

const L1 = 'loja-1';
const L2 = 'loja-2';
const cargos = [
  { id: 'dir', deposito_id: L1, nivel: 'admin' },
  { id: 'caixa', deposito_id: L1, nivel: 'equipe' },
];

type Falha = (tabela: string, op: string, dados?: any) => { message: string; code?: string; details?: string } | null;

// Cliente de serviço falso, em memória: select/update/upsert/delete com .eq/.in/.is.
function fakeAdmin(tabelas: Record<string, any[]>, rpcs: Record<string, (args: any) => unknown> = {}, falha: Falha = () => null) {
  const senhas: string[] = [];
  const removidas: string[] = [];
  const fake = {
    tabelas, senhas, removidas,
    consultas: [] as string[],
    rpc: async (fn: string, args: any) => {
      // R23: a mesma busca do banco (só dígitos) sobre as tabelas em memória.
      if (fn === 'cadastros_por_identificador' && !rpcs[fn]) {
        const d = (v: unknown) => String(v ?? '').replace(/\D/g, '');
        // _depositos nulo = todas as lojas (0052 §10).
        const ids = (tabelas[args._tabela] ?? []).filter((r) => (args._depositos === null || args._depositos.includes(r.deposito_id))
          && (args._cpfs.includes(d(r.cpf)) || args._celulares.includes(d(r.telefone)) || args._celulares.includes(d(r.whatsapp))))
          .map((r) => r.id);
        return { data: ids, error: null };
      }
      return { data: rpcs[fn]?.(args) ?? null, error: null };
    },
    auth: { admin: {
      updateUserById: async (id: string) => { const error = falha('auth', 'senha'); if (!error) senhas.push(id); return { error }; },
      deleteUser: async (id: string) => { const error = falha('auth', 'excluir'); if (!error) removidas.push(id); return { error }; },
      // app_metadata.telefones da conta: o campo `telefones` do perfil em memória (I1).
      getUserById: async (id: string) => {
        const p = (tabelas.profiles ?? []).find((r) => r.id === id);
        return p ? { data: { user: { id, email: p.email, app_metadata: { telefones: p.telefones ?? [] } } }, error: null } : { data: { user: null }, error: { message: 'não achada' } };
      },
    } },
    from(table: string) {
      fake.consultas.push(table);
      tabelas[table] ??= [];
      const filtros: Array<(r: any) => boolean> = [];
      let op = 'select';
      let dados: any = null;
      let devolve = false;
      let contar = false;
      const linhas = () => tabelas[table].filter((r) => filtros.every((f) => f(r)));
      const executar = () => {
        const error = falha(table, op, dados);
        if (error) return { data: null, error };
        if (op === 'select') return contar ? { data: null, count: linhas().length, error: null } : { data: linhas(), error: null };
        if (op === 'update') {
          const alvo = linhas();
          for (const r of alvo) Object.assign(r, dados);
          return { data: devolve ? alvo.map((r) => ({ id: r.id })) : null, error: null };
        }
        if (op === 'upsert') {
          const existe = tabelas[table].some((r) => Object.keys(dados).every((k) => r[k] === dados[k]));
          if (!existe) tabelas[table].push({ ...dados });
          return { data: null, error: null };
        }
        const fica = tabelas[table].filter((r) => !filtros.every((f) => f(r)));
        tabelas[table].splice(0, tabelas[table].length, ...fica);
        return { data: null, error: null };
      };
      const chain: any = {
        select: (_c?: string, opcoes?: { head?: boolean }) => { if (op !== 'select') devolve = true; if (opcoes?.head) contar = true; return chain; },
        update: (v: any) => { op = 'update'; dados = v; return chain; },
        upsert: (v: any) => { op = 'upsert'; dados = v; return chain; },
        delete: () => { op = 'delete'; return chain; },
        eq: (k: string, v: unknown) => { filtros.push((r) => r[k] === v); return chain; },
        is: (k: string, v: unknown) => { filtros.push((r) => (r[k] ?? null) === v); return chain; },
        in: (k: string, vs: unknown[]) => { filtros.push((r) => vs.includes(r[k])); return chain; },
        maybeSingle: async () => { const r = executar(); return { data: r.data?.[0] ?? null, error: r.error }; },
        single: async () => { const r = executar(); return { data: r.data?.[0] ?? null, error: r.error ?? (r.data?.length ? null : { message: 'nenhuma linha' }) }; },
        then: (done: any, erro: any) => Promise.resolve(executar()).then(done, erro),
      };
      return chain;
    },
  };
  return fake;
}

const gerente = { userId: 'g', depositoId: L1, nivel: 'gerente' as const, master: false };
const admin = { userId: 'a', depositoId: L1, nivel: 'admin' as const, master: false };
const master = { userId: 'm', depositoId: L1, nivel: 'admin' as const, master: true };
const semNivel = { nivel_usuario: () => null, is_super_admin: () => false };
const MSG = 'Você não tem permissão para isso.';

describe('cargo admin conferido pelo cargo, com ou sem cadastro ativo', () => {
  test('gerente não dá o cargo Diretor (o cadastro estar inativo não importa)', async () => {
    await expect(exigirCargoPermitido(fakeAdmin({ cargos }) as any, gerente, 'caixa', 'dir')).rejects.toThrow(MSG);
  });
  test('gerente não mexe em cadastro com cargo Diretor, mesmo inativo e sem trocar o cargo', async () => {
    await expect(exigirCargoPermitido(fakeAdmin({ cargos }) as any, gerente, 'dir', 'dir')).rejects.toThrow(MSG);
  });
  test('gerente troca entre cargos que não são admin; admin dá o Diretor', async () => {
    await exigirCargoPermitido(fakeAdmin({ cargos }) as any, gerente, null, 'caixa');
    await exigirCargoPermitido(fakeAdmin({ cargos }) as any, admin, 'caixa', 'dir');
  });
});

describe('conta nova com CPF de funcionário de cargo admin', () => {
  const funcionarios = [{ id: 'f', deposito_id: L1, cpf: '11111111111', cargo_id: 'dir', ativo: false }];
  test('gerente não cria conta (nem de cliente) com o CPF de um cadastro Diretor, mesmo inativo', async () => {
    await expect(exigirCpfSemCargoAdmin(fakeAdmin({ cargos, funcionarios }) as any, gerente, '11111111111')).rejects.toThrow(MSG);
  });
  test('admin e Master podem; CPF de cargo comum passa para o gerente', async () => {
    await exigirCpfSemCargoAdmin(fakeAdmin({ cargos, funcionarios }) as any, admin, '11111111111');
    await exigirCpfSemCargoAdmin(fakeAdmin({ cargos, funcionarios }) as any, master, '11111111111');
    await exigirCpfSemCargoAdmin(fakeAdmin({ cargos, funcionarios: [{ ...funcionarios[0], cargo_id: 'caixa' }] }) as any, gerente, '11111111111');
  });
});

describe('R19: cargo admin ligado a conta que já existe e não é de equipe', () => {
  const RECUSA = 'Esta conta já existe como cliente; peça ao Master.';
  test('conta que é cliente: admin é recusado, Master liga com senha redefinida', async () => {
    const fake = () => fakeAdmin({ clientes: [{ deposito_id: L2, portal_usuario_id: 'conta' }], funcionarios: [] }, semNivel);
    await expect(exigirContaParaCargoAdmin(fake() as any, admin, 'conta')).rejects.toThrow(RECUSA);
    expect(await exigirContaParaCargoAdmin(fake() as any, master, 'conta')).toEqual({ redefinirSenha: true });
  });
  test('conta sem cadastro nenhum (vínculo de cliente apagado ou nunca feito): mesma regra', async () => {
    const fake = () => fakeAdmin({ clientes: [], funcionarios: [] }, semNivel);
    await expect(exigirContaParaCargoAdmin(fake() as any, admin, 'conta')).rejects.toThrow(RECUSA);
    expect(await exigirContaParaCargoAdmin(fake() as any, master, 'conta')).toEqual({ redefinirSenha: true });
  });
  test('conta só com cadastro de funcionário inativo não conta como equipe', async () => {
    const fake = fakeAdmin({ funcionarios: [{ user_id: 'conta', deposito_id: L2, cargo_id: 'x', ativo: false }] }, semNivel);
    await expect(exigirContaParaCargoAdmin(fake as any, admin, 'conta')).rejects.toThrow(RECUSA);
  });
  test('conta que já é equipe em alguma loja: liga sem mexer na senha', async () => {
    const fake = fakeAdmin(
      { funcionarios: [{ user_id: 'conta', deposito_id: L2, cargo_id: 'x', ativo: true }], clientes: [{ deposito_id: L1, portal_usuario_id: 'conta' }] },
      { nivel_usuario: ({ _deposito_id }) => (_deposito_id === L2 ? 'entregador' : 'cliente') },
    );
    expect(await exigirContaParaCargoAdmin(fake as any, admin, 'conta')).toEqual({ redefinirSenha: false });
  });
});

describe('R17: só vínculo de identidade conta como loja da conta', () => {
  test('usuario_depositos sozinho (lista de lojas) não conta', async () => {
    const fake = fakeAdmin({ usuario_depositos: [{ user_id: 'conta', deposito_id: L2 }], clientes: [{ deposito_id: L1, portal_usuario_id: 'conta' }], funcionarios: [] });
    expect(await lojasDaConta(fake as any, 'conta')).toEqual([L1]);
    expect(fake.consultas).not.toContain('usuario_depositos');
  });
  test('R14: gerente alcança cliente desta loja que só tem a outra loja na lista', async () => {
    const fake = fakeAdmin(
      { usuario_depositos: [{ user_id: 'conta', deposito_id: L2 }], clientes: [{ deposito_id: L1, portal_usuario_id: 'conta' }], funcionarios: [] },
      { nivel_usuario: ({ _deposito_id }) => (_deposito_id === L1 ? 'cliente' : null), is_super_admin: () => false },
    );
    await exigirPodeAlterarConta(fake as any, gerente, 'conta', { doCadastroDaLoja: true });
  });
  test('R14: cadastro de cliente em outra loja ainda é só do Master', async () => {
    const fake = () => fakeAdmin(
      { clientes: [{ deposito_id: L1, portal_usuario_id: 'conta' }, { deposito_id: L2, portal_usuario_id: 'conta' }], funcionarios: [] },
      { nivel_usuario: () => 'cliente', is_super_admin: () => false },
    );
    await expect(exigirPodeAlterarConta(fake() as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
    await exigirPodeAlterarConta(fake() as any, master, 'conta', { doCadastroDaLoja: true });
  });
});

describe('R18: a conta resolvida do cadastro da loja ativa é da mesma loja', () => {
  const inativo = (cargo_id: string) => fakeAdmin(
    { cargos, funcionarios: [{ id: 'f', user_id: 'conta', deposito_id: L1, cargo_id, ativo: false }], clientes: [] }, semNivel);
  test('gerente reseta e exclui funcionário inativo sem vínculo em outra loja', async () => {
    await exigirPodeAlterarConta(inativo('caixa') as any, gerente, 'conta', { doCadastroDaLoja: true });
    expect(await exigirPodeExcluirCadastro(inativo('caixa') as any, gerente, 'conta', { doCadastroDaLoja: true })).toEqual({ soDesvincular: false });
  });
  test('cadastro Diretor inativo continua admin: o gerente não reseta nem exclui', async () => {
    await expect(exigirPodeAlterarConta(inativo('dir') as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
    await expect(exigirPodeExcluirCadastro(inativo('dir') as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
    await exigirPodeAlterarConta(inativo('dir') as any, admin, 'conta', { doCadastroDaLoja: true });
  });
  test('cliente antigo sem portal_usuario_id, conta achada pelo e-mail derivado: gerente reseta', async () => {
    const fake = fakeAdmin({ usuario_depositos: [{ user_id: 'conta', deposito_id: L1 }], clientes: [], funcionarios: [] }, semNivel);
    await exigirPodeAlterarConta(fake as any, gerente, 'conta', { doCadastroDaLoja: true });
  });
  test('conta que não veio de cadastro da loja e não tem identidade nela: gerente não; Master sim', async () => {
    const fake = () => fakeAdmin({ usuario_depositos: [{ user_id: 'conta', deposito_id: L1 }], clientes: [], funcionarios: [] }, semNivel);
    await expect(exigirPodeAlterarConta(fake() as any, gerente, 'conta', { doCadastroDaLoja: false })).rejects.toThrow(MSG);
    await exigirPodeAlterarConta(fake() as any, master, 'conta', { doCadastroDaLoja: false });
  });
  test('reset: candidato só da lista de lojas é pulado, com identidade na loja entra', async () => {
    const fake = fakeAdmin({}, { nivel_usuario: ({ _user_id }) => (_user_id === 'cliente-daqui' ? 'cliente' : null) });
    expect(await contasComIdentidadeNaLoja(fake as any, L1, ['so-lista', 'cliente-daqui'])).toEqual(['cliente-daqui']);
  });
});

describe('ligarContaAosCadastros: liga, vincula à loja, redefine e desfaz tudo se falhar', () => {
  const base = (anterior: string | null, jaNaLoja = false) => ({
    funcionarios: [{ id: 'f', deposito_id: L1, user_id: anterior }],
    usuario_depositos: jaNaLoja ? [{ user_id: 'conta', deposito_id: L1 }] : [],
    profiles: [{ id: 'conta', must_change_password: false }],
  });
  const ligar = (fake: any, extra: Partial<{ novaConta: string | null; redefinirSenha: boolean }> = {}) =>
    ligarContaAosCadastros(fake, { tabela: 'funcionarios', depositoId: L1, ids: ['f'], contaId: 'conta', novaConta: null, redefinirSenha: true, ...extra });

  test('caminho feliz: liga, vincula e devolve a senha redefinida', async () => {
    const fake = fakeAdmin(base(null));
    const r = await ligar(fake);
    expect(fake.tabelas.funcionarios[0].user_id).toBe('conta');
    expect(fake.tabelas.usuario_depositos).toEqual([{ user_id: 'conta', deposito_id: L1 }]);
    expect(fake.senhas).toEqual(['conta']);
    expect(typeof r.senhaProvisoria).toBe('string');
  });
  test('sem redefinir: não mexe na senha e não devolve senha', async () => {
    const fake = fakeAdmin(base(null));
    expect((await ligar(fake, { redefinirSenha: false })).senhaProvisoria).toBeNull();
    expect(fake.senhas).toEqual([]);
  });
  test('vínculo à loja falha com conta existente: o cadastro volta ao user_id de antes e a senha não muda', async () => {
    const fake = fakeAdmin(base('outra'), {}, (t, op) => (t === 'usuario_depositos' && op === 'upsert' ? { message: 'x' } : null));
    await expect(ligar(fake)).rejects.toThrow();
    expect(fake.tabelas.funcionarios[0].user_id).toBe('outra');
    expect(fake.senhas).toEqual([]);
  });
  test('redefinição falha: desfaz o vínculo e tira só a linha de loja criada aqui', async () => {
    const nova = fakeAdmin(base(null), {}, (t, op) => (t === 'auth' && op === 'senha' ? { message: 'x' } : null));
    await expect(ligar(nova)).rejects.toThrow();
    expect(nova.tabelas.funcionarios[0].user_id).toBeNull();
    expect(nova.tabelas.usuario_depositos).toEqual([]);
    const antiga = fakeAdmin(base(null, true), {}, (t, op) => (t === 'auth' && op === 'senha' ? { message: 'x' } : null));
    await expect(ligar(antiga)).rejects.toThrow();
    expect(antiga.tabelas.usuario_depositos).toEqual([{ user_id: 'conta', deposito_id: L1 }]);
  });
  test('conta criada agora é apagada depois de desfazer o vínculo', async () => {
    const fake = fakeAdmin(base(null), {}, (t, op) => (t === 'usuario_depositos' && op === 'upsert' ? { message: 'x' } : null));
    await expect(ligar(fake, { novaConta: 'conta', redefinirSenha: false })).rejects.toThrow();
    expect(fake.tabelas.funcionarios[0].user_id).toBeNull();
    expect(fake.removidas).toEqual(['conta']);
  });
  test('falha ao desfazer entra na mensagem', async () => {
    const fake = fakeAdmin(base('outra'), {}, (t, op, dados) =>
      (t === 'usuario_depositos' && op === 'upsert') || (t === 'funcionarios' && op === 'update' && dados?.user_id === 'outra') ? { message: 'x' } : null);
    await expect(ligar(fake)).rejects.toThrow('Não foi possível desfazer tudo');
  });
});

describe('N1: cadastro com cargo admin decide pelo cargo, também com a conta achada pelo e-mail derivado', () => {
  const CPF_DIR = '22222222222';
  const TEL_DIR = '21977776666';
  // Conta X só na lista de lojas da L1 (legado), sem vínculo de identidade.
  const base = (diretor: Record<string, unknown>, emailConta: string, cpfConta: string | null = null) => ({
    cargos,
    funcionarios: [{ id: 'dir-l1', deposito_id: L1, cargo_id: 'dir', user_id: null, ativo: true, cpf: null, telefone: null, whatsapp: null, ...diretor }],
    clientes: [],
    usuario_depositos: [{ user_id: 'conta', deposito_id: L1 }],
    profiles: [{ id: 'conta', email: emailConta, cpf: cpfConta }],
  });
  test('reset pelo cadastro Diretor (cargo levado na origem): gerente não; admin e Master sim', async () => {
    const fake = () => fakeAdmin({ cargos, funcionarios: [], clientes: [], profiles: [{ id: 'conta', email: 'outra@gestao.local', cpf: null }] }, semNivel);
    await expect(exigirPodeAlterarConta(fake() as any, gerente, 'conta', { doCadastroDaLoja: true, cargoId: 'dir' })).rejects.toThrow(MSG);
    await exigirPodeAlterarConta(fake() as any, admin, 'conta', { doCadastroDaLoja: true, cargoId: 'dir' });
    await exigirPodeAlterarConta(fake() as any, master, 'conta', { doCadastroDaLoja: true, cargoId: 'dir' });
    await exigirPodeAlterarConta(fake() as any, gerente, 'conta', { doCadastroDaLoja: true, cargoId: 'caixa' });
  });
  test('Diretor sem user_id cuja conta pelo CPF é o alvo (ativo ou não): gerente não reseta nem troca o login pelo cadastro de cliente', async () => {
    for (const ativo of [true, false]) {
      const fake = () => fakeAdmin(base({ cpf: CPF_DIR, ativo }, `${CPF_DIR}@gestao.local`), semNivel);
      await expect(exigirPodeAlterarConta(fake() as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
      await exigirPodeAlterarConta(fake() as any, admin, 'conta', { doCadastroDaLoja: true });
    }
  });
  test('Diretor sem user_id cuja conta pelo celular é o alvo: gerente não', async () => {
    const fake = fakeAdmin(base({ cpf: CPF_DIR, whatsapp: TEL_DIR }, `tel${TEL_DIR}@gestao.local`), semNivel);
    await expect(exigirPodeAlterarConta(fake as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
  });
  test('Diretor com o mesmo CPF do perfil da conta: gerente não', async () => {
    const fake = fakeAdmin(base({ cpf: CPF_DIR }, 'tel21900001111@gestao.local', CPF_DIR), semNivel);
    await expect(exigirPodeAlterarConta(fake as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
  });
  test('cadastro Diretor ligado a outra conta ou de outra pessoa não torna o alvo admin', async () => {
    const outraConta = fakeAdmin(base({ cpf: CPF_DIR, user_id: 'outra' }, `${CPF_DIR}@gestao.local`), semNivel);
    await exigirPodeAlterarConta(outraConta as any, gerente, 'conta', { doCadastroDaLoja: true });
    const outraPessoa = fakeAdmin(base({ cpf: '33333333333' }, `${CPF_DIR}@gestao.local`), semNivel);
    await exigirPodeAlterarConta(outraPessoa as any, gerente, 'conta', { doCadastroDaLoja: true });
  });
});

describe('R21: cargo admin em qualquer loja, ativo ou não, conta como equipe em outra loja', () => {
  const cargosL2 = [...cargos, { id: 'dir2', deposito_id: L2, nivel: 'admin' }, { id: 'caixa2', deposito_id: L2, nivel: 'equipe' }];
  const conta = (cargo_id: string) => fakeAdmin({
    cargos: cargosL2,
    clientes: [{ deposito_id: L1, portal_usuario_id: 'conta' }],
    funcionarios: [{ id: 'f2', user_id: 'conta', deposito_id: L2, cargo_id, ativo: false }],
  }, { nivel_usuario: ({ _deposito_id }) => (_deposito_id === L1 ? 'cliente' : null), is_super_admin: () => false });
  test('Diretor inativo na L2 ligado como cliente na L1: gerente e admin da L1 não resetam; Master sim', async () => {
    expect(await lojasDaConta(conta('dir2') as any, 'conta')).toEqual([L1, L2]);
    await expect(exigirPodeAlterarConta(conta('dir2') as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
    await expect(exigirPodeAlterarConta(conta('dir2') as any, admin, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
    await exigirPodeAlterarConta(conta('dir2') as any, master, 'conta', { doCadastroDaLoja: true });
  });
  test('cadastro inativo sem cargo admin em outra loja não conta', async () => {
    expect(await lojasDaConta(conta('caixa2') as any, 'conta')).toEqual([L1]);
    await exigirPodeAlterarConta(conta('caixa2') as any, gerente, 'conta', { doCadastroDaLoja: true });
  });
  test('Diretor sem user_id na L2 com o CPF da conta também conta como outra loja', async () => {
    const fake = fakeAdmin({
      cargos: cargosL2,
      clientes: [{ deposito_id: L1, portal_usuario_id: 'conta' }],
      funcionarios: [{ id: 'f2', user_id: null, deposito_id: L2, cargo_id: 'dir2', ativo: false, cpf: '44444444444' }],
      profiles: [{ id: 'conta', email: '44444444444@gestao.local', cpf: '44444444444' }],
    }, { nivel_usuario: ({ _deposito_id }) => (_deposito_id === L1 ? 'cliente' : null), is_super_admin: () => false });
    await expect(exigirPodeAlterarConta(fake as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
  });
});

describe('R21 (0a): cadastro admin sem user_id em loja onde a conta não tem vínculo nenhum', () => {
  test('cliente na L1 com Diretor sem user_id e com o CPF da conta na L3: gerente da L1 não reseta, edita nem exclui', async () => {
    const L3 = 'loja-3';
    const fake = () => fakeAdmin({
      cargos: [...cargos, { id: 'dir3', deposito_id: L3, nivel: 'admin' }],
      clientes: [{ deposito_id: L1, portal_usuario_id: 'conta' }],
      funcionarios: [{ id: 'f3', user_id: null, deposito_id: L3, cargo_id: 'dir3', ativo: true, cpf: '555.555.555-55' }],
      profiles: [{ id: 'conta', email: 'tel21955554444@gestao.local', cpf: '55555555555' }],
      usuario_depositos: [{ user_id: 'conta', deposito_id: L1 }],
    }, { nivel_usuario: ({ _deposito_id }) => (_deposito_id === L1 ? 'cliente' : null), is_super_admin: () => false });
    expect(await lojasDaConta(fake() as any, 'conta')).toEqual([L1, L3]);
    await expect(exigirPodeAlterarConta(fake() as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
    expect(await exigirPodeExcluirCadastro(fake() as any, gerente, 'conta', { doCadastroDaLoja: true })).toEqual({ soDesvincular: true });
  });
});

describe('N2: conta Master ligada a cadastro Diretor conta como equipe', () => {
  test('Master liga a própria conta (ou a de outro Master) sem reset; admin não recebe "já existe como cliente"', async () => {
    const fake = () => fakeAdmin({ clientes: [], funcionarios: [] }, { nivel_usuario: () => null, is_super_admin: ({ _user_id }) => _user_id === 'conta-master' });
    expect(await exigirContaParaCargoAdmin(fake() as any, master, 'conta-master')).toEqual({ redefinirSenha: false });
    expect(await exigirContaParaCargoAdmin(fake() as any, admin, 'conta-master')).toEqual({ redefinirSenha: false });
    expect(await exigirContaParaCargoAdmin(fake() as any, master, 'conta')).toEqual({ redefinirSenha: true });
  });
});

describe('R23: CPF e celular comparados só pelos dígitos', () => {
  test('CPF formatado num cadastro Diretor sem conta ainda barra o gerente (conta nova)', async () => {
    const funcionarios = [{ id: 'f', deposito_id: L1, cpf: '222.222.222-22', cargo_id: 'dir', ativo: false, user_id: null }];
    await expect(exigirCpfSemCargoAdmin(fakeAdmin({ cargos, funcionarios }) as any, gerente, '22222222222')).rejects.toThrow(MSG);
    await exigirCpfSemCargoAdmin(fakeAdmin({ cargos, funcionarios }) as any, admin, '22222222222');
  });
  test('CPF formatado no Diretor sem user_id: a conta derivada é admin para o gerente', async () => {
    const fake = fakeAdmin({
      cargos,
      funcionarios: [{ id: 'dir-l1', deposito_id: L1, cargo_id: 'dir', user_id: null, ativo: true, cpf: '222.222.222-22' }],
      clientes: [], usuario_depositos: [{ user_id: 'conta', deposito_id: L1 }],
      profiles: [{ id: 'conta', email: '22222222222@gestao.local', cpf: null }],
    }, semNivel);
    await expect(exigirPodeAlterarConta(fake as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
  });
  test('celular formatado no Diretor sem user_id: a conta tel… é admin para o gerente', async () => {
    const fake = fakeAdmin({
      cargos,
      funcionarios: [{ id: 'dir-l1', deposito_id: L1, cargo_id: 'dir', user_id: null, ativo: true, cpf: '22222222222', telefone: '(21) 97777-6666' }],
      clientes: [], usuario_depositos: [{ user_id: 'conta', deposito_id: L1 }],
      profiles: [{ id: 'conta', email: 'tel21977776666@gestao.local', cpf: null }],
    }, semNivel);
    await expect(exigirPodeAlterarConta(fake as any, gerente, 'conta', { doCadastroDaLoja: true })).rejects.toThrow(MSG);
  });
  test('busca de cadastros por identificador: só dígitos, só nas lojas pedidas', async () => {
    const fake = fakeAdmin({ clientes: [
      { id: 'c1', deposito_id: L1, cpf: '123.456.789-00' },
      { id: 'c2', deposito_id: L1, telefone: '(21) 98888-7777' },
      { id: 'c3', deposito_id: L2, cpf: '12345678900' },
    ] });
    expect(await cadastrosPorIdentificador(fake as any, 'clientes', [L1], ['12345678900'], ['21988887777'])).toEqual(['c1', 'c2']);
  });
  test('busca de cadastros por identificador com lojas nulas: todas as lojas', async () => {
    const fake = fakeAdmin({ clientes: [
      { id: 'c1', deposito_id: L1, cpf: '123.456.789-00' },
      { id: 'c3', deposito_id: L2, cpf: '12345678900' },
    ] });
    expect(await cadastrosPorIdentificador(fake as any, 'clientes', null, ['12345678900'], [])).toEqual(['c1', 'c3']);
  });
});

describe('R22 (0b): exclusão só alcança a conta forte do cadastro', () => {
  const base = () => ({
    clientes: [{ id: 'c', deposito_id: L1, cpf: null, telefone: '21988875052', whatsapp: null, portal_usuario_id: null }],
    funcionarios: [],
    profiles: [{ id: 'conta-tel', email: 'tel21988875052@gestao.local', cpf: null }],
    usuario_depositos: [{ user_id: 'conta-tel', deposito_id: L1 }],
    caixa_sessoes: [], vendas: [], cliente_lancamentos: [], push_subscriptions: [],
  });
  test('cadastro sem CPF com conta só pelo celular: sai só o cadastro; a conta não é conferida, apagada nem desvinculada', async () => {
    const fake = fakeAdmin(base());
    const conferidas: string[] = [];
    await excluirCadastroDaLoja(fake as any, {
      tabela: 'clientes', registro: fake.tabelas.clientes[0], depositoId: L1, chamadorId: 'g',
      conferirConta: async (conta) => { conferidas.push(conta); return { soDesvincular: false }; },
    });
    expect(fake.tabelas.clientes).toEqual([]);
    expect(conferidas).toEqual([]);
    expect(fake.removidas).toEqual([]);
    expect(fake.tabelas.usuario_depositos).toEqual([{ user_id: 'conta-tel', deposito_id: L1 }]);
  });
  test('cadastro com CPF cuja conta não existe e conta pelo celular existe: idem', async () => {
    const dados = base();
    dados.clientes[0].cpf = '16383586807' as any;
    const fake = fakeAdmin(dados);
    await excluirCadastroDaLoja(fake as any, {
      tabela: 'clientes', registro: fake.tabelas.clientes[0], depositoId: L1, chamadorId: 'g',
      conferirConta: async () => ({ soDesvincular: false }),
    });
    expect(fake.removidas).toEqual([]);
    expect(fake.tabelas.usuario_depositos).toEqual([{ user_id: 'conta-tel', deposito_id: L1 }]);
  });
  test('I2: conta do CPF com outro celular não é a conta forte: sai só o cadastro, a conta fica', async () => {
    const dados = base();
    dados.clientes[0].cpf = '16383586807' as any;
    dados.profiles.push({ id: 'conta-cpf', email: '16383586807@gestao.local', cpf: '16383586807', telefones: ['21955550000'] } as any);
    dados.usuario_depositos.push({ user_id: 'conta-cpf', deposito_id: L1 });
    const fake = fakeAdmin(dados);
    const conferidas: string[] = [];
    await excluirCadastroDaLoja(fake as any, {
      tabela: 'clientes', registro: fake.tabelas.clientes[0], depositoId: L1, chamadorId: 'g',
      conferirConta: async (conta) => { conferidas.push(conta); return { soDesvincular: false }; },
    });
    expect(conferidas).toEqual([]);
    expect(fake.removidas).toEqual([]);
    expect(fake.tabelas.usuario_depositos).toContainEqual({ user_id: 'conta-cpf', deposito_id: L1 });
  });
  test('conta forte (pelo CPF do cadastro) só desta loja: conferida e apagada', async () => {
    const dados = base();
    dados.clientes[0].cpf = '16383586807' as any;
    dados.profiles.push({ id: 'conta-cpf', email: '16383586807@gestao.local', cpf: '16383586807', telefones: ['21988875052'] } as any);
    dados.usuario_depositos.push({ user_id: 'conta-cpf', deposito_id: L1 });
    const fake = fakeAdmin(dados);
    const conferidas: string[] = [];
    await excluirCadastroDaLoja(fake as any, {
      tabela: 'clientes', registro: fake.tabelas.clientes[0], depositoId: L1, chamadorId: 'g',
      conferirConta: async (conta) => { conferidas.push(conta); return { soDesvincular: false }; },
    });
    expect(conferidas).toEqual(['conta-cpf']);
    expect(fake.removidas).toEqual(['conta-cpf']);
    expect(fake.tabelas.usuario_depositos).toEqual([{ user_id: 'conta-tel', deposito_id: L1 }]);
  });
});

// ---- D3 (decisões do Ryan): excluir cliente não apaga o histórico de fiado ----
import { MSG_CLIENTE_DESATIVADO_COMPRAS, MSG_CLIENTE_DESATIVADO_FIADO } from '../src/lib/cadastro-identidade.server';

describe('D3: cliente com histórico é desativado em vez de apagado', () => {
  const dados = () => ({
    clientes: [
      { id: 'c', deposito_id: L1, cpf: '16383586807', telefone: '21988875052', whatsapp: null, portal_usuario_id: 'conta-cli', ativo: true, pode_comprar_fiado: true, pode_pedir_app: true },
      { id: 'c-l2', deposito_id: L2, cpf: '16383586807', telefone: '21988875052', whatsapp: null, portal_usuario_id: 'conta-cli', ativo: true },
    ],
    funcionarios: [],
    profiles: [{ id: 'conta-cli', email: '16383586807@gestao.local', cpf: '16383586807', deposito_id: L1, deposito_ativo_id: L1 }],
    usuario_depositos: [{ user_id: 'conta-cli', deposito_id: L1 }, { user_id: 'conta-cli', deposito_id: L2 }],
    caixa_sessoes: [], vendas: [] as any[], cliente_lancamentos: [] as any[], push_subscriptions: [],
  });
  const excluir = (fake: any, soDesvincular = true) => excluirCadastroDaLoja(fake, {
    tabela: 'clientes', registro: fake.tabelas.clientes[0], depositoId: L1, chamadorId: 'g',
    conferirConta: async () => ({ soDesvincular }),
  });

  test('com fiado: o cadastro fica, inativo e sem vínculo com a conta; o fiado e as vendas ficam intactos', async () => {
    expect(MSG_CLIENTE_DESATIVADO_FIADO).toBe('Esse cliente tem histórico de fiado; ele foi desativado em vez de apagado.');
    const d = dados();
    d.cliente_lancamentos.push({ id: 'l1', cliente_id: 'c', deposito_id: L1, tipo: 'debito', valor: 30 });
    d.vendas.push({ id: 'v1', cliente_id: 'c', deposito_id: L1 });
    const fake = fakeAdmin(d);
    expect(await excluir(fake)).toEqual({ desativado: true, mensagem: MSG_CLIENTE_DESATIVADO_FIADO });
    const c = fake.tabelas.clientes.find((r: any) => r.id === 'c');
    expect(c).toMatchObject({ ativo: false, portal_usuario_id: null, pode_comprar_fiado: false, pode_pedir_app: false });
    expect(fake.tabelas.cliente_lancamentos).toEqual([{ id: 'l1', cliente_id: 'c', deposito_id: L1, tipo: 'debito', valor: 30 }]);
    expect(fake.tabelas.vendas).toEqual([{ id: 'v1', cliente_id: 'c', deposito_id: L1 }]);
    // Desvincular como na exclusão: sai a loja da lista da conta; a outra loja e a conta ficam.
    expect(fake.tabelas.usuario_depositos).toEqual([{ user_id: 'conta-cli', deposito_id: L2 }]);
    expect(fake.tabelas.clientes.find((r: any) => r.id === 'c-l2')?.portal_usuario_id).toBe('conta-cli');
    expect(fake.removidas).toEqual([]);
  });

  test('só com compras: também desativa, com a mensagem das compras', async () => {
    const d = dados();
    d.vendas.push({ id: 'v1', cliente_id: 'c', deposito_id: L1 });
    const fake = fakeAdmin(d);
    expect(await excluir(fake)).toEqual({ desativado: true, mensagem: MSG_CLIENTE_DESATIVADO_COMPRAS });
    expect(fake.tabelas.clientes.find((r: any) => r.id === 'c')?.ativo).toBe(false);
    expect(fake.tabelas.vendas).toEqual([{ id: 'v1', cliente_id: 'c', deposito_id: L1 }]);
  });

  test('sem histórico: o cadastro é apagado, como antes', async () => {
    const fake = fakeAdmin(dados());
    expect(await excluir(fake)).toEqual({ desativado: false, mensagem: null });
    expect(fake.tabelas.clientes.map((r: any) => r.id)).toEqual(['c-l2']);
  });

  test('fiado gravado entre a conferência e o delete: a FK RESTRICT (23503) vira desativação', async () => {
    const d = dados();
    // A conferência não acha histórico; o delete esbarra no lançamento gravado no meio (0064: RESTRICT).
    const fake = fakeAdmin(d, {}, (tabela, op) => {
      if (tabela === 'clientes' && op === 'delete') {
        d.cliente_lancamentos.push({ id: 'l9', cliente_id: 'c', deposito_id: L1, tipo: 'debito', valor: 5 });
        return { code: '23503', message: 'update or delete on table "clientes" violates foreign key constraint "cliente_lancamentos_cliente_id_fkey"' };
      }
      return null;
    });
    expect(await excluir(fake)).toEqual({ desativado: true, mensagem: MSG_CLIENTE_DESATIVADO_FIADO });
    expect(fake.tabelas.clientes.find((r: any) => r.id === 'c')).toMatchObject({ ativo: false, portal_usuario_id: null, pode_comprar_fiado: false });
    expect(fake.tabelas.cliente_lancamentos).toHaveLength(1);
    expect(fake.removidas).toEqual([]);
  });

  test('23503 de vendas (NO ACTION) também desativa, com a mensagem das compras', async () => {
    const d = dados();
    const fake = fakeAdmin(d, {}, (tabela, op) => {
      if (tabela === 'clientes' && op === 'delete') {
        d.vendas.push({ id: 'v9', cliente_id: 'c', deposito_id: L1 });
        return { code: '23503', message: 'update or delete on table "clientes" violates foreign key constraint "vendas_cliente_id_fkey" on table "vendas"' };
      }
      return null;
    });
    expect(await excluir(fake)).toEqual({ desativado: true, mensagem: MSG_CLIENTE_DESATIVADO_COMPRAS });
    expect(fake.tabelas.clientes.find((r: any) => r.id === 'c')?.ativo).toBe(false);
  });

  test('23503 de outra FK (não é dinheiro) sobe como erro e não desativa', async () => {
    const d = dados();
    const msg = 'update or delete on table "clientes" violates foreign key constraint "outra_tabela_cliente_id_fkey" on table "outra_tabela"';
    const fake = fakeAdmin(d, {}, (tabela, op) => (tabela === 'clientes' && op === 'delete' ? { code: '23503', message: msg } : null));
    await expect(excluir(fake)).rejects.toThrow(msg);
    expect(fake.tabelas.clientes.find((r: any) => r.id === 'c')?.ativo).toBe(true);
  });

  test('outro erro no delete continua subindo', async () => {
    const fake = fakeAdmin(dados(), {}, (tabela, op) => (tabela === 'clientes' && op === 'delete' ? { code: '42501', message: 'negado' } : null));
    await expect(excluir(fake)).rejects.toThrow('negado');
  });

  test('o histórico de outra loja não conta', async () => {
    const d = dados();
    d.cliente_lancamentos.push({ id: 'l2', cliente_id: 'c', deposito_id: L2, tipo: 'debito', valor: 30 });
    const fake = fakeAdmin(d);
    expect((await excluir(fake)).desativado).toBe(false);
  });
});
