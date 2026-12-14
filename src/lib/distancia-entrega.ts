// Utilitário para verificar se um endereço de entrega está dentro do raio permitido.
// Usa OpenStreetMap Nominatim (gratuito, sem chave) para geocodificação
// e a fórmula de Haversine para calcular a distância em km.

export interface Endereco {
  cep?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  uf?: string | null;
}

export function formatarEndereco(e: Endereco): string {
  const partes = [
    [e.logradouro, e.numero].filter(Boolean).join(", "),
    e.bairro,
    e.cidade,
    e.uf,
    e.cep,
    "Brasil",
  ].filter(Boolean);
  return partes.join(", ");
}

export interface Coord { lat: number; lon: number }

export async function geocode(endereco: string): Promise<Coord | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(endereco)}`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const arr = (await res.json()) as Array<{ lat: string; lon: string }>;
    if (!arr || arr.length === 0) return null;
    return { lat: parseFloat(arr[0].lat), lon: parseFloat(arr[0].lon) };
  } catch {
    return null;
  }
}

/** Geocodifica um endereço estruturado, aceitando correspondências aproximadas.
 *  Ruas que não estão no OpenStreetMap (bairros pequenos, endereços incompletos)
 *  caem para o bairro e depois para a cidade, para que a distância ainda apareça. */
export async function geocodeEndereco(e: Endereco): Promise<Coord | null> {
  if (!e?.logradouro && !e?.cep) return null;
  const tentativas = [
    formatarEndereco(e),
    [e.bairro, e.cidade, e.uf, "Brasil"].filter(Boolean).join(", "),
    [e.cidade, e.uf, "Brasil"].filter(Boolean).join(", "),
  ].filter((t) => t && t.replace(/,?\s*Brasil$/, "").trim());

  for (let i = 0; i < tentativas.length; i++) {
    if (i > 0) await esperar(1100); // Nominatim aceita no máximo 1 requisição por segundo
    const c = await geocode(tentativas[i]);
    if (c) return c;
  }
  return null;
}

function esperar(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Pede a localização atual do navegador (usada no cadastro pelo site). */
export function obterLocalizacaoAtual(): Promise<Coord | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

/** Converte coordenadas em um endereço aproximado (Nominatim reverse). */
export async function reverseGeocode(c: Coord): Promise<{
  cep: string; logradouro: string; bairro: string; cidade: string; uf: string;
} | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${c.lat}&lon=${c.lon}&addressdetails=1`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const j = (await res.json()) as any;
    const a = j?.address ?? {};
    return {
      cep: String(a.postcode ?? "").replace(/\D/g, ""),
      logradouro: a.road ?? a.pedestrian ?? a.footway ?? "",
      bairro: a.suburb ?? a.neighbourhood ?? a.city_district ?? "",
      cidade: a.city ?? a.town ?? a.village ?? a.municipality ?? "",
      uf: (a["ISO3166-2-lvl4"] ?? "").split("-")[1] ?? "",
    };
  } catch {
    return null;
  }
}

export function haversineKm(a: Coord, b: Coord): number {
  const R = 6371;
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}


/**
 * Retorna a distância em km entre os dois endereços, ou null se não foi
 * possível geocodificar um deles.
 */
const cacheCoord = new Map<string, Coord | null>();
let filaGeocode: Promise<unknown> = Promise.resolve();

export function chaveEndereco(e: Endereco): string {
  return formatarEndereco(e).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Geocodifica em fila (o Nominatim recusa requisições simultâneas) e guarda o resultado. */
export async function geocodeComCache(e: Endereco): Promise<Coord | null> {
  const k = chaveEndereco(e);
  if (cacheCoord.get(k)) return cacheCoord.get(k)!;
  const tarefa = filaGeocode.then(async () => {
    for (let t = 0; t < 2; t++) {
      if (t > 0) await esperar(1500);
      const c = await geocodeEndereco(e);
      if (c) return c;
    }
    return null;
  });
  filaGeocode = tarefa.then(() => esperar(1100), () => esperar(1100));
  const c = await tarefa;
  if (c) cacheCoord.set(k, c);
  return c;
}

/**
 * Retorna a distância em km entre os dois endereços, ou null se não foi
 * possível geocodificar um deles.
 */
export async function calcularDistanciaKm(
  origem: Endereco,
  destino: Endereco,
): Promise<number | null> {
  if (!origem?.logradouro || !destino?.logradouro) return null;
  if (chaveEndereco(origem) === chaveEndereco(destino)) return 0;
  const a = await geocodeComCache(origem);
  if (!a) return null;
  const b = await geocodeComCache(destino);
  if (!b) return null;
  return haversineKm(a, b);
}
