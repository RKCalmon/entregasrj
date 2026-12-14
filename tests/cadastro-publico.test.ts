import { describe, expect, test } from 'bun:test';
import { MSG_CADASTRO_EXISTENTE, conferirCadastroPublicoNovo } from '../src/lib/cadastro-publico.server';

/**
 * I3 (revisão final): o cadastro público responde "já existe?" por telefone e por CPF. Fica
 * atrás do mesmo limite das buscas públicas (10/min por IP, 5/min por celular ou CPF) e com
 * uma mensagem única, que não diz qual dos dois já existe.
 */

const LOJA = 'loja-1';

function admin(opcoes: { telefoneExiste?: boolean; cpfExiste?: boolean; limiteEstourado?: string } = {}) {
  const rpcs: Array<{ fn: string; args: any }> = [];
  const leituras: string[] = [];
  return {
    rpcs,
    leituras,
    rpc: async (fn: string, args: any) => {
      rpcs.push({ fn, args });
      if (fn === 'consumir_limite') return { data: args._chave !== opcoes.limiteEstourado, error: null };
      if (fn === 'cliente_telefone_cadastrado') return { data: opcoes.telefoneExiste === true, error: null };
      return { data: null, error: null };
    },
    from(table: string) {
      leituras.push(table);
      const chain: any = {
        select: () => chain, eq: () => chain,
        maybeSingle: async () => ({ data: table === 'clientes' && opcoes.cpfExiste ? { id: 'c1' } : null, error: null }),
      };
      return chain;
    },
  };
}

const h = new Headers({ 'cf-connecting-ip': '203.0.113.9' });

test('I3: o cadastro conta no limite por IP e por celular antes de consultar o telefone', async () => {
  const a = admin();
  await conferirCadastroPublicoNovo(a, h, { depositoId: LOJA, cpf: '', telefone: '21988875050', celular: '21988875050' });
  expect(a.rpcs.slice(0, 2)).toEqual([
    { fn: 'consumir_limite', args: { _chave: 'ip:203.0.113.9:cadastro', _max: 10, _janela_seg: 60 } },
    { fn: 'consumir_limite', args: { _chave: 'cel:21988875050:cadastro', _max: 5, _janela_seg: 60 } },
  ]);
  expect(a.rpcs[2]).toEqual({ fn: 'cliente_telefone_cadastrado', args: { _deposito: LOJA, _telefone: '21988875050' } });
});

test('I3: sem celular (só CPF), o limite por alvo usa o CPF', async () => {
  const a = admin();
  await conferirCadastroPublicoNovo(a, h, { depositoId: LOJA, cpf: '12345678901', telefone: '', celular: '' });
  expect(a.rpcs.map((r) => r.args._chave).filter(Boolean)).toEqual(['ip:203.0.113.9:cadastro', 'cel:12345678901:cadastro']);
});

test('I3: limite estourado: "Muitas tentativas" e nenhuma consulta de existência', async () => {
  const a = admin({ limiteEstourado: 'cel:21988875050:cadastro', telefoneExiste: true });
  await expect(conferirCadastroPublicoNovo(a, h, { depositoId: LOJA, cpf: '12345678901', telefone: '21988875050', celular: '21988875050' }))
    .rejects.toThrow('Muitas tentativas. Aguarde um minuto e tente de novo.');
  expect(a.rpcs.some((r) => r.fn === 'cliente_telefone_cadastrado')).toBe(false);
  expect(a.leituras).toEqual([]);
});

