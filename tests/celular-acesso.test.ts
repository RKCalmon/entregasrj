import { describe, expect, test } from 'bun:test';
import { MSG_SEM_ACESSO_LIGADO, adicionarCelularAoAcessoNoServidor } from '../src/lib/celular-acesso.server';
import { MSG_SEM_PERMISSAO } from '../src/lib/acesso.shared';

/** Sessão de quem chama: o que exigirNivel lê (loja ativa, nível nela e se é Master). */
function sessao(loja: string, nivel: string | null, master = false) {
  return { rpc: async (fn: string) => ({ data: fn === 'deposito_atual_usuario' ? loja : fn === 'meu_nivel' ? nivel : fn === 'sou_master' ? master : null, error: null }) } as any;
}

function admin() {
  const tabelas: Record<string, any[]> = {
    clientes: [
      { id: 'cad-a', deposito_id: 'loja-a', portal_usuario_id: 'conta' },
      { id: 'cad-sem-acesso', deposito_id: 'loja-a', portal_usuario_id: null },
    ],
    funcionarios: [
      { id: 'func', deposito_id: 'loja-a', user_id: 'conta-f', ativo: true },
      { id: 'func-inativo', deposito_id: 'loja-a', user_id: 'conta-f', ativo: false },
    ],
  };
  const contas: Record<string, any> = {
    conta: { id: 'conta', email: '12345678901@gestao.local', app_metadata: { provider: 'email', telefones: ['21955550000'] } },
    'conta-f': { id: 'conta-f', email: '98765432100@gestao.local', app_metadata: {} },
  };
  const atualizacoes: any[] = [];
  const auditorias: any[] = [];
  return { tabelas, contas, atualizacoes, auditorias,
    rpc: async (fn: string, args: any) => { if (fn === 'registrar_auditoria') auditorias.push(args); return { data: null, error: null }; },
    auth: { admin: {
      getUserById: async (id: string) => (contas[id] ? { data: { user: contas[id] }, error: null } : { data: { user: null }, error: { message: 'não achada' } }),
      updateUserById: async (id: string, dados: any) => { atualizacoes.push({ id, dados }); Object.assign(contas[id], dados); return { data: { user: contas[id] }, error: null }; },
    } },
    from(tabela: string) {
      const filtros: Array<(r: any) => boolean> = [];
      const chain: any = {
        select: () => chain,
        eq: (k: string, v: unknown) => { filtros.push((r) => r[k] === v); return chain; },
        maybeSingle: async () => ({ data: (tabelas[tabela] ?? []).find((r) => filtros.every((f) => f(r))) ?? null, error: null }),
      };
      return chain;
    },
  };
}

const semConferir = async () => {};
const pedido = (celular: string, cadastroId = 'cad-a', tabela: 'clientes' | 'funcionarios' = 'clientes') => ({ tabela, cadastroId, celular });

describe('Adicionar celular ao acesso', () => {
  test('gerente da loja onde a conta é cliente: acrescenta só os dígitos e audita só o final', async () => {
    const a = admin();
    const conferidas: string[] = [];
    const r = await adicionarCelularAoAcessoNoServidor(sessao('loja-a', 'gerente'), a, 'gerente', pedido('(21) 96666-1234'), async (conta) => { conferidas.push(conta); });
    expect(r).toEqual({ adicionado: true });
    expect(conferidas).toEqual(['conta']);
    expect(a.contas.conta.app_metadata).toEqual({ provider: 'email', telefones: ['21955550000', '21966661234'] });
    expect(a.auditorias).toHaveLength(1);
    expect(a.auditorias[0]).toMatchObject({ _deposito_id: 'loja-a', _user_id: 'gerente', _acao: 'celular_adicionado_ao_acesso', _registro_id: 'conta', _detalhes: { final: '1234', tabela: 'clientes', cadastro_id: 'cad-a' } });
    expect(JSON.stringify(a.auditorias[0])).not.toContain('2196666');
  });

  test('admin e Master também podem; funcionário ativo ligado também vale', async () => {
    const a = admin();
    await adicionarCelularAoAcessoNoServidor(sessao('loja-a', 'admin'), a, 'admin', pedido('21966661234', 'func', 'funcionarios'), semConferir);
    expect(a.contas['conta-f'].app_metadata.telefones).toEqual(['21966661234']);
    await adicionarCelularAoAcessoNoServidor(sessao('loja-a', null, true), a, 'master', pedido('21977771234'), semConferir);
    expect(a.contas.conta.app_metadata.telefones).toEqual(['21955550000', '21977771234']);
  });

  test('gerente de uma loja onde a conta não está ligada: recusa', async () => {
    const a = admin();
    // O cadastro é de outra loja (a loja ativa do gerente é a B).
    await expect(adicionarCelularAoAcessoNoServidor(sessao('loja-b', 'gerente'), a, 'gerente', pedido('21966661234'), semConferir)).rejects.toThrow(MSG_SEM_ACESSO_LIGADO);
    // Cadastro da loja sem acesso ligado, ou funcionário inativo.
    await expect(adicionarCelularAoAcessoNoServidor(sessao('loja-a', 'gerente'), a, 'gerente', pedido('21966661234', 'cad-sem-acesso'), semConferir)).rejects.toThrow(MSG_SEM_ACESSO_LIGADO);
    await expect(adicionarCelularAoAcessoNoServidor(sessao('loja-a', 'gerente'), a, 'gerente', pedido('21966661234', 'func-inativo', 'funcionarios'), semConferir)).rejects.toThrow(MSG_SEM_ACESSO_LIGADO);
    expect(a.atualizacoes).toEqual([]);
    expect(a.auditorias).toEqual([]);
  });

  test('equipe e cliente: recusa antes de ler qualquer coisa', async () => {
    for (const nivel of ['equipe', 'entregador', 'cliente', null]) {
      const a = admin();
      await expect(adicionarCelularAoAcessoNoServidor(sessao('loja-a', nivel), a, 'quem', pedido('21966661234'), semConferir)).rejects.toThrow(MSG_SEM_PERMISSAO);
      expect(a.atualizacoes).toEqual([]);
    }
  });

  test('a conferência da conta (gerente não altera conta de admin, por exemplo) barra antes de gravar', async () => {
    const a = admin();
    await expect(adicionarCelularAoAcessoNoServidor(sessao('loja-a', 'gerente'), a, 'gerente', pedido('21966661234'), async () => { throw new Error(MSG_SEM_PERMISSAO); }))
      .rejects.toThrow(MSG_SEM_PERMISSAO);
    expect(a.atualizacoes).toEqual([]);
  });

  test('sem repetir: celular que já é da conta não grava nem audita', async () => {
    const a = admin();
    expect(await adicionarCelularAoAcessoNoServidor(sessao('loja-a', 'gerente'), a, 'gerente', pedido('(21) 95555-0000'), semConferir)).toEqual({ adicionado: false });
    expect(a.atualizacoes).toEqual([]);
    expect(a.auditorias).toEqual([]);
  });

  test('celular sem DDD: recusa', async () => {
    const a = admin();
    await expect(adicionarCelularAoAcessoNoServidor(sessao('loja-a', 'gerente'), a, 'gerente', pedido('96666-1234'), semConferir)).rejects.toThrow('Informe o celular com DDD.');
  });
});
