import { MSG_SEM_PERMISSAO, primeiroNome, resumirEndereco } from './acesso.shared';
import { calcularDistanciaKmServidor } from './distancia-entrega.server';
import type { Endereco } from './distancia-entrega';
import { exigirLimiteDaBusca } from './limite-consulta.server';
import { avaliarTaxaDoEndereco, type ConfigTaxaEndereco } from './taxa-entrega-endereco';

/**
 * Pedido pelo link (sem login): o cliente é achado só pelo celular na loja do link. O
 * navegador recebe o primeiro nome e os endereços resumidos, cada um com um identificador
 * opaco; o endereço completo só é lido aqui, quando o pedido é enviado.
 */

export const ID_ENDERECO_PRINCIPAL = 'principal';

const CAMPOS_ENDERECO = ['cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'ponto_referencia'] as const;
export type EnderecoCompleto = Record<(typeof CAMPOS_ENDERECO)[number], string | null>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function enderecoDe(row: any): EnderecoCompleto {
  return Object.fromEntries(CAMPOS_ENDERECO.map((c) => [c, row?.[c] ?? null])) as EnderecoCompleto;
}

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

/**
 * Completa o endereço salvo escolhido no navegador: o principal do cadastro ou um de
 * cliente_enderecos que seja DESTE cliente nesta loja. Qualquer outro: permissão negada.
 */
export async function enderecoSalvoDoCliente(admin: any, depositoId: string, cliente: any, enderecoId: string): Promise<EnderecoCompleto> {
  if (enderecoId === ID_ENDERECO_PRINCIPAL) {
    if (!cliente?.logradouro || (cliente.deposito_id && cliente.deposito_id !== depositoId)) throw new Error(MSG_SEM_PERMISSAO);
    return enderecoDe(cliente);
  }
  if (!UUID.test(enderecoId)) throw new Error(MSG_SEM_PERMISSAO);
  const { data, error } = await admin
    .from('cliente_enderecos')
    .select('id, cliente_id, deposito_id, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia')
    .eq('id', enderecoId)
    .eq('cliente_id', cliente.id)
    .eq('deposito_id', depositoId)
    .maybeSingle();
  if (error) throw new Error('Não foi possível conferir o endereço. Tente novamente.');
  if (!data) throw new Error(MSG_SEM_PERMISSAO);
  return enderecoDe(data);
}

export async function depositoDoSlug(admin: any, slug: string): Promise<{ id: string; slug: string }> {
  const { data } = await admin
    .from('depositos').select('id, slug').eq('slug', slug).eq('ativo', true).maybeSingle();
  if (!data) throw new Error('Estabelecimento não encontrado. Confira o link recebido.');
  return data as { id: string; slug: string };
}

/**
 * R24: taxa do pedido pelo link calculada aqui, sobre o endereço COMPLETO (o salvo, lido no
 * servidor, ou o novo), com as faixas e o endereço da loja. A taxa mandada pelo navegador é
 * ignorada. Fora da área: recusa. Sem geocodificação: a taxa padrão da loja; se ela for zero e
 * houver faixas, a maior faixa (nunca zero, a não ser que a loja não cobre entrega).
 */
export async function taxaDoPedidoConvidado(config: ConfigTaxaEndereco, endereco: Partial<EnderecoCompleto>,
  calcular: CalculoDistancia = calcularDistanciaKmServidor, tetoMs = TETO_TAXA_MS): Promise<number> {
  if (!endereco.logradouro) throw new Error('Confirme o endereço de entrega.');
  // Teto total da etapa: estourado, conta como "sem geocodificação" (taxa padrão).
  const comTeto: CalculoDistancia = (origem, destino) => {
    let cronometro: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      calcular(origem, destino).catch(() => null),
      new Promise<null>((resolver) => { cronometro = setTimeout(() => resolver(null), tetoMs); }),
    ]).finally(() => { if (cronometro) clearTimeout(cronometro); });
  };
  const aval = await avaliarTaxaDoEndereco(config, endereco, comTeto);
  if (aval.status === 'disponivel') return aval.taxa;
  if (aval.status === 'fora') throw new Error('Seu endereço está fora da área de entrega.');
  const padrao = Number(config.taxa_entrega_padrao ?? 0);
  if (padrao > 0) return padrao;
  const faixas = [config.faixa_1_km, config.faixa_2_km, config.faixa_3_km]
    .map((km, i) => ({ km: Number(km ?? 0), taxa: Number([config.faixa_1_taxa, config.faixa_2_taxa, config.faixa_3_taxa][i] ?? 0) }))
    .filter((f) => f.km > 0);
  return Math.max(0, ...faixas.map((f) => f.taxa));
}

type CalculoDistancia = (origem: Endereco, destino: Endereco) => Promise<number | null>;
/** Teto total da etapa da taxa no servidor. */
export const TETO_TAXA_MS = 6000;

export type ResultadoPedidoConvidado =
  | { ok: true; total: number; taxa_entrega: number }
  | { ok: false; taxaMudou: true; taxa_entrega: number; total: number; mensagem: string };

type ItemPedido = { produto_id: string; quantidade: number; preco: number; sem_gelo?: boolean; produto_principal_id?: string };

