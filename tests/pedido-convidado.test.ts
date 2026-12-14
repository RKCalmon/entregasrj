import { expect, test } from 'bun:test';
import { clienteDoCelular, enderecoSalvoDoCliente, enviarPedidoConvidadoComLimite, identificacaoDoCelular, registrarPedidoConvidado, taxaDoPedidoConvidado, verificarTelefonePublico } from '../src/lib/pedido-convidado.server';

const LOJA = 'loja';
const E1 = '11111111-1111-4111-8111-111111111111';
const E_OUTRO = '22222222-2222-4222-8222-222222222222';

/** Emula item_preco_calcular (0067) sem escolhas: o preço do modo; <= 0 → "Preço do item inválido.". */
function precoDoBancoFalso(produtos: any[], args: any) {
  const p = produtos.find((x) => x.id === args._produto && x.deposito_id === args._deposito);
  if (!p) return { data: null, error: { code: 'P0001', message: 'Produto não encontrado neste estabelecimento.' } };
  const preco = Number(args._modo_preco === 'loja' ? p.preco_loja : p.preco_venda);
  if (!(preco > 0)) return { data: null, error: { code: 'P0001', message: 'Preço do item inválido.' } };
  return { data: { preco_unitario: preco, unidades_estoque: 1, escolhas: null }, error: null };
}

function adminDePedido(extra: Record<string, any[]> = {}, precoItem?: (args: any) => any) {
  const inseridos: Array<{ table: string; row: any }> = [];
  const t: Record<string, any[]> = {
    ...extra,
    clientes: [
      { id: 'c-zap', deposito_id: LOJA, ativo: true, nome: 'Outra Pessoa', telefone: '21900000000', whatsapp: '21988875050', created_at: '2020-01-01',
        cep: '1', logradouro: 'Rua Z, 9', numero: '9', complemento: 'casa', bairro: 'Zona', cidade: 'C', uf: 'RJ', ponto_referencia: 'p', pode_pedir_app: true },
      { id: 'c1', deposito_id: LOJA, ativo: true, nome: 'Déborah Calmon', telefone: '21988875050', whatsapp: null, created_at: '2021-01-01',
        cep: '20000000', logradouro: 'Rua A', numero: '12', complemento: 'apto 3', bairro: 'Centro', cidade: 'Rio', uf: 'RJ', ponto_referencia: 'praça', pode_pedir_app: true },
    ],
    cliente_enderecos: [
      { id: E1, cliente_id: 'c1', deposito_id: LOJA, rotulo: 'Trabalho', cep: '2', logradouro: 'Av. B, 100', numero: '100', complemento: 'sala 1', bairro: 'Lapa', cidade: 'Rio', uf: 'RJ', ponto_referencia: null, created_at: '2022-01-01' },
      { id: E_OUTRO, cliente_id: 'c-outro', deposito_id: LOJA, rotulo: null, cep: '3', logradouro: 'Rua X', numero: '1', complemento: null, bairro: 'Y', cidade: 'Rio', uf: 'RJ', ponto_referencia: null, created_at: '2022-01-01' },
    ],
  };
  const rpcs: Array<{ fn: string; args: any }> = [];
  return {
    inseridos,
    rpcs,
    rpc: async (fn: string, args?: any) => {
      rpcs.push({ fn, args });
      if (fn === 'item_preco_calcular') return precoItem?.(args) ?? precoDoBancoFalso(t.produtos ?? [], args);
      return { data: fn === 'entregas_disponiveis' ? true : null, error: null };
    },
    from(table: string) {
      const filtros: Array<(r: any) => boolean> = [];
      const linhas = () => (t[table] ?? []).filter((r) => filtros.every((f) => f(r)));
      const chain: any = {
        select: () => chain, order: () => chain,
        eq: (k: string, v: unknown) => { filtros.push((r) => r[k] === v); return chain; },
        in: (k: string, vs: unknown[]) => { filtros.push((r) => vs.includes(r[k])); return chain; },
        or: (expr: string) => {
          const valores = [...expr.matchAll(/(\w+)\.eq\.(\d+)/g)].map((m) => [m[1], m[2]]);
          if (valores.length) filtros.push((r) => valores.some(([k, v]) => r[k] === v));
          return chain;
        },
        insert: async (row: any) => { inseridos.push({ table, row }); return { error: null }; },
        maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
        then: (done: any) => Promise.resolve({ data: linhas(), error: null }).then(done),
      };
      return chain;
    },
  };
}

