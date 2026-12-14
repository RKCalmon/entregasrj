/**
 * D2: confirmação de taxa do pedido (visitante pelo link e cliente logado). Quando o servidor
 * recusa porque a taxa calculada não é a que o cliente viu (R27, { ok:false, taxaMudou }), a
 * tela mostra um diálogo com a taxa antiga → nova e o total novo. "Confirmar e enviar" reenvia
 * com taxa_esperada = a taxa nova; "Voltar" fecha sem enviar.
 */
export type TaxaMudou = {
  /** Taxa que a tela mostrou e mandou (nula se o navegador não conseguiu calcular). */
  anterior: number | null;
  /** Taxa calculada pelo servidor. */
  nova: number;
  /** Total com a taxa nova, calculado pelo servidor. */
  total: number;
};

export type DialogoTaxaMudou = {
  titulo: string;
  taxaAnterior: string;
  taxaNova: string;
  total: string;
  confirmar: string;
  voltar: string;
  /** taxa_esperada do reenvio. */
  taxaParaReenvio: number;
};

export function dialogoTaxaMudou(t: TaxaMudou, fmt: (n: number) => string): DialogoTaxaMudou {
  return {
    titulo: "A taxa de entrega mudou",
    taxaAnterior: t.anterior === null ? "não calculada" : fmt(t.anterior),
    taxaNova: fmt(t.nova),
    total: fmt(t.total),
    confirmar: "Confirmar e enviar",
    voltar: "Voltar",
    taxaParaReenvio: t.nova,
  };
}

/** Recusa do servidor para endereço fora da área: a tela abre o diálogo "Fora da área". */
export const MSG_FORA_DA_AREA = "Seu endereço está fora da área de entrega.";

/**
 * Trava contra envio duplo do pedido. Depois de cada envio ela só solta passado `espera` ms
 * (soltarDepois), para segurar o clique repetido. "Confirmar e enviar" solta na hora
 * (soltarAgora) e cancela esse atraso pendente: senão ele soltaria a trava no meio do reenvio.
 */
export function criarTravaDeEnvio(espera = 1500) {
  let presa = false;
  let atraso: ReturnType<typeof setTimeout> | null = null;
  const cancelar = () => { if (atraso) { clearTimeout(atraso); atraso = null; } };
  return {
    tentar(): boolean {
      if (presa) return false;
      presa = true;
      return true;
    },
    soltarDepois(): void {
      cancelar();
      atraso = setTimeout(() => { atraso = null; presa = false; }, espera);
    },
    soltarAgora(): void {
      cancelar();
      presa = false;
    },
  };
}
