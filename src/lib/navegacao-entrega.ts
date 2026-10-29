export type DestinoEntrega = {
  logradouro?: string | null;
  numero?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  uf?: string | null;
  cep?: string | null;
};

export function enderecoNavegacao(destino: DestinoEntrega): string {
  // Complemento/referência são instruções ao entregador, não parte da busca viária.
  if (!destino.logradouro?.trim()) return "";
  return [destino.logradouro, destino.numero, destino.bairro, destino.cidade, destino.uf, destino.cep, "Brasil"]
    .map(parte => parte?.trim()).filter(Boolean).join(", ");
}

export function linkNavegacao(app: "google" | "waze", destino: DestinoEntrega): string | null {
  const endereco = enderecoNavegacao(destino);
  if (!endereco) return null;
  if (app === "waze") {
    const params = new URLSearchParams({ q: endereco, navigate: "yes" });
    return `https://www.waze.com/ul?${params}`;
  }
  const params = new URLSearchParams({ api: "1", destination: endereco, travelmode: "driving", dir_action: "navigate" });
  return `https://www.google.com/maps/dir/?${params}`;
}