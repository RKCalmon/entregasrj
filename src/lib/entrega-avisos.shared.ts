import { z } from 'zod';

export const avisoEntregaSchema = z.object({ entregaId: z.string().uuid(), geracao: z.string().uuid() }).strict();
export const STATUS_AGUARDANDO_ENTREGA = ['pendente', 'recebido', 'preparando'];
export function aguardaAceite(entrega: { aceite: string | null; status: string; entregador_id: string | null }, entregadorId: string) {
  return entrega.aceite === 'pendente' && entrega.entregador_id === entregadorId && STATUS_AGUARDANDO_ENTREGA.includes(entrega.status);
}
export const INTERVALO_AVISO_MS = 30_000;