test('I3: telefone ou CPF já cadastrado dão a mesma mensagem', async () => {
  expect(MSG_CADASTRO_EXISTENTE).toBe('Este telefone ou CPF já está cadastrado neste estabelecimento. Utilize o cadastro existente.');
  await expect(conferirCadastroPublicoNovo(admin({ telefoneExiste: true }), h, { depositoId: LOJA, cpf: '12345678901', telefone: '21988875050', celular: '21988875050' }))
    .rejects.toThrow(MSG_CADASTRO_EXISTENTE);
  await expect(conferirCadastroPublicoNovo(admin({ cpfExiste: true }), h, { depositoId: LOJA, cpf: '12345678901', telefone: '21988875050', celular: '21988875050' }))
    .rejects.toThrow(MSG_CADASTRO_EXISTENTE);
  // Nada existente: passa.
  expect(await conferirCadastroPublicoNovo(admin(), h, { depositoId: LOJA, cpf: '12345678901', telefone: '21988875050', celular: '21988875050' })).toBeUndefined();
});

// ---- D1 (decisões do Ryan): CPF sozinho nunca reaproveita a conta; CPF mais celular, sim ----
import { MSG_ACESSO_EXISTENTE, cadastrarClientePublicoNoServidor } from '../src/lib/cadastro-publico.server';

const VITIMA = 'conta-vitima';
const CPF = '12345678901';

/** Banco e Auth em memória para o corpo do cadastro público. */
function banco(inicial: Record<string, any[]>) {
  const tabelas: Record<string, any[]> = { depositos: [{ id: LOJA, slug: 'loja', ativo: true }], empresa_config: [], ...inicial };
  const gravacoes: Array<{ tabela: string; op: string; dados: any }> = [];
  const criadas: string[] = [];
  const fake = {
    tabelas, gravacoes, criadas,
    rpc: async (fn: string) => ({ data: fn === 'consumir_limite' ? true : false, error: null }),
    auth: { admin: {
      createUser: async ({ email, app_metadata }: { email: string; app_metadata?: any }) => {
        if ((tabelas.auth ?? []).some((u) => u.email === email)) return { data: { user: null }, error: { message: 'User already registered' } };
        const id = `nova-${criadas.length + 1}`;
        criadas.push(id);
        (tabelas.auth ??= []).push({ id, email, app_metadata: app_metadata ?? {} });
        (tabelas.profiles ??= []).push({ id, email, cpf: null });
        return { data: { user: { id } }, error: null };
      },
      listUsers: async () => ({ data: { users: tabelas.auth ?? [] }, error: null }),
      getUserById: async (id: string) => {
        const user = (tabelas.auth ?? []).find((u) => u.id === id);
        return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'não achada' } };
      },
      deleteUser: async () => ({ error: null }),
    } },
    from(tabela: string) {
      tabelas[tabela] ??= [];
      const filtros: Array<(r: any) => boolean> = [];
      let op = 'select'; let dados: any = null;
      const linhas = () => tabelas[tabela].filter((r) => filtros.every((f) => f(r)));
      const executar = () => {
        if (op === 'select') return { data: linhas(), error: null };
        gravacoes.push({ tabela, op, dados });
        if (op === 'insert') { const linha = { id: `${tabela}-${tabelas[tabela].length + 1}`, ...dados }; tabelas[tabela].push(linha); return { data: [linha], error: null }; }
        if (op === 'update') { const alvo = linhas(); for (const r of alvo) Object.assign(r, dados); return { data: alvo, error: null }; }
        return { data: null, error: null };
      };
      const chain: any = {
        select: () => chain,
        insert: (v: any) => { op = 'insert'; dados = v; return chain; },
        update: (v: any) => { op = 'update'; dados = v; return chain; },
        upsert: (v: any) => { op = 'upsert'; dados = v; return chain; },
        eq: (k: string, v: unknown) => { filtros.push((r) => r[k] === v); return chain; },
        is: (k: string, v: unknown) => { filtros.push((r) => (r[k] ?? null) === v); return chain; },
        maybeSingle: async () => { const r = executar(); return { data: r.data?.[0] ?? null, error: r.error }; },
        single: async () => { const r = executar(); return { data: r.data?.[0] ?? null, error: r.data?.length ? null : { message: 'nenhuma' } }; },
        then: (ok: any, erro: any) => Promise.resolve(executar()).then(ok, erro),
      };
      return chain;
    },
  };
  return fake;
}

