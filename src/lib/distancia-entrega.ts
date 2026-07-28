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

function formatarEndereco(e: Endereco): string {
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

async function geocode(endereco: string): Promise<{ lat: number; lon: number } | null> {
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

function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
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
export async function calcularDistanciaKm(
  origem: Endereco,
  destino: Endereco,
): Promise<number | null> {
  if (!origem?.logradouro || !destino?.logradouro) return null;
  const [a, b] = await Promise.all([
    geocode(formatarEndereco(origem)),
    geocode(formatarEndereco(destino)),
  ]);
  if (!a || !b) return null;
  return haversineKm(a, b);
}
