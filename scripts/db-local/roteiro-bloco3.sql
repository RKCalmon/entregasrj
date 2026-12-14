-- Preparação do roteiro de uso real do Bloco 3 (estrutura do pedido) no banco local.
-- Aplicar DEPOIS do reset.sh (que já carrega o seed-bloco3.sql):
--   docker exec -i supabase_db_entregas-b3 psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/db-local/roteiro-bloco3.sql
-- Roteiro: docs/superpowers/runbooks/2026-12-14-bloco3-teste-de-uso.md
--
-- Fecha a sessão f1 do seed (L1) por fechar_caixa como admin1, com o contado igual ao esperado,
-- para caixa1 abrir o caixa do dia pela tela (o mesmo passo 1 do roteiro do Bloco 2).
\set ON_ERROR_STOP on

begin;
update public.profiles set deposito_ativo_id = '00000000-0000-0000-0000-0000000000a1'
 where id = '00000000-0000-0000-0000-0000000000b1';
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
select 'f1 fechada: esperado ' || (r->>'esperado_gaveta') || ', contado ' || (r->>'contado') as fechamento
  from (select public.fechar_caixa(
          '00000000-0000-0000-0000-0000000000f1',
          (public.caixa_resumo('00000000-0000-0000-0000-0000000000f1')->>'esperado_gaveta')::numeric,
          'Fechado pelo roteiro do bloco 3') as r) x;
commit;

-- Conferência: estoque de partida dos produtos do Bloco 3.
select codigo, descricao, estoque_atual from public.produtos
 where deposito_id = '00000000-0000-0000-0000-0000000000a1' and codigo like 'B3%' order by codigo;
