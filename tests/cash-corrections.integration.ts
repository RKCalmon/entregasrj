// Run with: bun tests/cash-corrections.integration.ts (SUPABASE_DB_URL required).
// Every fixture and mutation is rolled back; existing operational records are untouched.
import postgres from "postgres";
import { strict as assert } from "node:assert";

const url = process.env["SUPABASE_DB_URL"];
if (!url) throw new Error("SUPABASE_DB_URL is required for integration checks");
const db = postgres(url, { max: 1 });
try {
  await db.begin(async (tx) => {
    const [operator] = await tx`select id,deposito_ativo_id from public.profiles where cpf='12553244738'`;
    assert.ok(operator);
    const dep = crypto.randomUUID(), other = crypto.randomUUID(), product = crypto.randomUUID(), session = crypto.randomUUID(), sale = crypto.randomUUID(), client = crypto.randomUUID();
    await tx`insert into public.depositos(id,nome,slug) values(${dep},'Teste isolado de correção',${'correcao-'+dep}),(${other},'Outro teste isolado',${'correcao-'+other})`;
    await tx`insert into public.usuario_depositos(user_id,deposito_id) values(${operator.id},${dep})`;
    await tx`update public.profiles set deposito_ativo_id=${dep} where id=${operator.id}`;
    await tx`insert into public.caixa_sessoes(id,aberto_por,deposito_id,valor_abertura,status) values(${session},${operator.id},${dep},100,'aberta')`;
    await tx`insert into public.produtos(id,descricao,deposito_id,estoque_atual) values(${product},'Produto teste',${dep},8)`;
    await tx`insert into public.clientes(id,nome,deposito_id) values(${client},'Cliente teste',${dep})`;
    await tx`insert into public.vendas(id,tipo,status,sessao_caixa_id,deposito_id,subtotal,total,forma_pagamento) values(${sale},'balcao','finalizada',${session},${dep},20,20,'dinheiro')`;
    await tx`insert into public.venda_itens(venda_id,produto_id,quantidade,preco_unitario,deposito_id) values(${sale},${product},2,10,${dep})`;
    await tx`insert into public.caixa_movimentos(sessao_id,tipo,valor,venda_id,deposito_id) values(${session},'venda',20,${sale},${dep})`;
    async function grant(id: string, kind: string, action: string) {
      const token = crypto.randomUUID();
      await tx`insert into public.caixa_autorizacoes(token_hash,operador_id,responsavel_id,deposito_id,registro_id,tipo,acao,versao) values(${token},${operator.id},${operator.id},${dep},${id},${kind},${action},public.caixa_registro_versao(${kind},${id},${dep}))`;
      return token;
    }
    async function apply(token: string, data: unknown, depot = dep) {
      return tx`select public.caixa_corrigir_autorizado(${token},${operator.id},${depot},${tx.json(data as any)},'Teste com reversão automática')`;
    }
    const patch = { itens: [{ produto_id: product, quantidade: 3, preco_unitario: 12 }], cliente_id: client, forma_pagamento: 'fiado', desconto: 1, taxa_entrega: 0, servico: false, valor_recebido: null, observacoes: '' };
    const first = await grant(sale,'venda','editar');
    await apply(first,patch);
    const [stock] = await tx`select estoque_atual from public.produtos where id=${product}`;
    assert.equal(Number(stock.estoque_atual),7);
    const [value] = await tx`select total from public.vendas where id=${sale}`;
    assert.equal(Number(value.total),35);
    const [debt] = await tx`select sum(case when tipo='debito' then valor else -valor end) saldo from public.cliente_lancamentos where venda_id=${sale}`;
    assert.equal(Number(debt.saldo),35);
    assert.equal((await tx`select id from public.caixa_movimentos where venda_id=${sale}`).length,0);
    await tx.savepoint(async (sp) => {
      try { await sp`select public.caixa_corrigir_autorizado(${first},${operator.id},${dep},${sp.json(patch)},'Não deve repetir')`; assert.fail('replay accepted'); }
      catch (e) { assert.match(String(e),/Autorização inválida/); throw new Error('expected rollback'); }
    }).catch((e) => assert.equal(e.message,'expected rollback'));
    const cross = await grant(sale,'venda','editar');
    await tx.savepoint(async (sp) => {
      try { await sp`select public.caixa_corrigir_autorizado(${cross},${operator.id},${other},${sp.json(patch)},'Outro depósito')`; assert.fail('cross-depot accepted'); }
      catch (e) { assert.match(String(e),/Autorização inválida/); throw new Error('expected rollback'); }
    }).catch((e) => assert.equal(e.message,'expected rollback'));
    await apply(await grant(sale,'venda','excluir'),null);
    assert.equal(Number((await tx`select estoque_atual from public.produtos where id=${product}`)[0].estoque_atual),10);
    assert.equal((await tx`select status from public.vendas where id=${sale}`)[0].status,'cancelada');
    assert.equal(Number((await tx`select sum(case when tipo='debito' then valor else -valor end) saldo from public.cliente_lancamentos where venda_id=${sale}`)[0].saldo),0);
    const ledger = crypto.randomUUID(), movement = crypto.randomUUID();
    await tx`insert into public.cliente_lancamentos(id,cliente_id,tipo,valor,deposito_id) values(${ledger},${client},'credito',10,${dep})`;
    await tx`insert into public.caixa_movimentos(id,sessao_id,tipo,valor,deposito_id,cliente_lancamento_id) values(${movement},${session},'entrada',10,${dep},${ledger})`;
    await apply(await grant(movement,'movimento','editar'),{ tipo:'entrada',valor:15,descricao:'Correção recebimento' });
    assert.equal(Number((await tx`select valor from public.cliente_lancamentos where id=${ledger}`)[0].valor),15);
    await apply(await grant(movement,'movimento','excluir'),null);
    assert.equal((await tx`select id from public.cliente_lancamentos where id=${ledger}`).length,0);
    assert.equal((await tx`select id from public.caixa_auditoria where deposito_id=${dep}`).length,4);
    console.log('PASS: sale totals, stock delta/restoration, fiado, cash, supervisor audit, single-use authorization and depot isolation');
    throw new Error('ROLLBACK_TEST_FIXTURES');
  });
} catch (e) { if (!(e instanceof Error) || e.message !== 'ROLLBACK_TEST_FIXTURES') throw e; }
finally { await db.end(); }