import { expect, test } from 'bun:test';
import { clienteDoCelular, enderecoSalvoDoCliente, identificacaoDoCelular } from '../src/lib/pedido-convidado.server';

const LOJA = 'loja';
const E1 = '11111111-1111-4111-8111-111111111111';
const E_OUTRO = '22222222-2222-4222-8222-222222222222';

function adminDePedido() {
  const t: Record<string, any[]> = {
    clientes: [
      { id: 'c-zap', deposito_id: LOJA, ativo: true, nome: 'Outra Pessoa', telefone: '21900000000', whatsapp: '21988875050', created_at: '2020-01-01',
        cep: '1', logradouro: 'Rua Z, 9', numero: '9', complemento: 'casa', bairro: 'Zona', cidade: 'C', uf: 'RJ', ponto_referencia: 'p', pode_pedir_app: true },
      { id: 'c1', deposito_id: LOJA, ativo: true, nome: 'Déborah Calmon', telefone: '21988875050', whatsapp: null, created_at: '2021-01-01',
        cep: '20000000', logradouro: 'Rua A', numero: '12', complemento: 'apto 3', bairro: 'Centro', cidade: 'Rio', uf: 'RJ', ponto_referencia: 'praça', pode_pedir_app: true },
    ],
    cliente_enderecos: [
      { id: E1, cliente_id: 'c1', deposito_id: LOJA, rotulo: 'Trabalho', cep: '2', logradouro: 'Av. B, 100', numero: '100', complemento: 'sala 1', bairro: 'Lapa', cidade: 'Rio', uf: 'RJ', ponto_referencia: null, created_at: '2022-01-01' },
      { id: E_OUTRO, cliente_id: 'c-outro', deposito_id: LOJA, rotulo: null, cep: '3', logradouro: 'Rua X', numero: '1', complemento: null, bairro: 'Y', cidade: 'Rio', uf: 'RJ', ponto_referencia: null, created_at: '2022-01-01' },
    ],
  };
  return {
    from(table: string) {
      const filtros: Array<(r: any) => boolean> = [];
      const linhas = () => (t[table] ?? []).filter((r) => filtros.every((f) => f(r)));
      const chain: any = {
        select: () => chain, order: () => chain,
        eq: (k: string, v: unknown) => { filtros.push((r) => r[k] === v); return chain; },
        in: (k: string, vs: unknown[]) => { filtros.push((r) => vs.includes(r[k])); return chain; },
        or: (expr: string) => {
          const valores = [...expr.matchAll(/(\w+)\.eq\.(\d+)/g)].map((m) => [m[1], m[2]]);
          filtros.push((r) => valores.some(([k, v]) => r[k] === v));
          return chain;
        },
        maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
        then: (done: any) => Promise.resolve({ data: linhas(), error: null }).then(done),
      };
      return chain;
    },
  };
}

test('cliente do celular: o cadastro cujo telefone é o celular vem antes do que só tem o whatsapp', async () => {
  expect((await clienteDoCelular(adminDePedido(), LOJA, '21988875050'))?.id).toBe('c1');
  expect(await clienteDoCelular(adminDePedido(), LOJA, '21911112222')).toBeNull();
});

test('identificação pelo celular: só o primeiro nome e endereços resumidos com identificador opaco', async () => {
  const res = await identificacaoDoCelular(adminDePedido(), LOJA, '21988875050');
  expect(res).toEqual({
    encontrado: true,
    nome: 'Déborah',
    enderecos: [{ id: 'principal', resumo: 'Rua A · Centro' }, { id: E1, resumo: 'Av. B · Lapa' }],
  });
  const texto = JSON.stringify(res);
  for (const dado of ['Calmon', '12', 'apto', 'sala', '20000000', 'praça', 'c1']) expect(texto).not.toContain(dado);
  expect(await identificacaoDoCelular(adminDePedido(), LOJA, '21911112222')).toEqual({ encontrado: false });
});

test('endereço salvo é completado no servidor só se for do cliente daquele celular naquela loja', async () => {
  const admin = adminDePedido();
  const cliente = await clienteDoCelular(admin, LOJA, '21988875050');
  expect(await enderecoSalvoDoCliente(admin, LOJA, cliente, E1)).toEqual({
    cep: '2', logradouro: 'Av. B, 100', numero: '100', complemento: 'sala 1', bairro: 'Lapa', cidade: 'Rio', uf: 'RJ', ponto_referencia: null,
  });
  expect(await enderecoSalvoDoCliente(admin, LOJA, cliente, 'principal')).toEqual({
    cep: '20000000', logradouro: 'Rua A', numero: '12', complemento: 'apto 3', bairro: 'Centro', cidade: 'Rio', uf: 'RJ', ponto_referencia: 'praça',
  });
  await expect(enderecoSalvoDoCliente(admin, LOJA, cliente, E_OUTRO)).rejects.toThrow('Você não tem permissão para isso.');
  await expect(enderecoSalvoDoCliente(admin, 'outra-loja', cliente, E1)).rejects.toThrow('Você não tem permissão para isso.');
  await expect(enderecoSalvoDoCliente(admin, LOJA, { ...cliente, logradouro: null }, 'principal')).rejects.toThrow('Você não tem permissão para isso.');
  await expect(enderecoSalvoDoCliente(admin, LOJA, cliente, 'nao-e-uuid')).rejects.toThrow('Você não tem permissão para isso.');
});
