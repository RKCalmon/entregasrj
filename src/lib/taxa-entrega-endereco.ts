import { calcularDistanciaKm, type Endereco } from "./distancia-entrega";
import { avaliarTaxaEntrega, type AvaliacaoEntrega, type FaixaEntrega } from "./taxa-entrega";

export interface ConfigTaxaEndereco extends Endereco {
  taxa_entrega_padrao?: number | null;
  distancia_maxima_km?: number | null;
  faixa_1_km?: number | null;
  faixa_1_taxa?: number | null;
  faixa_2_km?: number | null;
  faixa_2_taxa?: number | null;
  faixa_3_km?: number | null;
  faixa_3_taxa?: number | null;
}

export async function avaliarTaxaDoEndereco(
  config: ConfigTaxaEndereco,
  endereco: Endereco,
  calcular = calcularDistanciaKm,
): Promise<AvaliacaoEntrega> {
  if (!endereco.logradouro) return { status: "indisponivel", taxa: null, fora: false };
  const faixas: FaixaEntrega[] = [
    { km: Number(config.faixa_1_km ?? 0), taxa: Number(config.faixa_1_taxa ?? 0) },
    { km: Number(config.faixa_2_km ?? 0), taxa: Number(config.faixa_2_taxa ?? 0) },
    { km: Number(config.faixa_3_km ?? 0), taxa: Number(config.faixa_3_taxa ?? 0) },
  ];
  const limite = Number(config.distancia_maxima_km ?? 0);
  const distancia = faixas.some(f => f.km > 0) || limite > 0
    ? await calcular(config, endereco) : null;
  return avaliarTaxaEntrega(distancia, faixas, Number(config.taxa_entrega_padrao ?? 0), limite);
}