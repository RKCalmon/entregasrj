import { chaveEndereco, formatarEndereco, haversineKm, type Coord, type Endereco } from './distancia-entrega';

/**
 * Distância para a taxa calculada NO SERVIDOR (pedido pelo link, R24). Diferente da versão do
 * navegador (distancia-entrega.ts, com fila e tentativas por bairro e cidade):
 * - User-Agent genérico "entregas-taxa/1.0" (a política do Nominatim pede um identificador;
 *   nenhum dado pessoal, e-mail ou endereço do projeto vai nele);
 * - tempo limite por requisição (AbortSignal e um cronômetro próprio, para fetch que ignora o
 *   cancelamento);
 * - sem fila nem cronômetros de espera no módulo: cada chamada é independente, uma requisição
 *   pendurada nunca trava outra;
 * - só o endereço completo, uma tentativa e no máximo uma nova tentativa em caso de erro (sem
 *   cair para o bairro ou a cidade, que aproximam o ponto da loja e baixam a taxa);
 * - cache pequeno e limitado (LRU) só de resultados encontrados.
 */
export const USER_AGENT_SERVIDOR = 'entregas-taxa/1.0';

type Opcoes = {
  fetch?: typeof fetch;
  tempoLimiteMs?: number;
  cache?: Map<string, Coord>;
  maxCache?: number;
};

const cacheServidor = new Map<string, Coord>();

function lembrar(cache: Map<string, Coord>, chave: string, c: Coord, max: number) {
  cache.delete(chave);
  cache.set(chave, c);
  while (cache.size > max) cache.delete(cache.keys().next().value as string);
}

export function criarCalculoDistanciaServidor(opcoes: Opcoes = {}) {
  const buscar = opcoes.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const tempoLimiteMs = opcoes.tempoLimiteMs ?? 3500;
  const cache = opcoes.cache ?? cacheServidor;
  const maxCache = opcoes.maxCache ?? 200;

  async function umaBusca(q: string): Promise<Coord | null | 'erro'> {
    let cronometro: ReturnType<typeof setTimeout> | undefined;
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
      const resposta = await Promise.race([
        buscar(url, {
          headers: { Accept: 'application/json', 'User-Agent': USER_AGENT_SERVIDOR },
          signal: AbortSignal.timeout(tempoLimiteMs),
        }),
        new Promise<never>((_, rejeitar) => { cronometro = setTimeout(() => rejeitar(new Error('tempo')), tempoLimiteMs); }),
      ]);
      if (!resposta.ok) return 'erro';
      const arr = (await resposta.json()) as Array<{ lat: string; lon: string }>;
      if (!Array.isArray(arr) || arr.length === 0) return null;
      const c = { lat: parseFloat(arr[0].lat), lon: parseFloat(arr[0].lon) };
      return Number.isFinite(c.lat) && Number.isFinite(c.lon) ? c : null;
    } catch {
      return 'erro';
    } finally {
      if (cronometro) clearTimeout(cronometro);
    }
  }

  async function coordenada(e: Endereco): Promise<Coord | null> {
    if (!e?.logradouro) return null;
    const chave = chaveEndereco(e);
    const salvo = cache.get(chave);
    if (salvo) { lembrar(cache, chave, salvo, maxCache); return salvo; }
    const q = formatarEndereco(e);
    let r = await umaBusca(q);
    if (r === 'erro') r = await umaBusca(q);
    if (!r || r === 'erro') return null;
    lembrar(cache, chave, r, maxCache);
    return r;
  }

  return async function calcularDistanciaKmServidor(origem: Endereco, destino: Endereco): Promise<number | null> {
    if (!origem?.logradouro || !destino?.logradouro) return null;
    if (chaveEndereco(origem) === chaveEndereco(destino)) return 0;
    const a = await coordenada(origem);
    if (!a) return null;
    const b = await coordenada(destino);
    if (!b) return null;
    return haversineKm(a, b);
  };
}

/** Cálculo padrão do servidor (cache compartilhado limitado a 200 endereços). */
export const calcularDistanciaKmServidor = criarCalculoDistanciaServidor();
