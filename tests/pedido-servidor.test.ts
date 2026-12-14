import { expect, test } from 'bun:test';
import { conferirItensPedido, meuCadastroDeEquipe, meuSolicitantePedido, registrarPedidoCliente } from '../src/lib/pedido.server';

/**
 * Task 8: pedido do cliente logado pelo servidor. As conferências do pedido pelo link
 * (loja, permissão, disponibilidade, preço, adicionais, taxa calculada no servidor e
 * confirmada pelo cliente, R24/R27/R28) valem também para quem está logado.
 */

const LOJA = '00000000-0000-4000-8000-0000000000a1';
const OUTRA = '00000000-0000-4000-8000-0000000000a2';
const USUARIO = '00000000-0000-4000-8000-0000000000c1';
const AGUA = '33333333-3333-4333-8333-333333333333';
const COPO = '44444444-4444-4444-8444-444444444444';
const E1 = '11111111-1111-4111-8111-111111111111';
const E_OUTRO = '22222222-2222-4222-8222-222222222222';

const PRODUTOS = [
  // preco_venda = preço "deposito" (natural, sem gelo); preco_loja = preço "loja" (gelada).
  { id: AGUA, descricao: 'Água', unidade: 'un', preco_venda: 10, preco_loja: 12, categoria_id: 'cat', subcategoria_id: null },
  { id: COPO, descricao: 'Copo', unidade: 'un', preco_venda: 1, preco_loja: 1, categoria_id: 'cat', subcategoria_id: 'sub' },
];

// ---- conferirItensPedido (conferência pura) ----
test('preço diferente dos dois preços do produto: erro "preço mudou, revise o carrinho"', () => {
  expect(() => conferirItensPedido([{ produto_id: AGUA, quantidade: 1, preco: 11 }], PRODUTOS))
    .toThrow('preço mudou, revise o carrinho');
});

test('item gelado com o preço natural continua aceito (o spec deixa para o Bloco 3)', () => {
  // Gelada é a tag de preço "loja" (12); o carrinho veio com o preço natural (10).
  const itens = conferirItensPedido([{ produto_id: AGUA, quantidade: 2, preco: 10 }], PRODUTOS);
  expect(itens).toEqual([{ produto_id: AGUA, descricao: 'Água', unidade: 'un', quantidade: 2, preco: 10 }]);
  // E o sem gelo com o preço da loja, idem.
  expect(conferirItensPedido([{ produto_id: AGUA, quantidade: 1, preco: 12, sem_gelo: true }], PRODUTOS)[0])
    .toMatchObject({ preco: 12, sem_gelo: true });
});

test('produto fora da lista da loja e adicional sem principal válido: recusados', () => {
  expect(() => conferirItensPedido([{ produto_id: E_OUTRO, quantidade: 1, preco: 1 }], PRODUTOS))
    .toThrow('não está mais disponível');
  expect(() => conferirItensPedido([{ produto_id: COPO, quantidade: 1, preco: 1, produto_principal_id: COPO }], PRODUTOS))
    .toThrow('adicional não pertence');
  expect(conferirItensPedido([{ produto_id: COPO, quantidade: 1, preco: 1, produto_principal_id: AGUA }], PRODUTOS)[0])
    .toMatchObject({ produto_principal_id: AGUA, produto_principal_descricao: 'Água' });
});

// ---- registrarPedidoCliente (enviarPedidoCliente) ----
const CONFIG = {
  deposito_id: LOJA, taxa_entrega_padrao: 6, distancia_maxima_km: 0,
  faixa_1_km: 2, faixa_1_taxa: 4, faixa_2_km: 5, faixa_2_taxa: 9, faixa_3_km: 0, faixa_3_taxa: 0,
  cep: '20000001', logradouro: 'Rua da Loja', numero: '1', bairro: 'Centro', cidade: 'Rio', uf: 'RJ',
};

