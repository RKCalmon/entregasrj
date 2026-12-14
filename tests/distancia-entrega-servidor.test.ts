import { expect, test } from 'bun:test';
import { criarCalculoDistanciaServidor } from '../src/lib/distancia-entrega.server';
import { taxaDoPedidoConvidado } from '../src/lib/pedido-convidado.server';

const LOJA = { logradouro: 'Rua da Loja', numero: '1', bairro: 'Centro', cidade: 'Rio', uf: 'RJ' };
const CLIENTE = { logradouro: 'Rua Cliente', numero: '50', bairro: 'Lapa', cidade: 'Rio', uf: 'RJ' };
const CONFIG = { ...LOJA, taxa_entrega_padrao: 6, faixa_1_km: 2, faixa_1_taxa: 4, faixa_2_km: 5, faixa_2_taxa: 9 };

const resposta = (lat: number, lon: number) => new Response(JSON.stringify([{ lat: String(lat), lon: String(lon) }]), { status: 200 });

test('servidor: Nominatim recebe o User-Agent genérico entregas-taxa/1.0 e um sinal de tempo limite', async () => {
  const pedidos: Array<{ url: string; init: any }> = [];
  const calcular = criarCalculoDistanciaServidor({
    fetch: (async (url: string, init: any) => { pedidos.push({ url, init }); return url.includes('Loja') ? resposta(-22.9, -43.2) : resposta(-22.92, -43.2); }) as any,
    cache: new Map(),
  });
  const km = await calcular(LOJA, CLIENTE);
  expect(km).toBeGreaterThan(2);
  expect(km).toBeLessThan(2.5);
  expect(pedidos.length).toBe(2);
  for (const p of pedidos) {
    expect(new Headers(p.init.headers).get('User-Agent')).toBe('entregas-taxa/1.0');
    expect(p.init.signal).toBeInstanceOf(AbortSignal);
  }
});

test('servidor: fetch que não responde estoura o tempo e a taxa cai para a padrão da loja', async () => {
  const pendurado = (async (_url: string, init: any) => new Promise((_, rejeitar) => {
    init?.signal?.addEventListener('abort', () => rejeitar(new Error('abortado')));
  })) as any;
  const calcular = criarCalculoDistanciaServidor({ fetch: pendurado, cache: new Map(), tempoLimiteMs: 30 });
  const inicio = Date.now();
  expect(await calcular(LOJA, CLIENTE)).toBeNull();
  expect(Date.now() - inicio).toBeLessThan(1000);
  expect(await taxaDoPedidoConvidado(CONFIG, CLIENTE, calcular)).toBe(6);
});

test('servidor: a etapa da taxa tem um teto total; estourado, taxa padrão', async () => {
  const nunca = () => new Promise<number | null>(() => {});
  const inicio = Date.now();
  expect(await taxaDoPedidoConvidado(CONFIG, CLIENTE, nunca, 50)).toBe(6);
  expect(Date.now() - inicio).toBeLessThan(1000);
});

test('servidor: um fetch pendurado (que ignora o cancelamento) não trava a próxima chamada', async () => {
  let n = 0;
  const fetchMisto = (async (url: string) => {
    n++;
    if (url.includes('Pendurada')) return new Promise(() => {}); // nunca responde, nem com abort
    return resposta(-22.9, -43.2);
  }) as any;
  const cache = new Map();
  const calcular = criarCalculoDistanciaServidor({ fetch: fetchMisto, cache, tempoLimiteMs: 5000 });
  void calcular(LOJA, { ...CLIENTE, logradouro: 'Rua Pendurada' });
  const inicio = Date.now();
  expect(await calcular(LOJA, { ...CLIENTE, logradouro: 'Rua Livre' })).toBe(0);
  expect(Date.now() - inicio).toBeLessThan(500);
});

test('servidor: no máximo uma nova tentativa por endereço, sem cair para bairro ou cidade; cache limitado', async () => {
  const urls: string[] = [];
  const calcular = criarCalculoDistanciaServidor({
    fetch: (async (url: string) => { urls.push(decodeURIComponent(url)); return new Response('[]', { status: 200 }); }) as any,
    cache: new Map(),
  });
  expect(await calcular(LOJA, CLIENTE)).toBeNull();
  expect(urls.length).toBeLessThanOrEqual(2);
  expect(urls.every((u) => u.includes('Rua da Loja'))).toBe(true);

  const cache = new Map();
  const comCache = criarCalculoDistanciaServidor({ fetch: (async () => resposta(-22.9, -43.2)) as any, cache, maxCache: 3 });
  for (let i = 0; i < 5; i++) await comCache(LOJA, { ...CLIENTE, numero: String(i) });
  expect(cache.size).toBeLessThanOrEqual(3);
});
