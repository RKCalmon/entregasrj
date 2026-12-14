import { primeiroNome, resumirEndereco } from './acesso.shared';
import { calcularDistanciaKmServidor } from './distancia-entrega.server';
import { exigirLimiteDaBusca } from './limite-consulta.server';
import {
  ID_ENDERECO_PRINCIPAL, enderecoSalvoDoCliente, gravarPedidoValidado,
  type CalculoDistancia, type EnderecoCompleto, type ItemPedido, type ResultadoPedido,
} from './pedido.server';

// As conferências e a gravação do pedido ficam em pedido.server.ts (Task 8), comuns ao pedido
// pelo link e ao do cliente logado. Reexportadas aqui para quem já importava deste arquivo.
export { ID_ENDERECO_PRINCIPAL, TETO_TAXA_MS, enderecoSalvoDoCliente, taxaDoPedidoConvidado } from './pedido.server';
export type { EnderecoCompleto } from './pedido.server';

/**
 * Pedido pelo link (sem login): o cliente é achado só pelo celular na loja do link. O
 * navegador recebe o primeiro nome e os endereços resumidos, cada um com um identificador
 * opaco; o endereço completo só é lido aqui, quando o pedido é enviado.
 */

/**
 * O cadastro ativo da loja com esse celular: o que tem o celular como telefone (único na loja)
 * vem antes do que só tem como whatsapp; entre iguais, o mais antigo.
 */
export async function clienteDoCelular(admin: any, depositoId: string, celular: string): Promise<any | null> {
  const { data, error } = await admin
    .from('clientes')
    .select('id, deposito_id, nome, telefone, whatsapp, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia, pode_pedir_app, created_at')
    .eq('deposito_id', depositoId)
    .eq('ativo', true)
    .or(`telefone.eq.${celular},whatsapp.eq.${celular}`)
    .order('created_at');
  if (error) throw new Error('Não foi possível verificar seu cadastro. Tente novamente.');
  const linhas = [...((data ?? []) as any[])];
  linhas.sort((a, b) => Number(b.telefone === celular) - Number(a.telefone === celular)
    || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
  return linhas[0] ?? null;
}

/** Primeiro nome e endereços resumidos ("rua · bairro") do cliente do celular. */
export async function identificacaoDoCelular(admin: any, depositoId: string, celular: string): Promise<
  { encontrado: false } | { encontrado: true; nome: string; enderecos: Array<{ id: string; resumo: string }> }> {
  const cliente = await clienteDoCelular(admin, depositoId, celular);
  if (!cliente) return { encontrado: false };
  const { data: extras, error } = await admin
    .from('cliente_enderecos')
    .select('id, logradouro, bairro, created_at')
    .eq('cliente_id', cliente.id)
    .eq('deposito_id', depositoId)
    .order('created_at', { ascending: false });
  if (error) throw new Error('Não foi possível verificar seu cadastro. Tente novamente.');
  const enderecos: Array<{ id: string; resumo: string }> = [];
  if (cliente.logradouro) enderecos.push({ id: ID_ENDERECO_PRINCIPAL, resumo: resumirEndereco(cliente) });
  for (const e of (extras ?? []) as any[]) {
    if (e.logradouro) enderecos.push({ id: String(e.id), resumo: resumirEndereco(e) });
  }
  return { encontrado: true, nome: primeiroNome(cliente.nome ?? ''), enderecos };
}

export async function depositoDoSlug(admin: any, slug: string): Promise<{ id: string; slug: string }> {
  const { data } = await admin
    .from('depositos').select('id, slug').eq('slug', slug).eq('ativo', true).maybeSingle();
  if (!data) throw new Error('Estabelecimento não encontrado. Confira o link recebido.');
  return data as { id: string; slug: string };
}

export type ResultadoPedidoConvidado = ResultadoPedido;

/**
 * Registra o pedido pelo link (sem login): cliente achado pelo celular na loja do link,
 * endereço salvo completado aqui (enderecoId) ou endereço novo completo, cada item (com escolhas,
 * embalagem e observação) precificado pelo banco em precificarItensPedido, o mesmo caminho do
 * pedido logado, e taxa calculada no servidor (R24). Devolve o total e a taxa cobrados, ou (R27) a recusa com a
 * taxa e o total do servidor quando a taxa que o cliente viu não é a calculada.
 */
export async function registrarPedidoConvidado(admin: any, data: {
  slug: string; celular: string; enderecoId?: string; endereco?: Partial<EnderecoCompleto>;
  itens: ItemPedido[]; forma_pagamento: 'dinheiro' | 'pix' | 'debito' | 'credito'; troco_para: number;
  /** R27: taxa que o cliente viu (nula quando o navegador não conseguiu estimar). */
  taxa_esperada?: number | null;
}, calcular: CalculoDistancia = calcularDistanciaKmServidor): Promise<ResultadoPedidoConvidado> {
  const dep = await depositoDoSlug(admin, data.slug);
  const cliente = await clienteDoCelular(admin, dep.id, data.celular);
  if (!cliente) throw new Error('Cadastro não encontrado para este celular.');
  // Endereço salvo: completado aqui, só se for do cliente deste celular nesta loja.
  const endereco: Partial<EnderecoCompleto> = data.enderecoId
    ? await enderecoSalvoDoCliente(admin, dep.id, cliente, data.enderecoId)
    : (data.endereco ?? {});
  const res = await gravarPedidoValidado(admin, {
    depositoId: dep.id, solicitante: { tipo: 'visitante', clienteId: cliente.id },
    itens: data.itens, endereco, formaPagamento: data.forma_pagamento, trocoPara: data.troco_para,
    taxaEsperada: data.taxa_esperada,
  }, calcular);
  if (!res.ok) return res;
  return { ok: true, total: res.total, taxa_entrega: res.taxa_entrega };
}

/**
 * enviarPedidoConvidado (I3): o envio pelo link também é uma busca pública por celular (o erro
 * diz se o celular tem cadastro e endereço principal, e a resposta traz a taxa) e cada envio
 * geocodifica. Conta no limite (10/min por IP, 5/min por celular) antes de qualquer consulta.
 */
export async function enviarPedidoConvidadoComLimite(admin: any, headers: Headers | undefined,
  data: Parameters<typeof registrarPedidoConvidado>[1], calcular: CalculoDistancia = calcularDistanciaKmServidor): Promise<ResultadoPedidoConvidado> {
  await exigirLimiteDaBusca(admin, headers, data.celular, 'envio');
  return registrarPedidoConvidado(admin, data, calcular);
}

/**
 * "Este telefone já está cadastrado nesta loja?" do cadastro público (verificarTelefoneCadastro).
 * É uma busca pública por celular: mesmo limite das outras (10/min por IP, 5/min por telefone).
 */
export async function verificarTelefonePublico(admin: any, headers: Headers | undefined, slug: string, telefone: string): Promise<{ cadastrado: boolean }> {
  await exigirLimiteDaBusca(admin, headers, telefone, 'telefone');
  const { data: dep, error: depError } = await admin.from('depositos').select('id').eq('slug', slug).eq('ativo', true).maybeSingle();
  if (depError || !dep) throw new Error('Não foi possível verificar o estabelecimento.');
  const { data: existe, error } = await admin.rpc('cliente_telefone_cadastrado', { _deposito: dep.id, _telefone: telefone });
  if (error) throw new Error('Não foi possível verificar o telefone. Tente novamente.');
  return { cadastrado: existe === true };
}