test('cliente do celular: o cadastro cujo telefone é o celular vem antes do que só tem o whatsapp', async () => {
  expect((await clienteDoCelular(adminDePedido(), LOJA, '21988875050'))?.id).toBe('c1');
  expect(await clienteDoCelular(adminDePedido(), LOJA, '21911112222')).toBeNull();
});

test('identificação pelo celular: só o primeiro nome e endereços resumidos com identificador opaco', async () => {
  const res = await identificacaoDoCelular(adminDePedido(), LOJA, '21988875050');
  expect(res).toEqual({
    encontrado: true,
    nome: 'Déborah',
    enderecos: [{ id: 'principal', resumo: 'Rua A · Centro' }, { id: E1, resumo: 'Av. B · Lapa' }],
  });
  const texto = JSON.stringify(res);
  for (const dado of ['Calmon', '12', 'apto', 'sala', '20000000', 'praça', 'c1']) expect(texto).not.toContain(dado);
  expect(await identificacaoDoCelular(adminDePedido(), LOJA, '21911112222')).toEqual({ encontrado: false });
});

test('endereço salvo é completado no servidor só se for do cliente daquele celular naquela loja', async () => {
  const admin = adminDePedido();
  const cliente = await clienteDoCelular(admin, LOJA, '21988875050');
  expect(await enderecoSalvoDoCliente(admin, LOJA, cliente, E1)).toEqual({
    cep: '2', logradouro: 'Av. B, 100', numero: '100', complemento: 'sala 1', bairro: 'Lapa', cidade: 'Rio', uf: 'RJ', ponto_referencia: null,
  });
  expect(await enderecoSalvoDoCliente(admin, LOJA, cliente, 'principal')).toEqual({
    cep: '20000000', logradouro: 'Rua A', numero: '12', complemento: 'apto 3', bairro: 'Centro', cidade: 'Rio', uf: 'RJ', ponto_referencia: 'praça',
  });
  await expect(enderecoSalvoDoCliente(admin, LOJA, cliente, E_OUTRO)).rejects.toThrow('Você não tem permissão para isso.');
  await expect(enderecoSalvoDoCliente(admin, 'outra-loja', cliente, E1)).rejects.toThrow('Você não tem permissão para isso.');
  // Minor 6: o principal também confere a loja do cadastro (deposito_id agora é lido).
  expect(cliente.deposito_id).toBe(LOJA);
  await expect(enderecoSalvoDoCliente(admin, 'outra-loja', cliente, 'principal')).rejects.toThrow('Você não tem permissão para isso.');
  await expect(enderecoSalvoDoCliente(admin, LOJA, { ...cliente, logradouro: null }, 'principal')).rejects.toThrow('Você não tem permissão para isso.');
  await expect(enderecoSalvoDoCliente(admin, LOJA, cliente, 'nao-e-uuid')).rejects.toThrow('Você não tem permissão para isso.');
});

// ---- R24: taxa do pedido pelo link calculada no servidor ----
const CONFIG = {
  deposito_id: LOJA, taxa_entrega_padrao: 6, distancia_maxima_km: 0,
  faixa_1_km: 2, faixa_1_taxa: 4, faixa_2_km: 5, faixa_2_taxa: 9, faixa_3_km: 0, faixa_3_taxa: 0,
  cep: '20000001', logradouro: 'Rua da Loja', numero: '1', bairro: 'Centro', cidade: 'Rio', uf: 'RJ',
};
const PRODUTO = '33333333-3333-4333-8333-333333333333';

