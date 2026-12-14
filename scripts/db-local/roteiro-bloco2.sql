-- Preparação do roteiro de uso real do Bloco 2 (caixa, fiado e estoque) no banco local.
-- Aplicar DEPOIS do reset.sh:
--   docker exec -i supabase_db_entregas-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/db-local/roteiro-bloco2.sql
-- Roteiro: docs/superpowers/runbooks/2026-12-14-bloco2-teste-de-uso.md
--
-- 1) Fecha a sessão f1 do seed (L1) por fechar_caixa como admin1, com o contado igual ao esperado,
--    para caixa1 abrir o caixa do dia pela tela.
-- 2) Cria Cerveja (8,00, estoque 50), Refri (6,00, estoque 3) e Porção (35,00, estoque 20) na L1,
--    ligados à tag de preço depósito ("BEBIDAS SEM GELO").
-- 3) Grava limite_fiado = 50 na clienteA (saldo do seed: 10,00).
\set ON_ERROR_STOP on

begin;
-- admin1 com a L1 ativa (o seed já grava assim; repetido para o script valer sozinho).
update public.profiles set deposito_ativo_id = '00000000-0000-0000-0000-0000000000a1'
 where id = '00000000-0000-0000-0000-0000000000b1';
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
select 'f1 fechada: esperado ' || (r->>'esperado_gaveta') || ', contado ' || (r->>'contado') as fechamento
  from (select public.fechar_caixa(
          '00000000-0000-0000-0000-0000000000f1',
          (public.caixa_resumo('00000000-0000-0000-0000-0000000000f1')->>'esperado_gaveta')::numeric,
          'Fechado pelo roteiro do bloco 2') as r) x;
commit;

begin;
-- Produtos do roteiro (o gatilho grava o movimento "Estoque inicial" de cada um).
insert into public.produtos (id, codigo, descricao, preco_venda, preco_custo, estoque_atual, deposito_id) values
  ('00000000-0000-0000-0000-0000000012d1', 'CERV', 'Cerveja',  8.00, 4.00, 50, '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000012d2', 'REFR', 'Refri',    6.00, 3.00,  3, '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000012d3', 'PORC', 'Porção',  35.00, 15.00, 20, '00000000-0000-0000-0000-0000000000a1');

insert into public.produto_tags (produto_id, tag_id, deposito_id)
select p.id, t.id, p.deposito_id
  from public.produtos p
  join public.tags t on t.deposito_id = p.deposito_id and t.modo_preco = 'deposito' and t.nome = 'BEBIDAS SEM GELO'
 where p.id in ('00000000-0000-0000-0000-0000000012d1', '00000000-0000-0000-0000-0000000012d2',
                '00000000-0000-0000-0000-0000000012d3');

-- Limite de fiado da clienteA.
update public.clientes set limite_fiado = 50 where id = '00000000-0000-0000-0000-0000000000e1';
commit;

-- Conferência.
select descricao, preco_venda, estoque_atual from public.produtos
 where id::text like '%12d_' order by descricao;
select nome, limite_fiado, (select saldo from public.v_cliente_saldo s where s.cliente_id = c.id) as saldo
  from public.clientes c where id = '00000000-0000-0000-0000-0000000000e1';
select status, valor_esperado, valor_fechamento from public.caixa_sessoes
 where id = '00000000-0000-0000-0000-0000000000f1';
