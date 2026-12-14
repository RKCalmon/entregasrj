import { expect, test } from 'bun:test';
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
