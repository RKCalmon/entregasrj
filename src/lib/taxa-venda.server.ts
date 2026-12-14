import { calcularDistanciaKmServidor } from "./distancia-entrega.server";
import { taxaDoPedidoConvidado, type CalculoDistancia, type EnderecoPedido } from "./pedido.server";
import type { ConfigTaxaEndereco } from "./taxa-entrega-endereco";

/**
 * Taxa da entrega lançada pela equipe, pela mesma regra do pedido do app (R24,
 * taxaDoPedidoConvidado). calculada = true só quando a distância foi medida e a faixa decidiu
 * a taxa; aí uma taxa menor conta como desconto (Task 4). Sem geocodificação, a taxa padrão da
 * loja é só sugerida (calculada = false), sem a maior faixa como alternativa (spec, decisão 7).
 * Fora da área: lança MSG_FORA_DA_AREA.
 */
export async function taxaDaVendaEntrega(config: ConfigTaxaEndereco, endereco: EnderecoPedido,
  calcular: CalculoDistancia = calcularDistanciaKmServidor): Promise<{ taxa: number; calculada: boolean }> {
  let medida = false;
  const medindo: CalculoDistancia = async (origem, destino) => {
    const km = await calcular(origem, destino);
    medida = km !== null && Number.isFinite(km) && km >= 0;
    return km;
  };
  const taxa = await taxaDoPedidoConvidado(config, endereco, medindo);
  if (medida) return { taxa: Math.round(taxa * 100) / 100, calculada: true };
  return { taxa: Math.round(Number(config.taxa_entrega_padrao ?? 0) * 100) / 100, calculada: false };
}