/**
 * Registra o pedido pelo link (sem login): cliente achado pelo celular na loja do link,
 * endereço salvo completado aqui (enderecoId) ou endereço novo completo, preços conferidos e
 * taxa calculada no servidor (R24). Devolve o total e a taxa cobrados, ou (R27) a recusa com a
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
  const e: Partial<EnderecoCompleto> = data.enderecoId
    ? await enderecoSalvoDoCliente(admin, dep.id, cliente, data.enderecoId)
    : (data.endereco ?? {});
  if (cliente.pode_pedir_app === false) {
    throw new Error('A opção de fazer pedido pelo app não está habilitada para o seu cadastro. Fale com o estabelecimento.');
  }

  const { data: disponivel } = await admin.rpc('entregas_disponiveis', { _deposito_id: dep.id });
  if (disponivel !== true) throw new Error('No momento o estabelecimento não está recebendo pedidos de entrega.');

  // Preço de cada item deve ser o preço de estabelecimento ou de loja do produto.
  const { data: prods } = await admin
    .from('produtos')
    .select('id, descricao, unidade, preco_venda, preco_loja, categoria_id, subcategoria_id')
    .eq('deposito_id', dep.id).eq('ativo', true).eq('mostrar_app', true).eq('vendas_pausada', false).or('pausar_sem_estoque.eq.false,estoque_atual.gt.0')
    .in('id', data.itens.map((i) => i.produto_id));
  const { data: catsOcultas } = await admin
    .from('categorias').select('id').eq('deposito_id', dep.id).eq('mostrar_app', false);
  const ocultas = new Set((catsOcultas ?? []).map((c: any) => c.id));
  if ((prods ?? []).some((p: any) => p.categoria_id && ocultas.has(p.categoria_id))) {
    throw new Error('Um produto do carrinho não está mais disponível. Revise o carrinho.');
  }
  const itens = data.itens.map((i) => {
    const p = (prods ?? []).find((x: any) => x.id === i.produto_id) as any;
    if (!p) throw new Error('Um produto do carrinho não está mais disponível. Revise o carrinho.');
    const ok = [Number(p.preco_venda), Number(p.preco_loja)].some((v) => Math.abs(v - i.preco) < 0.005);
    if (!ok) throw new Error(`O preço de ${p.descricao} mudou. Revise o carrinho.`);
    const principal = i.produto_principal_id
      ? (prods ?? []).find((x: any) => x.id === i.produto_principal_id) as any
      : null;
    if (i.produto_principal_id && (!principal || principal.subcategoria_id || !p.subcategoria_id || p.categoria_id !== principal.categoria_id)) {
      throw new Error('Um adicional não pertence ao produto principal. Revise o carrinho.');
    }
    return {
      produto_id: p.id, descricao: p.descricao, unidade: p.unidade, quantidade: i.quantidade, preco: i.preco,
      ...(i.sem_gelo ? { sem_gelo: true } : {}),
      ...(principal ? { produto_principal_id: principal.id, produto_principal_descricao: principal.descricao } : {}),
    };
  });

  const { data: cfg, error: cfgError } = await admin
    .from('empresa_config')
    .select('taxa_entrega_padrao, distancia_maxima_km, faixa_1_km, faixa_1_taxa, faixa_2_km, faixa_2_taxa, faixa_3_km, faixa_3_taxa, cep, logradouro, numero, bairro, cidade, uf')
    .eq('deposito_id', dep.id).maybeSingle();
  if (cfgError) throw new Error('Não foi possível confirmar a taxa de entrega. Tente novamente.');
  const taxa = Math.round((await taxaDoPedidoConvidado(cfg ?? {}, e, calcular)) * 100) / 100;

  const subtotal = itens.reduce((s, i) => s + i.preco * i.quantidade, 0);
  const total = Math.round((subtotal + taxa) * 100) / 100;
  const fmt = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  // R27: nunca cobra uma taxa que o cliente não viu. Diferente (ou não vista): recusa e devolve
  // a taxa e o total para a tela mostrar; o cliente confere e envia de novo.
  const esperada = data.taxa_esperada;
  if (esperada === null || esperada === undefined || !Number.isFinite(esperada) || Math.abs(esperada - taxa) > 0.005) {
    return {
      ok: false, taxaMudou: true, taxa_entrega: taxa, total,
      mensagem: `A taxa de entrega para este endereço é ${fmt(taxa)}. Confira o total e envie de novo.`,
    };
  }
  const troco = data.forma_pagamento === 'dinheiro' ? data.troco_para : 0;
  const { error } = await admin.from('pedidos_app').insert({
    deposito_id: dep.id,
    cliente_id: cliente.id, cliente_nome: cliente.nome, cliente_telefone: cliente.telefone ?? data.celular,
    cliente_cep: e.cep ?? null, cliente_logradouro: e.logradouro ?? null, cliente_numero: e.numero ?? null,
    cliente_complemento: e.complemento ?? null, cliente_bairro: e.bairro ?? null, cliente_cidade: e.cidade ?? null,
    cliente_uf: e.uf ?? null, cliente_ponto_referencia: e.ponto_referencia ?? null,
    itens, total, taxa_entrega: taxa, status: 'pendente',
    forma_pagamento: data.forma_pagamento, troco_para: troco,
  });
  if (error) throw new Error('Não foi possível enviar o pedido. Tente novamente.');

  const trocoMsg = data.forma_pagamento === 'dinheiro' ? (troco > 0 ? ` — Troco para ${fmt(troco)}` : ' — Sem troco') : '';
  await admin.from('notificacoes').insert({
    deposito_id: dep.id, tipo: 'novo_pedido_app', titulo: 'Novo pedido pelo link',
    mensagem: `${cliente.nome} enviou um pedido de ${fmt(total)} (${data.forma_pagamento.toUpperCase()}${trocoMsg}).`,
  });
  return { ok: true, total, taxa_entrega: taxa };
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
