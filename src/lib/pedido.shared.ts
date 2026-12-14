import { z } from "zod";

/** Esquemas de entrada comuns ao pedido pelo link e ao do usuário logado. */
export const enderecoPedidoSchema = z.object({
  cep: z.string().max(12).nullable().optional(),
  logradouro: z.string().max(200).nullable().optional(),
  numero: z.string().max(30).nullable().optional(),
  complemento: z.string().max(120).nullable().optional(),
  bairro: z.string().max(120).nullable().optional(),
  cidade: z.string().max(120).nullable().optional(),
  uf: z.string().max(2).nullable().optional(),
  ponto_referencia: z.string().max(300).nullable().optional(),
});

export const itensPedidoSchema = z.array(z.object({
  produto_id: z.string().uuid(),
  quantidade: z.number().int().min(1).max(999),
  preco: z.number().min(0),
  sem_gelo: z.boolean().optional(),
  produto_principal_id: z.string().uuid().optional(),
})).min(1).max(100);

/** Endereço completo de entrega (como o servidor lê do cadastro). */
export type EnderecoCompleto = Record<
  'cep' | 'logradouro' | 'numero' | 'complemento' | 'bairro' | 'cidade' | 'uf' | 'ponto_referencia', string | null>;
export type EnderecoDoSolicitante = EnderecoCompleto & { id: string; rotulo: string | null };
/** O que a tela do pedido recebe do usuário logado (meuSolicitantePedido, R30). */
export type SolicitanteDaTela =
  | { ok: true; tipo: 'cliente' | 'funcionario'; nome: string; principal: EnderecoCompleto | null; extras: EnderecoDoSolicitante[] }
  | { ok: false; mensagem: string };