function adminFalso(opcoes: { nivel?: string | null; niveis?: Record<string, string | null>; tabelas?: Record<string, any[]>; falhas?: string[] } = {}) {
  const inseridos: Array<{ table: string; row: any }> = [];
  const atualizados: Array<{ table: string; row: any; filtros: Record<string, unknown> }> = [];
  const falhas = new Set(opcoes.falhas ?? []);
  const t: Record<string, any[]> = {
    depositos: [{ id: LOJA, slug: 'loja', ativo: true }, { id: OUTRA, slug: 'outra', ativo: true }],
    produtos: PRODUTOS.map((p) => ({ ...p, deposito_id: LOJA, ativo: true, mostrar_app: true, vendas_pausada: false })),
    categorias: [],
    empresa_config: [CONFIG],
    clientes: [
      { id: 'cli-1', deposito_id: LOJA, ativo: true, portal_usuario_id: USUARIO, nome: 'Ana Souza', telefone: '21988887777', whatsapp: null,
        cep: '20000000', logradouro: 'Rua A', numero: '12', complemento: 'apto 3', bairro: 'Centro', cidade: 'Rio', uf: 'RJ', ponto_referencia: 'praça',
        pode_pedir_app: true, created_at: '2021-01-01' },
    ],
    cliente_enderecos: [
      { id: E1, cliente_id: 'cli-1', deposito_id: LOJA, cep: '2', logradouro: 'Av. B, 100', numero: '100', complemento: 'sala 1', bairro: 'Lapa', cidade: 'Rio', uf: 'RJ', ponto_referencia: null },
      { id: E_OUTRO, cliente_id: 'cli-outro', deposito_id: LOJA, cep: '3', logradouro: 'Rua X', numero: '1', complemento: null, bairro: 'Y', cidade: 'Rio', uf: 'RJ', ponto_referencia: null },
    ],
    funcionarios: [
      { id: 'func-1', deposito_id: LOJA, ativo: true, user_id: USUARIO, nome: 'Bruno Lima', telefone: '21977776666', whatsapp: null, cpf: '12345678901',
        email: null, cargo_id: 'cargo', cep: '20000002', logradouro: 'Rua do Entregador', numero: '7', complemento: null, bairro: 'Tijuca', cidade: 'Rio', uf: 'RJ', created_at: '2020-01-01' },
    ],
    usuario_depositos: [{ user_id: USUARIO, deposito_id: LOJA }, { user_id: USUARIO, deposito_id: OUTRA }],
    ...(opcoes.tabelas ?? {}),
  };
  const rpcs: Array<{ fn: string; args: any }> = [];
  const selects: Array<{ table: string; cols: string }> = [];
  return {
    inseridos,
    atualizados,
    rpcs,
    selects,
    rpc: async (fn: string, args: any) => {
      rpcs.push({ fn, args });
      if (falhas.has(fn)) return { data: null, error: { message: 'falha' } };
      if (fn === 'entregas_disponiveis') return { data: true, error: null };
      if (fn === 'nivel_usuario') {
        if (opcoes.niveis && args._deposito_id in opcoes.niveis) return { data: opcoes.niveis[args._deposito_id], error: null };
        return { data: opcoes.nivel === undefined ? 'cliente' : opcoes.nivel, error: null };
      }
      return { data: null, error: null };
    },
    from(table: string) {
      const filtros: Array<(r: any) => boolean> = [];
      const linhas = () => (t[table] ?? []).filter((r) => filtros.every((f) => f(r)));
      const chain: any = {
        select: (cols: string) => { selects.push({ table, cols }); return chain; }, order: () => chain, limit: () => chain,
        eq: (k: string, v: unknown) => { filtros.push((r) => r[k] === v); return chain; },
        in: (k: string, vs: unknown[]) => { filtros.push((r) => vs.includes(r[k])); return chain; },
        or: () => chain,
        insert: async (row: any) => { inseridos.push({ table, row }); return { error: null }; },
        update: (row: any) => {
          const filtrosUpd: Record<string, unknown> = {};
          atualizados.push({ table, row, filtros: filtrosUpd });
          const upd: any = { eq: (k: string, v: unknown) => { filtrosUpd[k] = v; return upd; }, then: (done: any) => Promise.resolve({ error: null }).then(done) };
          return upd;
        },
        maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
        then: (done: any) => Promise.resolve(falhas.has(table) ? { data: null, error: { message: 'falha' } } : { data: linhas(), error: null }).then(done),
      };
      return chain;
    },
  };
}

