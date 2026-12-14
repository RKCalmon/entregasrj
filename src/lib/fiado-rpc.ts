import { supabase } from "@/integrations/supabase/client";

/** Formas aceitas no pagamento de fiado (0061). */
export type FormaPagamentoFiado = "dinheiro" | "pix" | "debito" | "credito";

export type PagamentoFiado = { lancamento_id: string; saldo_depois: number; repetido: boolean };

/**
 * Pagamento de fiado pela função do banco (0061): exige a forma e o caixa aberto, e a chave
 * (gerada pela tela ao abrir o formulário) faz o clique duplo gravar uma vez só; a repetição
 * devolve o mesmo lançamento com repetido = true. Lança Error(mensagem do banco).
 */
export async function registrarPagamentoFiado(p: {
  clienteId: string;
  valor: number;
  forma: FormaPagamentoFiado;
  chave: string;
  descricao?: string;
}): Promise<PagamentoFiado> {
  // TODO: remover quando o Lovable regerar types.ts
  const rpc = supabase as unknown as {
    rpc: (
      fn: "registrar_pagamento_fiado",
      args: { _cliente_id: string; _valor: number; _forma_pagamento: string; _chave: string; _descricao: string | null },
    ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  const { data, error } = await rpc.rpc("registrar_pagamento_fiado", {
    _cliente_id: p.clienteId,
    _valor: p.valor,
    _forma_pagamento: p.forma,
    _chave: p.chave,
    _descricao: p.descricao?.trim() || null,
  });
  if (error) throw new Error(error.message);
  const r = (data ?? {}) as Record<string, unknown>;
  return { lancamento_id: String(r.lancamento_id), saldo_depois: Number(r.saldo_depois ?? 0), repetido: r.repetido === true };
}