/**
 * A vítima: conta pelo CPF, celular 21999990000 em app_metadata.telefones (gravado pelo
 * servidor) e um cadastro numa outra loja ligado a ela.
 */
function comVitima() {
  return banco({
    auth: [{ id: VITIMA, email: `${CPF}@gestao.local`, app_metadata: { telefones: ['21999990000'] } }],
    profiles: [{ id: VITIMA, email: `${CPF}@gestao.local`, cpf: CPF }],
    clientes: [{ id: 'da-vitima', deposito_id: 'outra-loja', cpf: CPF, telefone: '21999990000', whatsapp: null, portal_usuario_id: VITIMA }],
    funcionarios: [],
  });
}

const dados = (telefone: string) => ({ nome: 'Fulano de Tal', senha: 'senha-de-teste', cpf: CPF, telefone, deposito_slug: 'loja' });

describe('D1: cadastro público com o CPF de uma conta que já existe', () => {
  test('estranho com o CPF da vítima e outro celular: recusado, sem cadastro nem vínculo gravado', async () => {
    expect(MSG_ACESSO_EXISTENTE).toBe('Já existe um acesso com este CPF ou telefone. Entre com a sua senha ou fale com o estabelecimento.');
    const b = comVitima();
    await expect(cadastrarClientePublicoNoServidor(b, h, dados('21977776666'))).rejects.toThrow(MSG_ACESSO_EXISTENTE);
    expect(b.gravacoes).toEqual([]);
    expect(b.criadas).toEqual([]);
    expect(b.tabelas.clientes.map((c) => c.id)).toEqual(['da-vitima']);
  });

  test('a própria pessoa (mesmo CPF e mesmo celular, só dígitos): reaproveita a conta', async () => {
    const b = comVitima();
    const r = await cadastrarClientePublicoNoServidor(b, h, dados('(21) 99999-0000'));
    expect(r.novaConta).toBe(false);
    expect(b.criadas).toEqual([]);
    const novo = b.tabelas.clientes.find((c) => c.deposito_id === LOJA);
    expect(novo?.portal_usuario_id).toBe(VITIMA);
  });

  test('conta só no Auth (perfil sem CPF) e celular diferente: recusado antes de gravar o CPF no perfil', async () => {
    const b = comVitima();
    b.tabelas.profiles[0].cpf = null;
    await expect(cadastrarClientePublicoNoServidor(b, h, dados('21977776666'))).rejects.toThrow(MSG_ACESSO_EXISTENTE);
    expect(b.gravacoes).toEqual([]);
    expect(b.tabelas.profiles[0].cpf).toBeNull();
  });

  test('CPF sem conta nenhuma: cria a conta nova, como antes', async () => {
    const b = banco({ clientes: [], funcionarios: [] });
    const r = await cadastrarClientePublicoNoServidor(b, h, dados('21977776666'));
    expect(r.novaConta).toBe(true);
    expect(b.criadas).toEqual(['nova-1']);
  });

  test('I1: conta nova grava os celulares digitados em app_metadata.telefones (só dígitos)', async () => {
    const b = banco({ clientes: [], funcionarios: [] });
    await cadastrarClientePublicoNoServidor(b, h, { ...dados('(21) 97777-6666'), whatsapp: '21955554444' });
    expect(b.tabelas.auth[0].app_metadata).toEqual({ telefones: ['21977776666', '21955554444'] });
  });

  test('I1: celular só no cadastro já ligado (editável), fora de app_metadata, não prova a identidade', async () => {
    const b = comVitima();
    b.tabelas.auth[0].app_metadata = {};
    await expect(cadastrarClientePublicoNoServidor(b, h, dados('21999990000'))).rejects.toThrow(MSG_ACESSO_EXISTENTE);
    expect(b.gravacoes).toEqual([]);
  });
});