function pedido(extra: Record<string, unknown> = {}) {
  return {
    depositoId: LOJA, itens: [{ produto_id: AGUA, quantidade: 2, preco: 10 }],
    formaPagamento: 'pix' as const, trocoPara: 0, taxaEsperada: 9, ...extra,
  };
}
const tresKm = async () => 3;

test('cliente logado: grava a taxa do servidor (endereço salvo completo), o cadastro dele e o aviso do app', async () => {
  const admin = adminFalso();
  const destinos: any[] = [];
  const res = await registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: E1 }), async (_o, d) => { destinos.push(d); return 3; });
  expect(destinos[0]).toMatchObject({ logradouro: 'Av. B, 100', numero: '100', cep: '2' });
  const [{ row }] = admin.inseridos.filter((i) => i.table === 'pedidos_app');
  expect(row).toMatchObject({
    deposito_id: LOJA, cliente_id: 'cli-1', cliente_nome: 'Ana Souza', cliente_telefone: '21988887777',
    cliente_logradouro: 'Av. B, 100', cliente_numero: '100', taxa_entrega: 9, total: 29, status: 'pendente', forma_pagamento: 'pix', troco_para: 0,
  });
  const aviso = admin.inseridos.find((i) => i.table === 'notificacoes')?.row;
  expect(aviso).toMatchObject({ deposito_id: LOJA, tipo: 'novo_pedido_app', titulo: 'Novo pedido pelo App' });
  expect(aviso.mensagem).toMatch(/^Ana Souza enviou um pedido de R\$\s29,00 \(PIX\)\.$/);
  expect(res).toEqual({ ok: true, total: 29, taxa_entrega: 9 });
});

test('cliente logado: a taxa que o navegador mandaria (4) não vale; diferente da calculada, volta taxaMudou sem gravar', async () => {
  const admin = adminFalso();
  const res = await registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: 'principal', taxaEsperada: 4 }), tresKm);
  expect(res).toMatchObject({ ok: false, taxaMudou: true, taxa_entrega: 9, total: 29 });
  expect((res as any).mensagem).toMatch(/^A taxa de entrega para este endereço é R\$\s9,00\. Confira o total e envie de novo\.$/);
  expect(admin.inseridos).toEqual([]);
});

test('cliente logado: endereço salvo de outro cliente é recusado', async () => {
  const admin = adminFalso();
  await expect(registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: E_OUTRO }), tresKm)).rejects.toThrow('Você não tem permissão para isso.');
  expect(admin.inseridos).toEqual([]);
});

test('cliente logado: preço mudado é recusado no servidor', async () => {
  const admin = adminFalso();
  await expect(registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: E1, itens: [{ produto_id: AGUA, quantidade: 1, preco: 5 }] }), tresKm))
    .rejects.toThrow('preço mudou, revise o carrinho');
  expect(admin.inseridos).toEqual([]);
});

test('cliente sem permissão de pedir pelo app (e sem equipe): recusado', async () => {
  const admin = adminFalso({ tabelas: { funcionarios: [], clientes: [{ id: 'cli-1', deposito_id: LOJA, ativo: true, portal_usuario_id: USUARIO, nome: 'Ana', logradouro: 'Rua A', pode_pedir_app: false }] } });
  await expect(registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: 'principal' }), tresKm)).rejects.toThrow('pedido pelo app não está habilitada');
});

const SO_EQUIPE = { tabelas: { clientes: [] as any[] } };

test('R30: entregador que também é cliente na loja pede como cliente, com cliente_id e os endereços extras dele', async () => {
  // nivel_usuario dá "entregador" (o funcionário vence no nível), mas quem pede é o cliente.
  const admin = adminFalso({ nivel: 'entregador' });
  const res = await registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: E1 }), tresKm);
  expect(res).toEqual({ ok: true, total: 29, taxa_entrega: 9 });
  expect(admin.inseridos.find((i) => i.table === 'pedidos_app')?.row).toMatchObject({ cliente_id: 'cli-1', cliente_nome: 'Ana Souza', cliente_logradouro: 'Av. B, 100' });
  // A tela recebe o mesmo: cliente, endereço principal do cliente e os extras dele.
  const tela = await meuSolicitantePedido(adminFalso({ nivel: 'entregador' }), USUARIO, LOJA);
  expect(tela).toMatchObject({ ok: true, tipo: 'cliente', nome: 'Ana Souza', principal: { logradouro: 'Rua A', numero: '12' } });
  expect((tela as any).extras).toEqual([{ id: E1, rotulo: null, cep: '2', logradouro: 'Av. B, 100', numero: '100', complemento: 'sala 1', bairro: 'Lapa', cidade: 'Rio', uf: 'RJ', ponto_referencia: null }]);
});