function pedido(extra: Record<string, unknown>) {
  return { slug: 'loja-slug', celular: '21988875050', itens: [{ produto_id: PRODUTO, quantidade: 2, preco: 10 }],
    taxa_entrega: 0, forma_pagamento: 'pix' as const, troco_para: 0, ...extra };
}
function adminDoEnvio(config: Record<string, unknown> = CONFIG, precoItem?: (args: any) => any) {
  return adminDePedido({
    depositos: [{ id: LOJA, slug: 'loja-slug', ativo: true }],
    produtos: [{ id: PRODUTO, deposito_id: LOJA, ativo: true, mostrar_app: true, vendas_pausada: false, descricao: 'Água', unidade: 'un', preco_venda: 10, preco_loja: 12, categoria_id: null, subcategoria_id: null }],
    categorias: [],
    empresa_config: [config],
  }, precoItem);
}

test('enviarPedidoConvidado com enderecoId grava a taxa do servidor (endereço completo), não a do navegador', async () => {
  const admin = adminDoEnvio();
  const destinos: any[] = [];
  // 3 km pelo endereço completo salvo: faixa 2 (R$ 9); o navegador mandou 0.
  const calcular = async (_origem: any, destino: any) => { destinos.push(destino); return 3; };
  const res = await registrarPedidoConvidado(admin, pedido({ enderecoId: E1, taxa_esperada: 9 }), calcular);
  expect(destinos[0]).toMatchObject({ logradouro: 'Av. B, 100', numero: '100', cep: '2', cidade: 'Rio' });
  const [{ row }] = admin.inseridos.filter((i) => i.table === 'pedidos_app');
  expect(row.taxa_entrega).toBe(9);
  expect(row.total).toBe(29);
  expect(row.cliente_numero).toBe('100');
  expect(res).toEqual({ ok: true, total: 29, taxa_entrega: 9 });
});

test('endereço novo: a taxa também sai do servidor', async () => {
  const admin = adminDoEnvio();
  await registrarPedidoConvidado(admin, pedido({ taxa_entrega: 4, taxa_esperada: 9, endereco: { logradouro: 'Rua Longe', numero: '5', bairro: 'X', cidade: 'Rio', uf: 'RJ' } }), async () => 4.5);
  expect(admin.inseridos.find((i) => i.table === 'pedidos_app')?.row.taxa_entrega).toBe(9);
});

test('fora da área: recusado, sem pedido', async () => {
  const admin = adminDoEnvio();
  await expect(registrarPedidoConvidado(admin, pedido({ enderecoId: E1, taxa_esperada: 9 }), async () => 50)).rejects.toThrow('fora da área');
  expect(admin.inseridos).toEqual([]);
});

test('sem geocodificação: taxa padrão da loja; padrão zero com faixas: a maior faixa; zero só quando a loja não cobra', async () => {
  const nulo = async () => null;
  expect(await taxaDoPedidoConvidado(CONFIG, { logradouro: 'Rua A' }, nulo)).toBe(6);
  expect(await taxaDoPedidoConvidado({ ...CONFIG, taxa_entrega_padrao: 0 }, { logradouro: 'Rua A' }, nulo)).toBe(9);
  // Loja sem faixas nem limite: a taxa padrão vale sem distância (zero = entrega grátis pela loja).
  const semFaixas = { ...CONFIG, faixa_1_km: 0, faixa_2_km: 0, taxa_entrega_padrao: 0 };
  expect(await taxaDoPedidoConvidado(semFaixas, { logradouro: 'Rua A' }, nulo)).toBe(0);
  await expect(taxaDoPedidoConvidado(CONFIG, { logradouro: null }, nulo)).rejects.toThrow('Confirme o endereço');
});

test('verificarTelefoneCadastro (minor 5): limite de 10/min por IP e 5/min por telefone, com a mesma mensagem', async () => {
  const chaves: string[] = [];
  const admin = { ...adminDoEnvio(), rpc: async (fn: string, args: any) => {
    if (fn === 'consumir_limite') { chaves.push(args._chave); return { data: args._chave.startsWith('cel:') ? chaves.filter((c) => c === args._chave).length <= 5 : true, error: null }; }
    return { data: fn === 'cliente_telefone_cadastrado', error: null };
  } };
  const h = new Headers({ 'cf-connecting-ip': '203.0.113.7' });
  for (let i = 0; i < 5; i++) expect(await verificarTelefonePublico(admin, h, 'loja-slug', '21988875050')).toEqual({ cadastrado: true });
  await expect(verificarTelefonePublico(admin, h, 'loja-slug', '21988875050')).rejects.toThrow('Muitas tentativas. Aguarde um minuto e tente de novo.');
  expect(chaves.slice(0, 2)).toEqual(['ip:203.0.113.7:telefone', 'cel:21988875050:telefone']);
});

