import { MSG_SEM_PERMISSAO, ehNivelDeEquipe, nivelDe } from './acesso.shared';
import { calcularDistanciaKmServidor } from './distancia-entrega.server';
import type { Endereco } from './distancia-entrega';
import type { CatalogoOpcoes, EscolhaEnviada, RetratoEscolhas } from './opcoes.shared';
import { cadastroParaMeusDados, type EnderecoCompleto, type SolicitanteDaTela } from './pedido.shared';
import { avaliarTaxaDoEndereco, type ConfigTaxaEndereco } from './taxa-entrega-endereco';
import { MSG_FORA_DA_AREA } from './taxa-mudou.shared';

/**
 * Pedido do app gravado pelo servidor (Task 8): pelo link (visitante, achado pelo celular),
 * pelo cliente logado e pelo funcionário que pede para si. Todos passam por
 * gravarPedidoValidado, que confere loja, permissão de pedir, disponibilidade, preço de cada
 * item e adicionais, calcula a taxa no servidor (R24) e só grava quando ela é a que o cliente
 * viu (R27). Nenhum usuário logado insere pedidos_app ou notificacoes direto (0051).
 */

export const ID_ENDERECO_PRINCIPAL = 'principal';

const CAMPOS_ENDERECO = ['cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'ponto_referencia'] as const;
export type { EnderecoCompleto, SolicitanteDaTela } from './pedido.shared';
/** Endereço de entrega do pedido, já completo (o salvo é lido no servidor). */
export type EnderecoPedido = Partial<EnderecoCompleto>;
export type ModoPrecoPedido = 'deposito' | 'loja';
/** Item como o navegador manda (itensPedidoSchema): `preco` é a prévia que a tela mostrou. */
export type ItemPedido = {
  produto_id: string; quantidade: number; preco: number; sem_gelo?: boolean; produto_principal_id?: string;
  modo_preco?: ModoPrecoPedido; embalagem_id?: string | null; escolhas?: EscolhaEnviada[]; observacao?: string;
};
/** Item como fica gravado em pedidos_app.itens: preço, unidades e retrato do banco. */
export type ItemGravado = {
  produto_id: string; descricao: string; unidade: string; quantidade: number; preco: number;
  modo_preco: ModoPrecoPedido; embalagem_id: string | null; unidades_estoque: number;
  escolhas: RetratoEscolhas | null; observacao: string | null;
  sem_gelo?: true; produto_principal_id?: string; produto_principal_descricao?: string;
};
export type FormaPagamento = 'dinheiro' | 'pix' | 'debito' | 'credito';
export type CalculoDistancia = (origem: Endereco, destino: Endereco) => Promise<number | null>;

export type ResultadoPedido =
  | { ok: true; total: number; taxa_entrega: number }
  | { ok: false; taxaMudou: true; taxa_entrega: number; total: number; mensagem: string }
  | RecusaPrecoMudou;

/**
 * "O preço mudou" (spec, risco 1): o item `indice` (na ordem de `itens`) foi recusado porque o
 * preço do banco não é o que o cliente viu. Volta com o preço do banco e o modo em que ele foi
 * calculado, para a tela trocar a linha e o cliente conferir antes de enviar de novo (como o R27).
 */
export type RecusaPrecoMudou = { ok: false; precoMudou: true; mensagem: string; indice: number; preco: number; modo: ModoPrecoPedido };

export class PrecoMudouError extends Error {
  constructor(mensagem: string, readonly indice: number, readonly preco: number, readonly modo: ModoPrecoPedido) {
    super(mensagem);
    this.name = 'PrecoMudouError';
  }
}

/** Envio do pedido: a recusa "o preço mudou" vira { ok:false, precoMudou }; os outros erros sobem. */
export async function comPrecoMudou<T>(enviar: () => Promise<T>): Promise<T | RecusaPrecoMudou> {
  try {
    return await enviar();
  } catch (e) {
    if (!(e instanceof PrecoMudouError)) throw e;
    return { ok: false, precoMudou: true, mensagem: e.message, indice: e.indice, preco: e.preco, modo: e.modo };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MSG_FALHA_CONFERENCIA = 'Não foi possível conferir o seu acesso. Tente novamente.';
/** Falha de leitura do banco ao conferir o pedido: nunca vira "indisponível" ou "fechado". */
export const MSG_FALHA_PEDIDO = 'Não foi possível conferir o pedido. Tente de novo.';
export const MSG_CADASTRO_INATIVO = 'Seu cadastro nesta loja está inativo. Fale com a loja.';
export const MSG_SEM_APP = 'A opção de fazer pedido pelo app não está habilitada para o seu cadastro. Fale com o estabelecimento.';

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
  if (aval.status === 'fora') throw new Error(MSG_FORA_DA_AREA);
  const padrao = Number(config.taxa_entrega_padrao ?? 0);
  if (padrao > 0) return padrao;
  const faixas = [config.faixa_1_km, config.faixa_2_km, config.faixa_3_km]
    .map((km, i) => ({ km: Number(km ?? 0), taxa: Number([config.faixa_1_taxa, config.faixa_2_taxa, config.faixa_3_taxa][i] ?? 0) }))
    .filter((f) => f.km > 0);
  return Math.max(0, ...faixas.map((f) => f.taxa));
}

export type ProdutoDoPedido = {
  id: string; descricao: string; unidade: string; preco_venda: number | string | null; preco_loja: number | string | null;
  categoria_id: string | null; subcategoria_id: string | null;
};

/** O que item_preco_calcular (0067) devolve, em reais. */
type PrecoDoBanco = { preco_unitario: number | string; unidades_estoque: number | string; escolhas: RetratoEscolhas | null };
type RespostaRpc<T> = { data: T | null; error: { message?: string; code?: string } | null };

// TODO(tipos do Lovable): item_preco_calcular e catalogo_opcoes (0067) entram nos tipos gerados
// na regeneração. São internas (SECURITY INVOKER, sem grant): só o servidor, com supabaseAdmin.
/** Preço, conferências e retrato do item, decididos no banco, na loja que o servidor conferiu. */
function precoDoItemNoBanco(admin: any, depositoId: string, item: ItemPedido, modo: ModoPrecoPedido): Promise<RespostaRpc<PrecoDoBanco>> {
  return admin.rpc('item_preco_calcular', {
    _deposito: depositoId, _produto: item.produto_id, _modo_preco: modo,
    _escolhas: item.escolhas?.length ? item.escolhas.map((e) => ({ opcao_id: e.opcao_id, quantidade: e.quantidade })) : null,
    _embalagem: item.embalagem_id ?? null,
  });
}

const CATALOGO_VAZIO: CatalogoOpcoes = { regra_sabores: 'maior', grupos: [], vinculos: [], embalagens: [] };

/** Grupos, opções e embalagens ativos da loja (catalogo_opcoes), para o app e o link. */
export async function catalogoOpcoesDaLoja(admin: any, depositoId: string): Promise<CatalogoOpcoes> {
  const { data, error } = (await admin.rpc('catalogo_opcoes', { _deposito: depositoId })) as RespostaRpc<CatalogoOpcoes>;
  if (error) throw new Error('Não foi possível carregar as opções do cardápio. Tente novamente.');
  return data ?? CATALOGO_VAZIO;
}

/**
 * Recusa do banco: uma regra (RAISE EXCEPTION, P0001) volta com a mensagem dele, já em
 * português; qualquer outra falha (conexão, permissão) é "não foi possível conferir".
 */
function erroDoBanco(error: { message?: string; code?: string }): Error {
  return new Error(error.code === 'P0001' && error.message ? error.message : MSG_FALHA_PEDIDO);
}

const mesmoPreco = (a: number, b: number) => Math.abs(a - b) <= 0.005;

/**
 * Conferências puras dos itens contra os produtos da loja (só os disponíveis no app; o adicional
 * precisa ser de uma subcategoria da mesma categoria do principal) e o preço de cada item pelo
 * banco (item_preco_calcular). O preço gravado é o do banco; o que o navegador mostrou só serve
 * para recusar quando mudou. Sem modo_preco (carrinho antigo), tenta "deposito" e depois "loja"
 * e fica com o que bater com o preço mostrado. Erro de regra: a mensagem do banco.
 */
export async function precificarItensPedido(admin: any, depositoId: string, itens: ItemPedido[], produtos: ProdutoDoPedido[]): Promise<ItemGravado[]> {
  const gravados: ItemGravado[] = [];
  for (const [indice, i] of itens.entries()) {
    const p = produtos.find((x) => x.id === i.produto_id);
    if (!p) throw new Error('Um produto do carrinho não está mais disponível. Revise o carrinho.');
    const principal = i.produto_principal_id ? produtos.find((x) => x.id === i.produto_principal_id) ?? null : null;
    if (i.produto_principal_id && (!principal || principal.subcategoria_id || !p.subcategoria_id || p.categoria_id !== principal.categoria_id)) {
      throw new Error('Um adicional não pertence ao produto principal. Revise o carrinho.');
    }
    const observacao = (i.observacao ?? '').trim();
    if (observacao.length > 140) throw new Error('Observação muito longa (máximo 140 letras).');

    const modos: ModoPrecoPedido[] = i.modo_preco ? [i.modo_preco] : ['deposito', 'loja'];
    let achado: { modo: ModoPrecoPedido; preco: PrecoDoBanco } | null = null;
    let precificou: { modo: ModoPrecoPedido; preco: number } | null = null;
    let primeiroErro: Error | null = null;
    for (const modo of modos) {
      const { data, error } = await precoDoItemNoBanco(admin, depositoId, i, modo);
      if (error || !data) {
        const erro = error ? erroDoBanco(error) : new Error(MSG_FALHA_PEDIDO);
        // Falha de conexão nunca vira "preço mudou" nem tenta o outro modo.
        if (erro.message === MSG_FALHA_PEDIDO) throw erro;
        primeiroErro ??= erro;
        continue;
      }
      precificou ??= { modo, preco: Math.round(Number(data.preco_unitario) * 100) / 100 };
      if (mesmoPreco(Number(data.preco_unitario), i.preco)) { achado = { modo, preco: data }; break; }
    }
    if (!achado) {
      // Algum modo deu preço, mas não o mostrado: o preço mudou. Nenhum deu: a regra do banco.
      if (precificou) throw new PrecoMudouError(`${p.descricao}: o preço mudou, revise o carrinho.`, indice, precificou.preco, precificou.modo);
      throw primeiroErro ?? new Error(`${p.descricao}: o preço mudou, revise o carrinho.`);
    }
    gravados.push({
      produto_id: p.id, descricao: p.descricao, unidade: p.unidade, quantidade: i.quantidade,
      preco: Math.round(Number(achado.preco.preco_unitario) * 100) / 100,
      modo_preco: achado.modo, embalagem_id: i.embalagem_id ?? null,
      unidades_estoque: Number(achado.preco.unidades_estoque ?? 1),
      escolhas: achado.preco.escolhas ?? null,
      observacao: observacao || null,
      ...(i.sem_gelo ? { sem_gelo: true as const } : {}),
      ...(principal ? { produto_principal_id: principal.id, produto_principal_descricao: principal.descricao } : {}),
    });
  }
  return gravados;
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
}, calcular: CalculoDistancia = calcularDistanciaKmServidor): Promise<ResultadoPedido> {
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
      throw new Error(MSG_SEM_APP);
    }
    solicitante = { clienteId: c.id, nome: c.nome ?? 'Cliente', telefone: c.telefone ?? c.whatsapp ?? null };
  }

  const { data: disponivel, error: dispError } = await admin.rpc('entregas_disponiveis', { _deposito_id: depositoId });
  if (dispError) throw new Error(MSG_FALHA_PEDIDO);
  if (disponivel !== true) throw new Error('No momento o estabelecimento não está recebendo pedidos de entrega.');

  // Só os produtos à venda no app desta loja; categoria oculta no app conta como indisponível.
  const { data: prods, error: prodsError } = await admin
    .from('produtos')
    .select('id, descricao, unidade, preco_venda, preco_loja, categoria_id, subcategoria_id')
    .eq('deposito_id', depositoId).eq('ativo', true).eq('mostrar_app', true).eq('vendas_pausada', false).or('pausar_sem_estoque.eq.false,estoque_atual.gt.0')
    .in('id', entrada.itens.map((i) => i.produto_id));
  if (prodsError) throw new Error(MSG_FALHA_PEDIDO);
  const { data: catsOcultas, error: catsError } = await admin
    .from('categorias').select('id').eq('deposito_id', depositoId).eq('mostrar_app', false);
  if (catsError) throw new Error(MSG_FALHA_PEDIDO);
  const ocultas = new Set((catsOcultas ?? []).map((c: any) => c.id));
  if ((prods ?? []).some((p: any) => p.categoria_id && ocultas.has(p.categoria_id))) {
    throw new Error('Um produto do carrinho não está mais disponível. Revise o carrinho.');
  }
  // Preço e retrato de cada item pelo banco, na loja do pedido (nunca o preço do navegador).
  const itens = await precificarItensPedido(admin, depositoId, entrada.itens, (prods ?? []) as ProdutoDoPedido[]);

  const { data: cfg, error: cfgError } = await admin
    .from('empresa_config')
    .select('taxa_entrega_padrao, distancia_maxima_km, faixa_1_km, faixa_1_taxa, faixa_2_km, faixa_2_taxa, faixa_3_km, faixa_3_taxa, cep, logradouro, numero, bairro, cidade, uf')
    .eq('deposito_id', depositoId).maybeSingle();
  if (cfgError) throw new Error('Não foi possível confirmar a taxa de entrega. Tente novamente.');
  const e = entrada.endereco;
  const taxa = Math.round((await taxaDoPedidoConvidado(cfg ?? {}, e, calcular)) * 100) / 100;

  // Em centavos: o subtotal sai dos preços do banco.
  const subtotalCentavos = itens.reduce((s, i) => s + Math.round(i.preco * 100) * i.quantidade, 0);
  const total = (subtotalCentavos + Math.round(taxa * 100)) / 100;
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
  const { error } = await admin.from('pedidos_app').insert({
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
  return { ok: true, total, taxa_entrega: taxa };
}

async function nivelNaLoja(admin: any, userId: string, depositoId: string) {
  const { data, error } = await admin.rpc('nivel_usuario', { _user_id: userId, _deposito_id: depositoId });
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  return nivelDe(data);
}

const CAMPOS_FUNCIONARIO = 'id, nome, telefone, whatsapp, cpf, cargos(nome), cep, logradouro, numero, complemento, bairro, cidade, uf';
/** O próprio cadastro de equipe, como o portal mostra. */
export type CadastroDeEquipe = {
  id: string; nome: string; telefone: string | null; whatsapp: string | null; cpf: string | null;
  cargos: { nome: string } | null;
  cep: string | null; logradouro: string | null; numero: string | null; complemento: string | null;
  bairro: string | null; cidade: string | null; uf: string | null;
};

/** O cadastro ativo de funcionário do usuário nesta loja (ligado pela conta), ou nulo. */
async function funcionarioDaConta(admin: any, userId: string, depositoId: string): Promise<CadastroDeEquipe | null> {
  const { data, error } = await admin.from('funcionarios').select(CAMPOS_FUNCIONARIO)
    .eq('user_id', userId).eq('deposito_id', depositoId).eq('ativo', true).order('created_at').limit(1);
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  return ((data ?? []) as CadastroDeEquipe[])[0] ?? null;
}

/**
 * O próprio cadastro de equipe na loja informada, para o portal de quem não é cliente (ex.: o
 * entregador em "Meus dados"). Desde 0051 só gerente lê funcionarios; a equipe e o entregador
 * leem o próprio cadastro por aqui. Quem não é da equipe nessa loja recebe nulo.
 */
export async function meuCadastroDeEquipe(admin: any, userId: string, depositoId: string): Promise<CadastroDeEquipe | null> {
  const nivel = await nivelNaLoja(admin, userId, depositoId);
  if (!ehNivelDeEquipe(nivel)) return null;
  return funcionarioDaConta(admin, userId, depositoId);
}

const CAMPOS_CLIENTE = 'id, deposito_id, nome, ativo, pode_pedir_app, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia, created_at';

export type SolicitanteDaConta =
  | { tipo: 'cliente'; cliente: any }
  | { tipo: 'funcionario'; funcionario: CadastroDeEquipe };

/**
 * R30: quem pede, pela conta, NA LOJA DO PEDIDO (a mesma regra para a tela e para o envio):
 * 1. o cadastro de cliente ligado à conta (portal_usuario_id, sem busca por CPF ou celular),
 *    ativo e com permissão de pedir pelo app;
 * 2. senão, o funcionário ativo ligado à conta;
 * 3. senão, recusa: cadastro de cliente inativo, sem permissão de app, ou sem nível na loja.
 * R31: autoriza por nivel_usuario(conta, loja), não pela loja ativa.
 */
export async function solicitanteNaLoja(admin: any, userId: string, depositoId: string): Promise<SolicitanteDaConta> {
  const nivel = await nivelNaLoja(admin, userId, depositoId);
  if (!nivel) throw new Error(MSG_SEM_PERMISSAO);
  const { data: linhas, error } = await admin.from('clientes').select(CAMPOS_CLIENTE)
    .eq('portal_usuario_id', userId).eq('deposito_id', depositoId).order('created_at');
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  const clientes = (linhas ?? []) as any[];
  const ativos = clientes.filter((c) => c.ativo !== false);
  const cliente = ativos.find((c) => c.pode_pedir_app !== false);
  if (cliente) return { tipo: 'cliente', cliente };
  const funcionario = await funcionarioDaConta(admin, userId, depositoId);
  if (funcionario) return { tipo: 'funcionario', funcionario };
  if (ativos.length) throw new Error(MSG_SEM_APP);
  if (clientes.length) throw new Error(MSG_CADASTRO_INATIVO);
  throw new Error(MSG_SEM_PERMISSAO);
}


/**
 * O que a tela do pedido mostra do usuário logado, pela mesma regra do envio (R30): o tipo,
 * o nome, o endereço principal (do cadastro de cliente ou da equipe) e, para cliente, os
 * endereços extras dele nesta loja. Recusa vira { ok:false, mensagem } para a tela explicar.
 */
export async function meuSolicitantePedido(admin: any, userId: string, depositoId: string): Promise<SolicitanteDaTela> {
  let s: SolicitanteDaConta;
  try {
    s = await solicitanteNaLoja(admin, userId, depositoId);
  } catch (e) {
    const mensagem = e instanceof Error ? e.message : '';
    if ([MSG_SEM_PERMISSAO, MSG_CADASTRO_INATIVO, MSG_SEM_APP].includes(mensagem)) return { ok: false, mensagem };
    throw e;
  }
  if (s.tipo === 'funcionario') {
    const f = s.funcionario;
    return { ok: true, tipo: 'funcionario', nome: f.nome, principal: f.logradouro ? enderecoDe(f) : null, extras: [] };
  }
  const c = s.cliente;
  const { data: extras, error } = await admin.from('cliente_enderecos')
    .select('id, rotulo, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia, created_at')
    .eq('cliente_id', c.id).eq('deposito_id', depositoId).order('created_at', { ascending: false });
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  return {
    ok: true, tipo: 'cliente', nome: c.nome ?? '', principal: c.logradouro ? enderecoDe(c) : null,
    extras: ((extras ?? []) as any[]).map((e) => ({ id: String(e.id), rotulo: e.rotulo ?? null, ...enderecoDe(e) })),
  };
}

/**
 * Pedido do usuário logado (enviarPedidoCliente) na loja do carrinho (R31): autorizado por
 * nivel_usuario(conta, loja) e com quem pede pela regra R30 (solicitanteNaLoja):
 * - cliente → endereço salvo dele (principal ou cliente_enderecos) completado aqui, ou um
 *   endereço novo completo (salvo na lista dele depois do pedido, se pedido);
 * - funcionário → o endereço do cadastro da equipe ("principal") ou um endereço novo completo.
 * Gravado o pedido, a loja dele vira a loja ativa da conta (se a conta é vinculada a ela e não é
 * da equipe na loja ativa de agora), para "Meus pedidos" mostrar o pedido.
 */
export async function registrarPedidoCliente(admin: any, userId: string, data: {
  depositoId: string;
  enderecoId?: string;
  endereco?: EnderecoPedido;
  /** Cliente com endereço novo: salvar na lista dele (com este rótulo) depois do pedido. */
  salvarEndereco?: { rotulo: string | null } | null;
  itens: ItemPedido[];
  formaPagamento: FormaPagamento;
  trocoPara: number | null;
  taxaEsperada?: number | null;
}, calcular: CalculoDistancia = calcularDistanciaKmServidor): Promise<ResultadoPedido> {
  const depositoId = data.depositoId;
  const quem = await solicitanteNaLoja(admin, userId, depositoId);

  let solicitante: SolicitantePedido;
  let endereco: EnderecoPedido;
  if (quem.tipo === 'cliente') {
    endereco = data.enderecoId ? await enderecoSalvoDoCliente(admin, depositoId, quem.cliente, data.enderecoId) : (data.endereco ?? {});
    solicitante = { tipo: 'cliente', clienteId: quem.cliente.id };
  } else {
    const funcionario = quem.funcionario;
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

  // O pedido já está gravado: as duas atualizações abaixo são conveniência e não o desfazem.
  if (quem.tipo === 'cliente' && !data.enderecoId && data.salvarEndereco && endereco.logradouro) {
    await admin.from('cliente_enderecos').insert({
      cliente_id: quem.cliente.id, deposito_id: depositoId, rotulo: data.salvarEndereco.rotulo ?? null,
      ...enderecoDe(endereco),
    });
  }
  if (await podeTrocarLojaAtivaParaOPedido(admin, userId, depositoId)) {
    await admin.from('profiles').update({ deposito_ativo_id: depositoId }).eq('id', userId);
  }
  return res;
}

/**
 * R31 (estreitado na revisão final): depois do pedido, a loja dele vira a loja ativa só se a
 * conta é vinculada a ela E não é da equipe (admin, gerente, equipe ou entregador) na loja
 * ativa de agora: um funcionário que pede como cliente em outra loja continua na tela da loja
 * em que trabalha. Qualquer falha de leitura: não troca (é só conveniência).
 */
async function podeTrocarLojaAtivaParaOPedido(admin: any, userId: string, depositoId: string): Promise<boolean> {
  const { data: vinculo, error: vinculoError } = await admin.from('usuario_depositos').select('deposito_id')
    .eq('user_id', userId).eq('deposito_id', depositoId).maybeSingle();
  if (vinculoError || !vinculo) return false;
  const { data: perfil, error: perfilError } = await admin.from('profiles').select('deposito_ativo_id').eq('id', userId).maybeSingle();
  if (perfilError) return false;
  const ativa = perfil?.deposito_ativo_id as string | null | undefined;
  if (!ativa || ativa === depositoId) return true;
  const { data: nivel, error } = await admin.rpc('nivel_usuario', { _user_id: userId, _deposito_id: ativa });
  if (error) return false;
  return !ehNivelDeEquipe(nivelDe(nivel));
}

const CAMPOS_MEUS_DADOS = 'id, deposito_id, nome, cpf, telefone, whatsapp, email, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia, ativo, pode_pedir_app, created_at';

export type MeusDados = { tipo: 'cliente'; cliente: any } | { tipo: 'funcionario'; funcionario: CadastroDeEquipe } | null;

/**
 * "Meus dados" na loja informada, pelo cadastro LIGADO à conta (portal_usuario_id ou
 * funcionarios.user_id), com a mesma escolha de quem pede (R30, cadastroParaMeusDados): a tela
 * do pedido e "Meus dados" nunca mostram cadastros diferentes. Sem nível na loja → nulo.
 * Sem busca por CPF ou celular (a sincronização de lojas liga esses cadastros antes).
 */
export async function meusDadosNaLoja(admin: any, userId: string, depositoId: string): Promise<MeusDados> {
  const nivel = await nivelNaLoja(admin, userId, depositoId);
  if (!nivel) return null;
  const { data: linhas, error } = await admin.from('clientes').select(CAMPOS_MEUS_DADOS)
    .eq('portal_usuario_id', userId).eq('deposito_id', depositoId).order('created_at');
  if (error) throw new Error(MSG_FALHA_CONFERENCIA);
  const clientes = (linhas ?? []) as any[];
  const podePedir = clientes.some((c) => c.ativo !== false && c.pode_pedir_app !== false);
  const funcionario = podePedir ? null : await funcionarioDaConta(admin, userId, depositoId);
  return cadastroParaMeusDados(clientes, funcionario);
}
