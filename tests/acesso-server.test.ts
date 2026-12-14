import { describe, expect, test } from 'bun:test';
import { exigirCargoPermitido, exigirContaParaCargoAdmin, exigirCpfSemCargoAdmin, exigirPodeAlterarConta, lojasDaConta } from '../src/lib/acesso.server';

const L1 = 'loja-1';
const L2 = 'loja-2';
const cargos = [
  { id: 'dir', deposito_id: L1, nivel: 'admin' },
  { id: 'caixa', deposito_id: L1, nivel: 'equipe' },
];

// Cliente de serviço falso: filtra as linhas por igualdade em cada .eq().
function fakeAdmin(tabelas: Record<string, any[]>, rpcs: Record<string, (args: any) => unknown> = {}) {
  return {
    consultas: [] as string[],
    rpc: async (fn: string, args: any) => ({ data: rpcs[fn]?.(args) ?? null, error: null }),
    from(table: string) {
      this.consultas.push(table);
      const filtros: Array<[string, unknown]> = [];
      const linhas = () => (tabelas[table] ?? []).filter((r) => filtros.every(([k, v]) => r[k] === v));
      const chain: any = {
        select: () => chain,
        eq: (k: string, v: unknown) => { filtros.push([k, v]); return chain; },
        maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
        then: (done: any) => Promise.resolve({ data: linhas(), error: null }).then(done),
      };
      return chain;
    },
  };
}

const gerente = { userId: 'g', depositoId: L1, nivel: 'gerente' as const, master: false };
const admin = { userId: 'a', depositoId: L1, nivel: 'admin' as const, master: false };
const master = { userId: 'm', depositoId: L1, nivel: 'admin' as const, master: true };

describe('cargo admin conferido pelo cargo, com ou sem cadastro ativo', () => {
  test('gerente não dá o cargo Diretor (o cadastro estar inativo não importa)', async () => {
    await expect(exigirCargoPermitido(fakeAdmin({ cargos }) as any, gerente, 'caixa', 'dir')).rejects.toThrow('Você não tem permissão para isso.');
  });
  test('gerente não mexe em cadastro com cargo Diretor, mesmo inativo e sem trocar o cargo', async () => {
    await expect(exigirCargoPermitido(fakeAdmin({ cargos }) as any, gerente, 'dir', 'dir')).rejects.toThrow('Você não tem permissão para isso.');
  });
  test('gerente troca entre cargos que não são admin; admin dá o Diretor', async () => {
    await exigirCargoPermitido(fakeAdmin({ cargos }) as any, gerente, null, 'caixa');
    await exigirCargoPermitido(fakeAdmin({ cargos }) as any, admin, 'caixa', 'dir');
  });
});

describe('conta nova com CPF de funcionário de cargo admin', () => {
  const funcionarios = [{ id: 'f', deposito_id: L1, cpf: '11111111111', cargo_id: 'dir', ativo: false }];
  test('gerente não cria conta (nem de cliente) com o CPF de um cadastro Diretor, mesmo inativo', async () => {
    await expect(exigirCpfSemCargoAdmin(fakeAdmin({ cargos, funcionarios }) as any, gerente, '11111111111')).rejects.toThrow('Você não tem permissão para isso.');
  });
  test('admin e Master podem; CPF de cargo comum passa para o gerente', async () => {
    await exigirCpfSemCargoAdmin(fakeAdmin({ cargos, funcionarios }) as any, admin, '11111111111');
    await exigirCpfSemCargoAdmin(fakeAdmin({ cargos, funcionarios }) as any, master, '11111111111');
    await exigirCpfSemCargoAdmin(fakeAdmin({ cargos, funcionarios: [{ ...funcionarios[0], cargo_id: 'caixa' }] }) as any, gerente, '11111111111');
  });
});

describe('cargo admin ligado a conta que já existe', () => {
  test('conta que já é cliente: admin é recusado, Master redefine a senha', async () => {
    const fake = () => fakeAdmin({ clientes: [{ deposito_id: L2, portal_usuario_id: 'conta' }] });
    await expect(exigirContaParaCargoAdmin(fake() as any, admin, 'conta')).rejects.toThrow('Esta conta já existe como cliente; peça ao Master.');
    expect(await exigirContaParaCargoAdmin(fake() as any, master, 'conta')).toEqual({ redefinirSenha: true });
  });
  test('conta sem cadastro de cliente: liga sem mexer na senha', async () => {
    expect(await exigirContaParaCargoAdmin(fakeAdmin({ clientes: [] }) as any, admin, 'conta')).toEqual({ redefinirSenha: false });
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
    await exigirPodeAlterarConta(fake as any, gerente, 'conta');
  });
  test('R14: cadastro de cliente em outra loja ainda é só do Master', async () => {
    const fake = fakeAdmin(
      { clientes: [{ deposito_id: L1, portal_usuario_id: 'conta' }, { deposito_id: L2, portal_usuario_id: 'conta' }], funcionarios: [] },
      { nivel_usuario: () => 'cliente', is_super_admin: () => false },
    );
    await expect(exigirPodeAlterarConta(fake as any, gerente, 'conta')).rejects.toThrow('Você não tem permissão para isso.');
  });
});
