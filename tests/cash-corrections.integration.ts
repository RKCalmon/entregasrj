import { createClient } from '@supabase/supabase-js';
import { strict as assert } from 'node:assert';
// Requires an isolated test fixture JSON in CASH_CORRECTION_FIXTURE and service access.
// Never point this test at an operational depot.
const raw=process.env['CASH_CORRECTION_FIXTURE'];
if(!raw) throw Error('Create an isolated fixture and supply CASH_CORRECTION_FIXTURE');
const f=JSON.parse(raw);
const key=process.env.SUPABASE_SERVICE_ROLE_KEY??'';
const c=createClient(process.env.SUPABASE_URL??'',key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>{const h=new Headers(init?.headers);if(key.startsWith('sb_')&&h.get('Authorization')===`Bearer ${key}`)h.delete('Authorization');h.set('apikey',key);return fetch(input,{...init,headers:h});}}});
async function ok(r:any){if(r.error)throw Error(r.error.message);return r.data;}
assert.equal(Number((await ok(await c.from('produtos').select('estoque_atual').eq('id',f.productId).single())).estoque_atual),10);
assert.equal((await ok(await c.from('vendas').select('status').eq('id',f.saleId).single())).status,'cancelada');
console.log('PASS: finalized-sale correction restores stock to 10');
const customer=(await ok(await c.from('clientes').select('id').eq('deposito_id',f.depotId).single())).id;
const session=(await ok(await c.from('caixa_sessoes').select('id').eq('deposito_id',f.depotId).single())).id;
const sale=await ok(await c.from('vendas').insert({tipo:'balcao',status:'finalizada',deposito_id:f.depotId,sessao_caixa_id:session,cliente_id:customer,subtotal:20,total:20,forma_pagamento:'fiado'}).select('id').single());
await ok(await c.from('produtos').update({estoque_atual:8}).eq('id',f.productId));
await ok(await c.from('venda_itens').insert({venda_id:sale.id,produto_id:f.productId,quantidade:2,preco_unitario:10,deposito_id:f.depotId}));
await ok(await c.from('cliente_lancamentos').insert({cliente_id:customer,venda_id:sale.id,tipo:'debito',valor:20,deposito_id:f.depotId}));
// Since 0059 each finalized sale has its payment parts; 0062 reverses them (venda_estornar).
await ok(await c.from('venda_pagamentos').insert({venda_id:sale.id,deposito_id:f.depotId,forma:'fiado',valor:20}));
async function token(id:string,kind:string,action:string){const hash=crypto.randomUUID();const version=await ok(await c.rpc('caixa_registro_versao',{_tipo:kind,_id:id,_deposito_id:f.depotId}));await ok(await c.from('caixa_autorizacoes').insert({token_hash:hash,operador_id:f.userId,responsavel_id:f.userId,deposito_id:f.depotId,registro_id:id,tipo:kind,acao:action,versao:version}));return hash;}
async function apply(t:string,data:any){return c.rpc('caixa_corrigir_autorizado',{_token_hash:t,_operador_id:f.userId,_deposito_id:f.depotId,_dados:data,_motivo:'Teste integrado temporário'});}
const patch={itens:[{produto_id:f.productId,quantidade:3,preco_unitario:12}],cliente_id:customer,pagamentos:[{forma:'fiado',valor:35}],desconto:1,taxa_entrega:0,servico:false,observacoes:''};
const t=await token(sale.id,'venda','editar');await ok(await apply(t,patch));
assert.ok((await apply(t,patch)).error,'used token must fail');
assert.equal(Number((await ok(await c.from('produtos').select('estoque_atual').eq('id',f.productId).single())).estoque_atual),7);
const entries=await ok(await c.from('cliente_lancamentos').select('tipo,valor').eq('venda_id',sale.id));assert.equal(entries.reduce((s:number,r:any)=>s+(r.tipo==='debito'?1:-1)*Number(r.valor),0),35);
const bad=await token(sale.id,'venda','editar');const res=await c.rpc('caixa_corrigir_autorizado',{_token_hash:bad,_operador_id:f.userId,_deposito_id:crypto.randomUUID(),_dados:patch,_motivo:'Outro depósito'});assert.ok(res.error);
await ok(await apply(await token(sale.id,'venda','excluir'),null));
const zero=await ok(await c.from('cliente_lancamentos').select('tipo,valor').eq('venda_id',sale.id));assert.equal(zero.reduce((s:number,r:any)=>s+(r.tipo==='debito'?1:-1)*Number(r.valor),0),0);
assert.equal(Number((await ok(await c.from('produtos').select('estoque_atual').eq('id',f.productId).single())).estoque_atual),10);
const ledger=await ok(await c.from('cliente_lancamentos').insert({cliente_id:customer,tipo:'credito',valor:10,deposito_id:f.depotId}).select('id').single());
const mov=await ok(await c.from('caixa_movimentos').insert({sessao_id:session,tipo:'entrada',valor:10,deposito_id:f.depotId,cliente_lancamento_id:ledger.id}).select('id').single());
await ok(await apply(await token(mov.id,'movimento','editar'),{tipo:'entrada',valor:15,descricao:'Recebimento corrigido'}));
// 0062: corrections only add compensating entries; the original credit keeps its value.
assert.equal(Number((await ok(await c.from('cliente_lancamentos').select('valor').eq('id',ledger.id).single())).valor),10);
assert.equal((await ok(await c.from('cliente_lancamentos').select('id').eq('estorno_de',ledger.id).eq('tipo','debito'))).length,1);
const novo=await ok(await c.from('caixa_movimentos').select('id,cliente_lancamento_id').eq('sessao_id',session).eq('tipo','entrada').eq('valor',15).order('created_at',{ascending:false}).limit(1).single());
await ok(await apply(await token(novo.id,'movimento','excluir'),null));
assert.equal((await ok(await c.from('cliente_lancamentos').select('id').eq('id',ledger.id))).length,1);
assert.equal((await ok(await c.from('cliente_lancamentos').select('id').eq('estorno_de',novo.cliente_lancamento_id).eq('tipo','debito'))).length,1);
console.log('PASS: credit reversal, receipt correction/deletion, inventory delta, token replay rejection, depot isolation');