// ---- R27: a taxa mostrada ao cliente precisa ser a cobrada ----
test('R27: taxa esperada diferente da calculada: recusa com a taxa e o total do servidor, sem gravar nada', async () => {
  const admin = adminDoEnvio();
  const res = await registrarPedidoConvidado(admin, pedido({ enderecoId: E1, taxa_esperada: 4 }), async () => 3);
  expect(res).toMatchObject({ ok: false, taxaMudou: true, taxa_entrega: 9, total: 29 });
  expect((res as any).mensagem).toMatch(/^A taxa de entrega para este endereço é R\$\s9,00\. Confira o total e envie de novo\.$/);
  expect(admin.inseridos).toEqual([]);
});

test('R27: sem taxa esperada (o navegador não conseguiu estimar): o servidor devolve a taxa para o cliente confirmar', async () => {
  const admin = adminDoEnvio();
  const res = await registrarPedidoConvidado(admin, pedido({ enderecoId: E1, taxa_esperada: null }), async () => 3);
  expect(res).toMatchObject({ ok: false, taxaMudou: true, taxa_entrega: 9, total: 29 });
  expect(admin.inseridos).toEqual([]);
});

test('R27: taxa esperada igual (até 0,005): pedido gravado com a taxa e o total', async () => {
  const admin = adminDoEnvio();
  expect(await registrarPedidoConvidado(admin, pedido({ enderecoId: E1, taxa_esperada: 9.004 }), async () => 3))
    .toEqual({ ok: true, total: 29, taxa_entrega: 9 });
  expect(admin.inseridos.filter((i) => i.table === 'pedidos_app').length).toBe(1);
});

// ---- I1 (revisão final): preço zero nunca passa no pedido pelo link ----
test('I1: visitante com preço 0 num produto sem preço de loja (preco_loja = 0): recusado, nada gravado', async () => {
  const SEM_LOJA = '55555555-5555-4555-8555-555555555555';
  const admin = adminDePedido({
    depositos: [{ id: LOJA, slug: 'loja-slug', ativo: true }],
    produtos: [
      { id: PRODUTO, deposito_id: LOJA, ativo: true, mostrar_app: true, vendas_pausada: false, descricao: 'Água', unidade: 'un', preco_venda: 10, preco_loja: 12, categoria_id: null, subcategoria_id: null },
      { id: SEM_LOJA, deposito_id: LOJA, ativo: true, mostrar_app: true, vendas_pausada: false, descricao: 'Gás', unidade: 'un', preco_venda: 110, preco_loja: 0, categoria_id: null, subcategoria_id: null },
    ],
    categorias: [],
    empresa_config: [CONFIG],
  });
  await expect(registrarPedidoConvidado(admin, pedido({ enderecoId: E1, taxa_esperada: 9, itens: [{ produto_id: SEM_LOJA, quantidade: 2, preco: 0 }] }), async () => 3))
    .rejects.toThrow('preço mudou, revise o carrinho');
  expect(admin.inseridos).toEqual([]);
  // O preço de loja real (12) continua aceito.
  expect(await registrarPedidoConvidado(admin, pedido({ enderecoId: E1, taxa_esperada: 9, itens: [{ produto_id: PRODUTO, quantidade: 1, preco: 12 }] }), async () => 3))
    .toEqual({ ok: true, total: 21, taxa_entrega: 9 });
});