test('R30: só funcionário → pede como funcionário com o endereço do cadastro da equipe', async () => {
  const admin = adminFalso({ nivel: 'entregador', ...SO_EQUIPE });
  const destinos: any[] = [];
  const res = await registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: 'principal' }), async (_o, d) => { destinos.push(d); return 3; });
  expect(destinos[0]).toMatchObject({ logradouro: 'Rua do Entregador', numero: '7', bairro: 'Tijuca' });
  const [{ row }] = admin.inseridos.filter((i) => i.table === 'pedidos_app');
  expect(row).toMatchObject({ cliente_id: null, cliente_nome: 'Bruno Lima', cliente_telefone: '21977776666', cliente_logradouro: 'Rua do Entregador', taxa_entrega: 9 });
  expect(res).toEqual({ ok: true, total: 29, taxa_entrega: 9 });
  // Funcionário não tem endereços extras: um id de cliente_enderecos é recusado.
  await expect(registrarPedidoCliente(adminFalso({ nivel: 'equipe', ...SO_EQUIPE }), USUARIO, pedido({ enderecoId: E1 }), tresKm)).rejects.toThrow('Você não tem permissão para isso.');
  expect(await meuSolicitantePedido(adminFalso({ nivel: 'equipe', ...SO_EQUIPE }), USUARIO, LOJA))
    .toMatchObject({ ok: true, tipo: 'funcionario', nome: 'Bruno Lima', principal: { logradouro: 'Rua do Entregador' }, extras: [] });
});

test('R30: cliente sem permissão de app mas funcionário ativo → pede como funcionário', async () => {
  const admin = adminFalso({ nivel: 'equipe', tabelas: { clientes: [{ id: 'cli-1', deposito_id: LOJA, ativo: true, portal_usuario_id: USUARIO, nome: 'Ana', logradouro: 'Rua A', pode_pedir_app: false }] } });
  await registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: 'principal' }), tresKm);
  expect(admin.inseridos.find((i) => i.table === 'pedidos_app')?.row).toMatchObject({ cliente_id: null, cliente_nome: 'Bruno Lima' });
});

test('funcionário com endereço novo: a taxa sai do servidor sobre o endereço informado, nada é salvo na lista', async () => {
  const admin = adminFalso({ nivel: 'equipe', ...SO_EQUIPE });
  await registrarPedidoCliente(admin, USUARIO, pedido({ endereco: { logradouro: 'Rua Nova', numero: '5', bairro: 'X', cidade: 'Rio', uf: 'RJ' }, salvarEndereco: { rotulo: 'Casa' } }), async () => 4.5);
  expect(admin.inseridos.find((i) => i.table === 'pedidos_app')?.row).toMatchObject({ cliente_logradouro: 'Rua Nova', taxa_entrega: 9, cliente_id: null });
  expect(admin.inseridos.find((i) => i.table === 'cliente_enderecos')).toBeUndefined();
});

test('cliente com endereço novo: salvo na lista dele só depois do pedido gravado (não na recusa da taxa)', async () => {
  const novo = { logradouro: 'Rua Nova', numero: '5', bairro: 'X', cidade: 'Rio', uf: 'RJ', cep: '20000009', ponto_referencia: 'esquina' };
  const recusado = adminFalso();
  await registrarPedidoCliente(recusado, USUARIO, pedido({ endereco: novo, salvarEndereco: { rotulo: 'Casa' }, taxaEsperada: 4 }), async () => 4.5);
  expect(recusado.inseridos).toEqual([]);
  const admin = adminFalso();
  await registrarPedidoCliente(admin, USUARIO, pedido({ endereco: novo, salvarEndereco: { rotulo: 'Casa' } }), async () => 4.5);
  expect(admin.inseridos.find((i) => i.table === 'cliente_enderecos')?.row).toEqual({
    cliente_id: 'cli-1', deposito_id: LOJA, rotulo: 'Casa', cep: '20000009', logradouro: 'Rua Nova', numero: '5', complemento: null,
    bairro: 'X', cidade: 'Rio', uf: 'RJ', ponto_referencia: 'esquina',
  });
});

