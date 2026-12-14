import { z } from "zod";
import { MSG_SEM_PERMISSAO } from "./acesso.shared";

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

/**
 * Item do carrinho como o navegador manda. `preco` é só o que a tela mostrou (prévia): o servidor
 * precifica pelo banco (item_preco_calcular) e recusa quando é diferente. `escolhas` leva só ids e
 * quantidades; sem `modo_preco` (carrinho antigo) vale o modo cujo preço bate com o mostrado.
 */
export const itensPedidoSchema = z.array(z.object({
  produto_id: z.string().uuid(),
  quantidade: z.number().int().min(1).max(999),
  preco: z.number().min(0),
  sem_gelo: z.boolean().optional(),
  produto_principal_id: z.string().uuid().optional(),
  modo_preco: z.enum(['deposito', 'loja']).optional(),
  embalagem_id: z.string().uuid().nullable().optional(),
  escolhas: z.array(z.object({
    opcao_id: z.string().uuid(),
    quantidade: z.number().int().min(1).max(1000),
  })).max(30).optional(),
  observacao: z.string().max(140).optional(),
})).min(1).max(100);

/** Endereço completo de entrega (como o servidor lê do cadastro). */
export type EnderecoCompleto = Record<
  'cep' | 'logradouro' | 'numero' | 'complemento' | 'bairro' | 'cidade' | 'uf' | 'ponto_referencia', string | null>;
export type EnderecoDoSolicitante = EnderecoCompleto & { id: string; rotulo: string | null };
/** O que a tela do pedido recebe do usuário logado (meuSolicitantePedido, R30). */
export type SolicitanteDaTela =
  | { ok: true; tipo: 'cliente' | 'funcionario'; nome: string; principal: EnderecoCompleto | null; extras: EnderecoDoSolicitante[] }
  | { ok: false; mensagem: string };

/** A conta não tem cadastro (de cliente ou equipe) na loja do pedido. */
export const MSG_SEM_CADASTRO_NA_LOJA = 'Você ainda não tem cadastro nesta loja.';

/**
 * Mensagem que a tela do pedido mostra quando o servidor recusa quem pede: a recusa genérica
 * de permissão (sem nível nem cadastro na loja) vira "ainda não tem cadastro nesta loja".
 */
export function mensagemDoSolicitante(mensagem: string): string {
  return mensagem === MSG_SEM_PERMISSAO ? MSG_SEM_CADASTRO_NA_LOJA : mensagem;
}

/** A sincronização das lojas ou a consulta de quem pede falhou: não dá para dizer "sem cadastro". */
export const MSG_FALHA_CONFERIR_CADASTRO = 'Não foi possível conferir o seu cadastro nesta loja. Verifique a conexão e tente novamente.';

/**
 * O que a tela do pedido (logado) mostra no lugar do catálogo. Falha da sincronização
 * (sincronizarDepositosCliente) ou da consulta vem antes de qualquer recusa: com a
 * sincronização falha, o "sem cadastro" poderia ser só o vínculo que ainda não foi ligado.
 */
export function bloqueioDoPedido(e: {
  sincronizacaoFalhou: boolean;
  solicitanteFalhou: boolean;
  solicitante: SolicitanteDaTela | undefined;
}): { tipo: 'falha' | 'recusa'; mensagem: string } | null {
  if (e.sincronizacaoFalhou || e.solicitanteFalhou) return { tipo: 'falha', mensagem: MSG_FALHA_CONFERIR_CADASTRO };
  if (e.solicitante && !e.solicitante.ok) return { tipo: 'recusa', mensagem: mensagemDoSolicitante(e.solicitante.mensagem) };
  return null;
}

type ClienteDaConta = { ativo?: boolean | null; pode_pedir_app?: boolean | null };

/**
 * Qual cadastro "Meus dados" mostra, pela mesma regra de quem pede (R30, solicitanteNaLoja):
 * 1. o cadastro de cliente ligado, ativo e com permissão de app (o que o pedido usa);
 * 2. senão, o funcionário ativo ligado (o que o pedido usa);
 * 3. senão, o próprio cadastro de cliente ligado (ativo primeiro), para a pessoa ver os dados
 *    mesmo sem poder pedir; nada ligado → nulo.
 * `clientes` vem em ordem de criação, como no servidor.
 */
export function cadastroParaMeusDados<C extends ClienteDaConta, F>(
  clientes: C[],
  funcionario: F | null,
): { tipo: 'cliente'; cliente: C } | { tipo: 'funcionario'; funcionario: F } | null {
  const ativos = clientes.filter((c) => c.ativo !== false);
  const pedido = ativos.find((c) => c.pode_pedir_app !== false);
  if (pedido) return { tipo: 'cliente', cliente: pedido };
  if (funcionario) return { tipo: 'funcionario', funcionario };
  const proprio = ativos[0] ?? clientes[0];
  return proprio ? { tipo: 'cliente', cliente: proprio } : null;
}
