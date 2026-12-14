import { MSG_SEM_PERMISSAO, ehNivelDeEquipe, nivelDe } from './acesso.shared';
import { calcularDistanciaKmServidor } from './distancia-entrega.server';
import type { Endereco } from './distancia-entrega';
import { avaliarTaxaDoEndereco, type ConfigTaxaEndereco } from './taxa-entrega-endereco';

/**
 * Pedido do app gravado pelo servidor (Task 8): pelo link (visitante, achado pelo celular),
 * pelo cliente logado e pelo funcionário que pede para si. Todos passam por
 * gravarPedidoValidado, que confere loja, permissão de pedir, disponibilidade, preço de cada
 * item e adicionais, calcula a taxa no servidor (R24) e só grava quando ela é a que o cliente
 * viu (R27). Nenhum usuário logado insere pedidos_app ou notificacoes direto (0051).
 */

export const ID_ENDERECO_PRINCIPAL = 'principal';

const CAMPOS_ENDERECO = ['cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'ponto_referencia'] as const;
export type EnderecoCompleto = Record<(typeof CAMPOS_ENDERECO)[number], string | null>;
/** Endereço de entrega do pedido, já completo (o salvo é lido no servidor). */
export type EnderecoPedido = Partial<EnderecoCompleto>;
export type ItemPedido = { produto_id: string; quantidade: number; preco: number; sem_gelo?: boolean; produto_principal_id?: string };
export type FormaPagamento = 'dinheiro' | 'pix' | 'debito' | 'credito';
export type CalculoDistancia = (origem: Endereco, destino: Endereco) => Promise<number | null>;

export type ResultadoPedido =
  | { ok: true; total: number; taxa_entrega: number }
  | { ok: false; taxaMudou: true; taxa_entrega: number; total: number; mensagem: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MSG_FALHA_CONFERENCIA = 'Não foi possível conferir o seu acesso. Tente novamente.';

function enderecoDe(row: any): EnderecoCompleto {
  return Object.fromEntries(CAMPOS_ENDERECO.map((c) => [c, row?.[c] ?? null])) as EnderecoCompleto;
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

/** Teto total da etapa da taxa no servidor. */
export const TETO_TAXA_MS = 6000;

/**
 * R24: taxa calculada aqui, sobre o endereço COMPLETO (o salvo, lido no servidor, ou o novo),
 * com as faixas e o endereço da loja. A taxa mandada pelo navegador é ignorada. Fora da área:
 * recusa. Sem geocodificação: a taxa padrão da loja; se ela for zero e houver faixas, a maior
 * faixa (nunca zero, a não ser que a loja não cobre entrega).
 */
export async function taxaDoPedidoConvidado(config: ConfigTaxaEndereco, endereco: EnderecoPedido,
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

type ProdutoDoPedido = {
  id: string; descricao: string; unidade: string; preco_venda: number | string | null; preco_loja: number | string | null;
  categoria_id: string | null; subcategoria_id: string | null;
};

/**
 * Conferência pura dos itens contra os produtos da loja (só os disponíveis no app): o preço
 * de cada item precisa ser um dos dois preços do produto (estabelecimento ou loja; a tag
 * gelada com o preço natural continua aceita, o spec deixa isso para o Bloco 3) e o adicional
 * precisa ser de uma subcategoria da mesma categoria do produto principal. Devolve os itens
 * como ficam gravados no pedido.
 */
export function conferirItensPedido(itens: ItemPedido[], produtos: ProdutoDoPedido[]) {
  return itens.map((i) => {
    const p = produtos.find((x) => x.id === i.produto_id);
    if (!p) throw new Error('Um produto do carrinho não está mais disponível. Revise o carrinho.');
    const ok = [Number(p.preco_venda), Number(p.preco_loja)].some((v) => Math.abs(v - i.preco) < 0.005);
    if (!ok) throw new Error(`${p.descricao}: o preço mudou, revise o carrinho.`);
    const principal = i.produto_principal_id ? produtos.find((x) => x.id === i.produto_principal_id) ?? null : null;
    if (i.produto_principal_id && (!principal || principal.subcategoria_id || !p.subcategoria_id || p.categoria_id !== principal.categoria_id)) {
      throw new Error('Um adicional não pertence ao produto principal. Revise o carrinho.');
    }
    return {
      produto_id: p.id, descricao: p.descricao, unidade: p.unidade, quantidade: i.quantidade, preco: i.preco,
      ...(i.sem_gelo ? { sem_gelo: true } : {}),
      ...(principal ? { produto_principal_id: principal.id, produto_principal_descricao: principal.descricao } : {}),
    };
  });
}

export type SolicitantePedido =
  | { tipo: 'cliente'; clienteId: string }
  | { tipo: 'visitante'; clienteId: string }
  | { tipo: 'funcionario'; funcionarioId: string };

const fmt = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * Confere e grava o pedido do app e o aviso "novo_pedido_app" para a loja. O endereço já vem
 * completo (o salvo é lido no servidor pelo chamador). Devolve o total e a taxa cobrados, ou
 * (R27) a recusa com a taxa e o total do servidor quando a taxa que o cliente viu não é a
 * calculada. A inserção passa pelo gatilho de disponibilidade de pedidos_app (0015).
 */
export async function gravarPedidoValidado(admin: any, entrada: {
  depositoId: string;
  solicitante: SolicitantePedido;
  itens: ItemPedido[];
  endereco: EnderecoPedido;
  formaPagamento: FormaPagamento;
  trocoPara: number | null;
  /** R27: taxa que o cliente viu (nula quando o navegador não conseguiu estimar). */
  taxaEsperada: number | null | undefined;
}, calcular: CalculoDistancia = calcularDistanciaKmServidor): Promise<ResultadoPedido & { pedidoId?: string }> {
  const depositoId = entrada.depositoId;
  const { data: loja, error: lojaError } = await admin.from('depositos').select('id').eq('id', depositoId).eq('ativo', true).maybeSingle();
  if (lojaError) throw new Error('Não foi possível conferir o estabelecimento. Tente novamente.');
  if (!loja) throw new Error('Estabelecimento não encontrado. Confira o link recebido.');

  // Quem pede: o cadastro de cliente (visitante ou logado) ou o funcionário ativo desta loja.
  let solicitante: { clienteId: string | null; nome: string; telefone: string | null };
  if (entrada.solicitante.tipo === 'funcionario') {
    const { data: f, error } = await admin.from('funcionarios').select('id, nome, telefone, whatsapp')
      .eq('id', entrada.solicitante.funcionarioId).eq('deposito_id', depositoId).eq('ativo', true).maybeSingle();
    if (error) throw new Error(MSG_FALHA_CONFERENCIA);
    if (!f) throw new Error(MSG_SEM_PERMISSAO);
    solicitante = { clienteId: null, nome: f.nome ?? 'Cliente', telefone: f.telefone ?? f.whatsapp ?? null };
  } else {
    const { data: c, error } = await admin.from('clientes').select('id, nome, telefone, whatsapp, pode_pedir_app')
      .eq('id', entrada.solicitante.clienteId).eq('deposito_id', depositoId).eq('ativo', true).maybeSingle();
    if (error) throw new Error(MSG_FALHA_CONFERENCIA);
    if (!c) throw new Error(MSG_SEM_PERMISSAO);
    if (c.pode_pedir_app === false) {
      throw new Error('A opção de fazer pedido pelo app não está habilitada para o seu cadastro. Fale com o estabelecimento.');
    }
    solicitante = { clienteId: c.id, nome: c.nome ?? 'Cliente', telefone: c.telefone ?? c.whatsapp ?? null };
  }

  const { data: disponivel } = await admin.rpc('entregas_disponiveis', { _deposito_id: depositoId });
  if (disponivel !== true) throw new Error('No momento o estabelecimento não está recebendo pedidos de entrega.');

  // Só os produtos à venda no app desta loja; categoria oculta no app conta como indisponível.
  const { data: prods } = await admin
    .from('produtos')
    .select('id, descricao, unidade, preco_venda, preco_loja, categoria_id, subcategoria_id')
    .eq('deposito_id', depositoId).eq('ativo', true).eq('mostrar_app', true).eq('vendas_pausada', false).or('pausar_sem_estoque.eq.false,estoque_atual.gt.0')
    .in('id', entrada.itens.map((i) => i.produto_id));
  const { data: catsOcultas } = await admin
    .from('categorias').select('id').eq('deposito_id', depositoId).eq('mostrar_app', false);
  const ocultas = new Set((catsOcultas ?? []).map((c: any) => c.id));
  if ((prods ?? []).some((p: any) => p.categoria_id && ocultas.has(p.categoria_id))) {
    throw new Error('Um produto do carrinho não está mais disponível. Revise o carrinho.');
  }
  const itens = conferirItensPedido(entrada.itens, (prods ?? []) as ProdutoDoPedido[]);

  const { data: cfg, error: cfgError } = await admin
    .from('empresa_config')
    .select('taxa_entrega_padrao, distancia_maxima_km, faixa_1_km, faixa_1_taxa, faixa_2_km, faixa_2_taxa, faixa_3_km, faixa_3_taxa, cep, logradouro, numero, bairro, cidade, uf')
    .eq('deposito_id', depositoId).maybeSingle();
  if (cfgError) throw new Error('Não foi possível confirmar a taxa de entrega. Tente novamente.');
  const e = entrada.endereco;
  const taxa = Math.round((await taxaDoPedidoConvidado(cfg ?? {}, e, calcular)) * 100) / 100;

  const subtotal = itens.reduce((s, i) => s + i.preco * i.quantidade, 0);
  const total = Math.round((subtotal + taxa) * 100) / 100;
  // R27: nunca cobra uma taxa que o cliente não viu. Diferente (ou não vista): recusa e devolve
  // a taxa e o total para a tela mostrar; o cliente confere e envia de novo.
  const esperada = entrada.taxaEsperada;
  if (esperada === null || esperada === undefined || !Number.isFinite(esperada) || Math.abs(esperada - taxa) > 0.005) {
    return {
      ok: false, taxaMudou: true, taxa_entrega: taxa, total,
      mensagem: `A taxa de entrega para este endereço é ${fmt(taxa)}. Confira o total e envie de novo.`,
    };
  }
  const troco = entrada.formaPagamento === 'dinheiro' ? Number(entrada.trocoPara ?? 0) : 0;
  const pedidoId = crypto.randomUUID();
  const { error } = await admin.from('pedidos_app').insert({
    id: pedidoId,
    deposito_id: depositoId,
    cliente_id: solicitante.clienteId, cliente_nome: solicitante.nome, cliente_telefone: solicitante.telefone,
    cliente_cep: e.cep ?? null, cliente_logradouro: e.logradouro ?? null, cliente_numero: e.numero ?? null,
    cliente_complemento: e.complemento ?? null, cliente_bairro: e.bairro ?? null, cliente_cidade: e.cidade ?? null,
    cliente_uf: e.uf ?? null, cliente_ponto_referencia: e.ponto_referencia ?? null,
    itens, total, taxa_entrega: taxa, status: 'pendente',
    forma_pagamento: entrada.formaPagamento, troco_para: troco,
  });
  if (error) {
    // O gatilho de disponibilidade (0015) recusa com a própria mensagem, já em português.
    if (/entregas nesse momento/.test(String(error.message ?? ''))) throw new Error(error.message);
    throw new Error('Não foi possível enviar o pedido. Tente novamente.');
  }

  const trocoMsg = entrada.formaPagamento === 'dinheiro' ? (troco > 0 ? ` — Troco para ${fmt(troco)}` : ' — Sem troco') : '';
  await admin.from('notificacoes').insert({
    deposito_id: depositoId, tipo: 'novo_pedido_app',
    titulo: entrada.solicitante.tipo === 'visitante' ? 'Novo pedido pelo link' : 'Novo pedido pelo App',
    mensagem: `${solicitante.nome} enviou um pedido de ${fmt(total)} (${entrada.formaPagamento.toUpperCase()}${trocoMsg}).`,
  });
  return { ok: true, total, taxa_entrega: taxa, pedidoId };
}

/** Loja ativa do usuário (deposito_ativo), pelo cliente de serviço. */
async function lojaAtivaDe(admin: any, userId: string): Promise<string | null> {
  const { data, error } = await admin.rpc('deposito_ativo', { _user_id: userId });
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  return typeof data === 'string' ? data : null;
}

async function nivelNaLoja(admin: any, userId: string, depositoId: string) {
  const { data, error } = await admin.rpc('nivel_usuario', { _user_id: userId, _deposito_id: depositoId });
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  return nivelDe(data);
}

const CAMPOS_FUNCIONARIO = 'id, nome, telefone, whatsapp, cpf, email, cargo_id, cargos(nome), cep, logradouro, numero, complemento, bairro, cidade, uf';
/** O próprio cadastro de equipe, como o portal mostra. */
export type CadastroDeEquipe = {
  id: string; nome: string; telefone: string | null; whatsapp: string | null; cpf: string | null; email: string | null;
  cargo_id: string | null; cargos: { nome: string } | null;
  cep: string | null; logradouro: string | null; numero: string | null; complemento: string | null;
  bairro: string | null; cidade: string | null; uf: string | null;
};

/** O cadastro ativo de funcionário do usuário nesta loja (ligado pela conta), ou nulo. */
async function funcionarioDaConta(admin: any, userId: string, depositoId: string): Promise<any | null> {
  const { data, error } = await admin.from('funcionarios').select(CAMPOS_FUNCIONARIO)
    .eq('user_id', userId).eq('deposito_id', depositoId).eq('ativo', true).order('created_at').limit(1);
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  return ((data ?? []) as any[])[0] ?? null;
}

/**
 * O próprio cadastro de equipe na loja ativa, para o portal de quem não é cliente (ex.: o
 * entregador). Desde 0051 só gerente lê funcionarios; a equipe e o entregador leem o próprio
 * cadastro por aqui. Quem não é da equipe nessa loja recebe nulo.
 */
export async function meuCadastroDeEquipe(admin: any, userId: string): Promise<CadastroDeEquipe | null> {
  const depositoId = await lojaAtivaDe(admin, userId);
  if (!depositoId) return null;
  const nivel = await nivelNaLoja(admin, userId, depositoId);
  if (!ehNivelDeEquipe(nivel)) return null;
  return funcionarioDaConta(admin, userId, depositoId);
}

/**
 * Pedido do usuário logado (enviarPedidoCliente). A loja é a ativa; o depositoId da tela só
 * confirma que o carrinho é dela. Quem pede sai do nível na loja ativa (nivel_usuario):
 * - cliente → o cadastro de cliente ligado à conta, com o endereço salvo dele (principal ou
 *   cliente_enderecos) completado aqui, ou um endereço novo completo;
 * - funcionário ativo (equipe, gerente, admin ou entregador) → o cadastro da equipe, com o
 *   endereço dele ("principal") ou um endereço novo completo;
 * - sem nível → "Você não tem permissão para isso."
 */
export async function registrarPedidoCliente(admin: any, userId: string, data: {
  depositoId: string;
  enderecoId?: string;
  endereco?: EnderecoPedido;
  itens: ItemPedido[];
  formaPagamento: FormaPagamento;
  trocoPara: number | null;
  taxaEsperada?: number | null;
}, calcular: CalculoDistancia = calcularDistanciaKmServidor): Promise<ResultadoPedido> {
  const depositoId = await lojaAtivaDe(admin, userId);
  if (!depositoId) throw new Error('Selecione um estabelecimento antes de continuar.');
  if (depositoId !== data.depositoId) {
    throw new Error('Este pedido não é do estabelecimento ativo. Atualize a página e tente novamente.');
  }
  const nivel = await nivelNaLoja(admin, userId, depositoId);
  if (!nivel) throw new Error(MSG_SEM_PERMISSAO);

  let solicitante: SolicitantePedido;
  let endereco: EnderecoPedido;
  if (nivel === 'cliente') {
    const { data: linhas, error } = await admin.from('clientes')
      .select('id, deposito_id, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia')
      .eq('portal_usuario_id', userId).eq('deposito_id', depositoId).eq('ativo', true).order('created_at').limit(1);
    if (error) throw new Error(MSG_FALHA_CONFERENCIA);
    const cliente = ((linhas ?? []) as any[])[0];
    if (!cliente) throw new Error(MSG_SEM_PERMISSAO);
    endereco = data.enderecoId ? await enderecoSalvoDoCliente(admin, depositoId, cliente, data.enderecoId) : (data.endereco ?? {});
    solicitante = { tipo: 'cliente', clienteId: cliente.id };
  } else {
    const funcionario = await funcionarioDaConta(admin, userId, depositoId);
    if (!funcionario) throw new Error(MSG_SEM_PERMISSAO);
    if (data.enderecoId) {
      // O funcionário só tem o endereço do próprio cadastro da equipe.
      if (data.enderecoId !== ID_ENDERECO_PRINCIPAL || !funcionario.logradouro) throw new Error(MSG_SEM_PERMISSAO);
      endereco = enderecoDe(funcionario);
    } else {
      endereco = data.endereco ?? {};
    }
    solicitante = { tipo: 'funcionario', funcionarioId: funcionario.id };
  }

  const res = await gravarPedidoValidado(admin, {
    depositoId, solicitante, itens: data.itens, endereco,
    formaPagamento: data.formaPagamento, trocoPara: data.trocoPara, taxaEsperada: data.taxaEsperada,
  }, calcular);
  if (!res.ok) return res;
  return { ok: true, total: res.total, taxa_entrega: res.taxa_entrega };
}