test('sem nível na loja do pedido: "Você não tem permissão para isso."; nenhum cadastro: idem', async () => {
  const admin = adminFalso({ nivel: null });
  await expect(registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: 'principal' }), tresKm)).rejects.toThrow('Você não tem permissão para isso.');
  expect(admin.inseridos).toEqual([]);
  expect(admin.atualizados).toEqual([]);
  const semNada = adminFalso({ nivel: 'cliente', tabelas: { clientes: [], funcionarios: [] } });
  await expect(registrarPedidoCliente(semNada, USUARIO, pedido({ enderecoId: 'principal' }), tresKm)).rejects.toThrow('Você não tem permissão para isso.');
  expect(await meuSolicitantePedido(adminFalso({ nivel: null }), USUARIO, LOJA)).toEqual({ ok: false, mensagem: 'Você não tem permissão para isso.' });
});

test('cadastro de cliente inativo (e sem equipe): mensagem própria, na tela e no envio', async () => {
  const inativo = { tabelas: { clientes: [{ id: 'cli-1', deposito_id: LOJA, ativo: false, portal_usuario_id: USUARIO, nome: 'Ana', logradouro: 'Rua A', pode_pedir_app: true }], funcionarios: [] } };
  await expect(registrarPedidoCliente(adminFalso(inativo), USUARIO, pedido({ enderecoId: 'principal' }), tresKm))
    .rejects.toThrow('Seu cadastro nesta loja está inativo. Fale com a loja.');
  expect(await meuSolicitantePedido(adminFalso(inativo), USUARIO, LOJA)).toEqual({ ok: false, mensagem: 'Seu cadastro nesta loja está inativo. Fale com a loja.' });
});

test('R31: pedido para a loja do carrinho com outra loja ativa: autorizado pelo nível nela, e ela vira a loja ativa', async () => {
  const admin = adminFalso();
  const res = await registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: 'principal' }), tresKm);
  expect(res.ok).toBe(true);
  expect(admin.rpcs.find((r) => r.fn === 'nivel_usuario')?.args).toEqual({ _user_id: USUARIO, _deposito_id: LOJA });
  expect(admin.rpcs.find((r) => r.fn === 'deposito_ativo')).toBeUndefined();
  expect(admin.atualizados).toEqual([{ table: 'profiles', row: { deposito_ativo_id: LOJA }, filtros: { id: USUARIO } }]);
  // Recusa da taxa (nada gravado): a loja ativa não muda.
  const recusa = adminFalso();
  await registrarPedidoCliente(recusa, USUARIO, pedido({ enderecoId: 'principal', taxaEsperada: 1 }), tresKm);
  expect(recusa.atualizados).toEqual([]);
  // Sem vínculo com a loja: o pedido vale, mas a loja ativa não é trocada para ela.
  const semVinculo = adminFalso({ tabelas: { usuario_depositos: [] } });
  expect((await registrarPedidoCliente(semVinculo, USUARIO, pedido({ enderecoId: 'principal' }), tresKm)).ok).toBe(true);
  expect(semVinculo.atualizados).toEqual([]);
});

test('falha de leitura do banco vira "Não foi possível conferir o pedido. Tente de novo." (não "fechado" ou "indisponível")', async () => {
  for (const falha of ['entregas_disponiveis', 'produtos', 'categorias']) {
    const admin = adminFalso({ falhas: [falha] });
    await expect(registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: 'principal' }), tresKm))
      .rejects.toThrow('Não foi possível conferir o pedido. Tente de novo.');
    expect(admin.inseridos).toEqual([]);
  }
});