// ---- I3 (revisão final): o envio pelo link também tem limite (o erro diz se o celular existe) ----
test('I3: enviar o pedido pelo link conta no limite por IP e celular antes de qualquer consulta ou geocodificação', async () => {
  const base = adminDoEnvio();
  const chaves: string[] = [];
  const admin = { ...base, rpc: async (fn: string, args: any) => {
    if (fn === 'consumir_limite') { chaves.push(args._chave); return { data: true, error: null }; }
    return base.rpc(fn, args);
  } };
  const h = new Headers({ 'cf-connecting-ip': '203.0.113.8' });
  expect(await enviarPedidoConvidadoComLimite(admin, h, pedido({ enderecoId: E1, taxa_esperada: 9 }), async () => 3))
    .toEqual({ ok: true, total: 29, taxa_entrega: 9 });
  expect(chaves).toEqual(['ip:203.0.113.8:envio', 'cel:21988875050:envio']);
});

test('I3: limite do envio estourado: "Muitas tentativas", sem consultar o celular, sem geocodificar, sem gravar', async () => {
  const base = adminDoEnvio();
  const lidas: string[] = [];
  const admin = { ...base,
    rpc: async (fn: string, args: any) => ({ data: fn === 'consumir_limite' ? !String(args._chave).startsWith('cel:') : null, error: null }),
    from: (t: string) => { lidas.push(t); return base.from(t); } };
  let geocodificou = false;
  await expect(enviarPedidoConvidadoComLimite(admin, new Headers(), pedido({ enderecoId: E1, taxa_esperada: 9 }), async () => { geocodificou = true; return 3; }))
    .rejects.toThrow('Muitas tentativas. Aguarde um minuto e tente de novo.');
  expect(lidas).toEqual([]);
  expect(geocodificou).toBe(false);
  expect(base.inseridos).toEqual([]);
});

// ---- Bloco 3: o link aceita escolhas e passa pelo mesmo precificarItensPedido ----
test('link: item com escolhas, embalagem e observação é precificado pelo banco na loja do link', async () => {
  const OPCAO = '99999999-9999-4999-8999-999999999901';
  const EMB = '99999999-9999-4999-8999-999999999902';
  const retrato = { v: 1, preco_base: 10, embalagem: { id: EMB, nome: 'Fardo 6', unidades: 6 }, regra_sabores: null, acrescimo: 2,
    grupos: [{ grupo_id: 'g', nome: 'Extra', tipo: 'comum', valor: 2, opcoes: [{ opcao_id: OPCAO, nome: 'Limão', quantidade: 1, acrescimo: 2, produto_id: null }] }] };
  const admin = adminDoEnvio(CONFIG, (args) => args._embalagem === EMB
    ? { data: { preco_unitario: 56, unidades_estoque: 6, escolhas: retrato }, error: null } : undefined);
  const item = { produto_id: PRODUTO, quantidade: 1, preco: 56, modo_preco: 'deposito' as const, embalagem_id: EMB,
    escolhas: [{ opcao_id: OPCAO, quantidade: 1 }], observacao: 'bem gelada' };
  expect(await registrarPedidoConvidado(admin, pedido({ enderecoId: E1, taxa_esperada: 9, itens: [item] }), async () => 3))
    .toEqual({ ok: true, total: 65, taxa_entrega: 9 });
  expect(admin.rpcs.find((r) => r.fn === 'item_preco_calcular')?.args).toEqual({
    _deposito: LOJA, _produto: PRODUTO, _modo_preco: 'deposito', _escolhas: [{ opcao_id: OPCAO, quantidade: 1 }], _embalagem: EMB });
  expect(admin.inseridos.find((i) => i.table === 'pedidos_app')?.row.itens).toEqual([{
    produto_id: PRODUTO, descricao: 'Água', unidade: 'un', quantidade: 1, preco: 56, modo_preco: 'deposito',
    embalagem_id: EMB, unidades_estoque: 6, escolhas: retrato, observacao: 'bem gelada' }]);
  // Preço que o navegador forjou (sem o acréscimo): recusado, nada gravado.
  const forjado = adminDoEnvio(CONFIG, (args) => args._embalagem === EMB
    ? { data: { preco_unitario: 56, unidades_estoque: 6, escolhas: retrato }, error: null } : undefined);
  await expect(registrarPedidoConvidado(forjado, pedido({ enderecoId: E1, taxa_esperada: 9, itens: [{ ...item, preco: 54 }] }), async () => 3))
    .rejects.toThrow('Água: o preço mudou, revise o carrinho.');
  expect(forjado.inseridos).toEqual([]);
});
