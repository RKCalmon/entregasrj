import { useEffect, useState } from "react";
import {
  geocodeEndereco,
  haversineKm,
  obterLocalizacaoAtual,
  type Coord,
  type Endereco,
} from "@/lib/distancia-entrega";

export interface DepositoComEndereco {
  id: string;
  endereco?: Endereco | null;
}

/**
 * Calcula a distância (km) entre o endereço do cliente e cada estabelecimento.
 * Se o cliente ainda não tem endereço cadastrado (cadastro direto pelo site),
 * usa a geolocalização atual do navegador como origem.
 */
export function useDistanciasDepositos(
  depositos: DepositoComEndereco[],
  enderecoCliente?: Endereco | null,
) {
  const [distancias, setDistancias] = useState<Record<string, number | null>>({});
  const [carregando, setCarregando] = useState(false);
  const [usouGeolocalizacao, setUsouGeolocalizacao] = useState(false);

  const chave = depositos.map((d) => d.id).join(",");
  const chaveEndereco = enderecoCliente
    ? [enderecoCliente.logradouro, enderecoCliente.numero, enderecoCliente.cep, enderecoCliente.cidade]
        .filter(Boolean)
        .join("|")
    : "";

  useEffect(() => {
    let cancelado = false;
    if (!depositos.length) return;

    (async () => {
      setCarregando(true);
      let origem: Coord | null = null;
      if (chaveEndereco) origem = await geocodeEndereco(enderecoCliente!);
      if (!origem) {
        origem = await obterLocalizacaoAtual();
        if (origem && !cancelado) setUsouGeolocalizacao(true);
      }
      if (!origem || cancelado) {
        if (!cancelado) setCarregando(false);
        return;
      }

      for (const d of depositos) {
        if (cancelado) return;
        const dest = d.endereco;
        if (!dest?.logradouro && !dest?.cep) {
          setDistancias((p) => ({ ...p, [d.id]: null }));
          continue;
        }
        const c = await geocodeEndereco(dest);
        if (cancelado) return;
        setDistancias((p) => ({ ...p, [d.id]: c ? haversineKm(origem!, c) : null }));
        // Nominatim pede no máximo 1 requisição por segundo
        await new Promise((r) => setTimeout(r, 1100));
      }
      if (!cancelado) setCarregando(false);
    })();

    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, chaveEndereco]);

  return { distancias, carregando, usouGeolocalizacao };
}

export function formatarKm(km: number) {
  return `${km.toFixed(1).replace(".", ",")} km`;
}