test('meuCadastroDeEquipe: o próprio cadastro da equipe na loja, sem e-mail nem cargo_id; cliente não recebe nada', async () => {
  const admin = adminFalso({ nivel: 'entregador' });
  const f = await meuCadastroDeEquipe(admin, USUARIO, LOJA);
  expect(f).toMatchObject({ id: 'func-1', nome: 'Bruno Lima', logradouro: 'Rua do Entregador' });
  const colunas = admin.selects.find((x) => x.table === 'funcionarios')!.cols.split(',').map((c) => c.trim());
  expect(colunas).not.toContain('email');
  expect(colunas).not.toContain('cargo_id');
  expect(colunas).toContain('cargos(nome)');
  expect(await meuCadastroDeEquipe(adminFalso({ nivel: 'cliente' }), USUARIO, LOJA)).toBeNull();
  expect(await meuCadastroDeEquipe(adminFalso({ nivel: null }), USUARIO, LOJA)).toBeNull();
});

// ---- I1 (revisão final): preço zero nunca passa, nem quando o produto não tem preço de loja ----
const SEM_LOJA = '55555555-5555-4555-8555-555555555555';
const PRODUTOS_SEM_LOJA = [
  ...PRODUTOS,
  // preco_loja é NOT NULL DEFAULT 0: produto sem preço de loja tem preco_loja = 0.
  { id: SEM_LOJA, descricao: 'Gás', unidade: 'un', preco_venda: 110, preco_loja: 0, categoria_id: 'cat', subcategoria_id: null },
];

test('I1: preço 0 é recusado quando o produto não tem preço de loja (preco_loja = 0)', () => {
  expect(() => conferirItensPedido([{ produto_id: SEM_LOJA, quantidade: 1, preco: 0 }], PRODUTOS_SEM_LOJA))
    .toThrow('preço mudou, revise o carrinho');
  // O preço real (do estabelecimento) continua aceito.
  expect(conferirItensPedido([{ produto_id: SEM_LOJA, quantidade: 1, preco: 110 }], PRODUTOS_SEM_LOJA)[0]).toMatchObject({ preco: 110 });
  // E um preço de loja de verdade também.
  expect(conferirItensPedido([{ produto_id: AGUA, quantidade: 1, preco: 12 }], PRODUTOS_SEM_LOJA)[0]).toMatchObject({ preco: 12 });
});

test('I1: cliente logado com preço 0 num produto sem preço de loja: recusado no servidor, nada gravado', async () => {
  const admin = adminFalso({ tabelas: {
    produtos: PRODUTOS_SEM_LOJA.map((p) => ({ ...p, deposito_id: LOJA, ativo: true, mostrar_app: true, vendas_pausada: false })),
  } });
  await expect(registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: E1, itens: [{ produto_id: SEM_LOJA, quantidade: 3, preco: 0 }] }), tresKm))
    .rejects.toThrow('preço mudou, revise o carrinho');
  expect(admin.inseridos).toEqual([]);
  // O preço de loja real continua aceito.
  const ok = await registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: E1, itens: [{ produto_id: AGUA, quantidade: 1, preco: 12 }], taxaEsperada: 9 }), tresKm);
  expect(ok).toEqual({ ok: true, total: 21, taxa_entrega: 9 });
});

// ---- R31 estreitado (revisão final): o pedido não tira da loja ativa quem é da equipe nela ----
test('R31: com a loja ativa onde é da equipe, o pedido como cliente em outra loja não troca a loja ativa', async () => {
  for (const nivel of ['admin', 'gerente', 'equipe', 'entregador']) {
    const admin = adminFalso({ niveis: { [OUTRA]: nivel, [LOJA]: 'cliente' }, tabelas: { profiles: [{ id: USUARIO, deposito_ativo_id: OUTRA }] } });
    expect((await registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: 'principal' }), tresKm)).ok).toBe(true);
    expect(admin.atualizados).toEqual([]);
  }
});

test('R31: com a loja ativa onde é só cliente (ou sem nível), o pedido troca a loja ativa para a do pedido', async () => {
  for (const nivel of ['cliente', null]) {
    const admin = adminFalso({ niveis: { [OUTRA]: nivel, [LOJA]: 'cliente' }, tabelas: { profiles: [{ id: USUARIO, deposito_ativo_id: OUTRA }] } });
    expect((await registrarPedidoCliente(admin, USUARIO, pedido({ enderecoId: 'principal' }), tresKm)).ok).toBe(true);
    expect(admin.atualizados).toEqual([{ table: 'profiles', row: { deposito_ativo_id: LOJA }, filtros: { id: USUARIO } }]);
  }
});
