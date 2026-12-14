-- Bloco 2: conferência dos dados ANTES de aplicar as migrações 0057 a 0064. SOMENTE LEITURA.
--
-- Uso: colar inteiro no SQL editor do Lovable Cloud (Database → Manage) e rodar (passo A1 do
-- runbook 2026-12-14-bloco2-aplicar-lovable.md). Sai uma tabela só, uma linha por conferência:
--   ordem     número da conferência (o runbook explica cada uma);
--   item      o que foi conferido;
--   resultado a contagem (ou true/false);
--   pare_se   a condição de parada, escrita por extenso;
--   situacao  OK, PARE ou INFO (INFO = só contagem, nunca para; na ordem 6, "INFO — Ryan confirma
--             a lista" pede a confirmação do Ryan no passo A1b do runbook);
--   detalhe   até 20 exemplos (loja e número da venda, forma, id...), para achar as linhas no app.
-- Nenhuma linha grava nada: só SELECT. Pode rodar quantas vezes quiser.
WITH
lojas AS (SELECT id, nome FROM public.depositos),
formas_venda AS (
  SELECT v.id, v.numero, v.deposito_id, coalesce(v.forma_pagamento, '(vazia)') AS forma
    FROM public.vendas v
   WHERE v.status = 'finalizada'
     AND (v.forma_pagamento IS NULL OR v.forma_pagamento NOT IN ('dinheiro','pix','debito','credito','fiado'))
),
formas_fiado AS (
  SELECT l.id, l.tipo, l.forma_pagamento AS forma
    FROM public.cliente_lancamentos l
   WHERE l.forma_pagamento IS NOT NULL
     AND l.forma_pagamento NOT IN ('dinheiro','pix','debito','credito','fiado','sem_forma')
     AND NOT (l.tipo = 'credito' AND l.venda_id IS NULL AND btrim(l.forma_pagamento) = '')
),
total_zero AS (
  SELECT v.id, v.numero, v.deposito_id, v.total FROM public.vendas v
   WHERE v.status = 'finalizada' AND v.total <= 0
),
-- Caixa aberto: a conta do caixa muda com o bloco, então todos fecham antes (B0 do runbook).
caixas_abertos AS (
  SELECT s.deposito_id, count(*) AS n FROM public.caixa_sessoes s
   WHERE s.status = 'aberta' GROUP BY s.deposito_id
),
-- Dinheiro de entrega que a 0059 vai gravar como "na rua": venda de entrega finalizada em
-- dinheiro, com movimento de caixa, cuja entrega não está "entregue" (inclusive cancelada).
na_rua AS (
  SELECT v.id, v.numero, v.deposito_id, e.status AS entrega, s.status AS caixa
    FROM public.vendas v
    JOIN public.entregas e ON e.venda_id = v.id
    LEFT JOIN public.caixa_sessoes s ON s.id = v.sessao_caixa_id
   WHERE v.tipo = 'entrega' AND v.status = 'finalizada' AND v.forma_pagamento = 'dinheiro'
     AND e.status <> 'entregue'
     AND EXISTS (SELECT 1 FROM public.caixa_movimentos m WHERE m.venda_id = v.id AND m.tipo = 'venda')
),
-- Vendas finalizadas sem o lançamento que a 0062 estorna: sem movimento de caixa (forma que não
-- é fiado) ou sem débito de fiado (forma fiado). Depois da 0062 elas não podem ser canceladas.
sem_lancamento AS (
  SELECT v.id, v.numero, v.deposito_id, v.forma_pagamento AS forma FROM public.vendas v
   WHERE v.status = 'finalizada'
     AND ((v.forma_pagamento = 'fiado'
           AND NOT EXISTS (SELECT 1 FROM public.cliente_lancamentos l WHERE l.venda_id = v.id AND l.tipo = 'debito'))
       OR (coalesce(v.forma_pagamento, '') <> 'fiado'
           AND NOT EXISTS (SELECT 1 FROM public.caixa_movimentos m WHERE m.venda_id = v.id AND m.tipo = 'venda')))
),
abertas_com_item AS (
  SELECT v.id, v.numero, v.deposito_id, v.tipo, v.mesa_numero, v.created_at FROM public.vendas v
   WHERE v.status = 'aberta'
     AND (EXISTS (SELECT 1 FROM public.venda_itens i WHERE i.venda_id = v.id)
          OR EXISTS (SELECT 1 FROM public.caixa_movimentos m WHERE m.venda_id = v.id)
          OR EXISTS (SELECT 1 FROM public.cliente_lancamentos l WHERE l.venda_id = v.id))
),
-- Fiado com taxa de serviço: a 0059 grava o pagamento fiado com o total novo (com a taxa), e o
-- débito antigo do cliente fica como está. Se uma dessas vendas for cancelada depois, o crédito
-- de estorno é o do pagamento (pode passar do débito antigo).
fiado_com_taxa AS (
  SELECT v.id, v.numero, v.deposito_id, v.total, v.taxa_servico,
         (SELECT coalesce(sum(l.valor), 0) FROM public.cliente_lancamentos l
           WHERE l.venda_id = v.id AND l.tipo = 'debito') AS debito
    FROM public.vendas v
   WHERE v.status = 'finalizada' AND v.forma_pagamento = 'fiado' AND v.taxa_servico > 0
),
linhas(ordem, item, resultado, pare_se, parar, detalhe) AS (
  SELECT 0, 'Bloco 1 aplicado (super_admins, sou_equipe e nivel_usuario existem)',
         (to_regclass('public.super_admins') IS NOT NULL
          AND to_regprocedure('public.sou_equipe()') IS NOT NULL
          AND to_regprocedure('public.nivel_usuario(uuid,uuid)') IS NOT NULL)::text,
         'false', NOT (to_regclass('public.super_admins') IS NOT NULL
          AND to_regprocedure('public.sou_equipe()') IS NOT NULL
          AND to_regprocedure('public.nivel_usuario(uuid,uuid)') IS NOT NULL), NULL
  UNION ALL
  SELECT 0, 'Bloco 2 já existe (venda_pagamentos, _bloco2_antes, venda_criar ou caixa_resumo)',
         (to_regclass('public.venda_pagamentos') IS NOT NULL OR to_regclass('public._bloco2_antes') IS NOT NULL
          OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
                      AND proname IN ('venda_criar', 'caixa_resumo', 'estoque_ajustar')))::text,
         'true', (to_regclass('public.venda_pagamentos') IS NOT NULL OR to_regclass('public._bloco2_antes') IS NOT NULL
          OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
                      AND proname IN ('venda_criar', 'caixa_resumo', 'estoque_ajustar'))), NULL
  UNION ALL
  SELECT 0, 'Masters em super_admins',
         (SELECT count(*) FROM public.super_admins)::text, '0',
         (SELECT count(*) FROM public.super_admins) < 1, NULL
  UNION ALL
  SELECT 1, 'Vendas finalizadas com total zero ou negativo',
         (SELECT count(*) FROM total_zero)::text, 'maior que 0',
         EXISTS (SELECT 1 FROM total_zero),
         (SELECT string_agg(l.nome || ' #' || t.numero || ' (R$ ' || t.total || ')', '; ' ORDER BY l.nome, t.numero)
            FROM (SELECT * FROM total_zero ORDER BY numero LIMIT 20) t JOIN lojas l ON l.id = t.deposito_id)
  UNION ALL
  SELECT 2, 'Vendas finalizadas com forma de pagamento fora de dinheiro, pix, débito, crédito e fiado',
         (SELECT count(*) FROM formas_venda)::text, 'maior que 0',
         EXISTS (SELECT 1 FROM formas_venda),
         (SELECT string_agg(f.forma || ': ' || f.n, '; ' ORDER BY f.forma)
            FROM (SELECT forma, count(*) AS n FROM formas_venda GROUP BY forma) f)
  UNION ALL
  SELECT 3, 'Lançamentos de fiado com forma de pagamento fora da lista',
         (SELECT count(*) FROM formas_fiado)::text, 'maior que 0',
         EXISTS (SELECT 1 FROM formas_fiado),
         (SELECT string_agg(f.tipo || ' ' || quote_literal(f.forma) || ': ' || f.n, '; ' ORDER BY f.tipo, f.forma)
            FROM (SELECT tipo, forma, count(*) AS n FROM formas_fiado GROUP BY tipo, forma) f)
  UNION ALL
  SELECT 4, 'Lojas com caixa aberto (feche todos antes de aplicar)',
         (SELECT count(*) FROM caixas_abertos)::text, 'maior que 0',
         EXISTS (SELECT 1 FROM caixas_abertos),
         (SELECT string_agg(l.nome || ': ' || c.n || ' aberto(s)', '; ' ORDER BY l.nome)
            FROM caixas_abertos c JOIN lojas l ON l.id = c.deposito_id)
  UNION ALL
  SELECT 5, 'Entregas em dinheiro não "entregue" que vão ficar "na rua" (na_rua = true)',
         (SELECT count(*) FROM na_rua)::text, 'maior que 0',
         EXISTS (SELECT 1 FROM na_rua),
         (SELECT string_agg(l.nome || ' #' || n.numero || ' (entrega ' || n.entrega || ', caixa ' || coalesce(n.caixa, 'nenhum') || ')',
                            '; ' ORDER BY l.nome, n.numero)
            FROM (SELECT * FROM na_rua ORDER BY numero LIMIT 20) n JOIN lojas l ON l.id = n.deposito_id)
  UNION ALL
  SELECT 6, 'Vendas finalizadas sem movimento de caixa ou sem débito de fiado (não podem ser canceladas depois da 0062)',
         (SELECT count(*) FROM sem_lancamento)::text, 'nunca: maior que 0 pede a confirmação do Ryan (A1b)',
         false,
         (SELECT string_agg(l.nome || ' #' || s.numero || ' (' || coalesce(s.forma, 'sem forma') || ')', '; ' ORDER BY l.nome, s.numero)
            FROM (SELECT * FROM sem_lancamento ORDER BY numero DESC LIMIT 20) s JOIN lojas l ON l.id = s.deposito_id)
  UNION ALL
  SELECT 7, 'Vendas abertas com item ou com lançamento (comandas, mesas, entregas, vendas reabertas)',
         (SELECT count(*) FROM abertas_com_item)::text, 'maior que 0',
         EXISTS (SELECT 1 FROM abertas_com_item),
         (SELECT string_agg(l.nome || ' #' || a.numero || ' (' || a.tipo
                            || coalesce(' mesa ' || a.mesa_numero, '') || ', de ' || to_char(a.created_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM HH24:MI') || ')',
                            '; ' ORDER BY l.nome, a.numero)
            FROM (SELECT * FROM abertas_com_item ORDER BY numero LIMIT 20) a JOIN lojas l ON l.id = a.deposito_id)
  UNION ALL
  SELECT 8, 'Backfill: vendas finalizadas ou canceladas com taxa de serviço (o total passa a incluir a taxa; o antigo fica em _bloco2_antes)',
         (SELECT count(*) FROM public.vendas WHERE taxa_servico > 0 AND status IN ('finalizada','cancelada'))::text,
         'nunca (só contagem)', false, NULL
  UNION ALL
  SELECT 8, 'Backfill: vendas finalizadas (cada uma ganha uma linha em venda_pagamentos)',
         (SELECT count(*) FROM public.vendas WHERE status = 'finalizada')::text, 'nunca (só contagem)', false,
         (SELECT string_agg(f.forma || ': ' || f.n, '; ' ORDER BY f.forma)
            FROM (SELECT coalesce(forma_pagamento, '(vazia)') AS forma, count(*) AS n FROM public.vendas
                   WHERE status = 'finalizada' GROUP BY 1) f)
  UNION ALL
  SELECT 8, 'Backfill: movimentos de caixa (cada um ganha a forma; os de venda ganham o pagamento)',
         (SELECT count(*) FROM public.caixa_movimentos)::text, 'nunca (só contagem)', false,
         (SELECT string_agg(f.tipo || ': ' || f.n, '; ' ORDER BY f.tipo)
            FROM (SELECT tipo, count(*) AS n FROM public.caixa_movimentos GROUP BY tipo) f)
  UNION ALL
  SELECT 8, 'Backfill: pagamentos de fiado sem forma (viram "sem_forma" e não entram em fechamento nenhum)',
         (SELECT count(*) FROM public.cliente_lancamentos
           WHERE tipo = 'credito' AND venda_id IS NULL AND (forma_pagamento IS NULL OR btrim(forma_pagamento) = ''))::text,
         'nunca (só contagem)', false, NULL
  UNION ALL
  SELECT 8, 'Backfill: caixas fechados (resumo e esperado recalculados; o esperado antigo fica em _bloco2_antes)',
         (SELECT count(*) FROM public.caixa_sessoes WHERE status = 'fechada')::text, 'nunca (só contagem)', false, NULL
  UNION ALL
  SELECT 8, 'Backfill: movimentos de estoque (ganham o motivo pela descrição)',
         (SELECT count(*) FROM public.estoque_movimentos)::text, 'nunca (só contagem)', false, NULL
  UNION ALL
  SELECT 8, 'Backfill: entregas abertas de pedido do app (a taxa do pedido fica como calculada)',
         (SELECT count(*) FROM public.vendas WHERE status = 'aberta' AND tipo = 'entrega'
             AND id IN (SELECT venda_id FROM public.pedidos_app WHERE venda_id IS NOT NULL))::text,
         'nunca (só contagem)', false, NULL
  UNION ALL
  SELECT 9, 'Vendas de fiado com taxa de serviço (pagamento novo = total com a taxa; débito antigo fica)',
         (SELECT count(*) FROM fiado_com_taxa)::text, 'nunca (só contagem)', false,
         (SELECT string_agg(l.nome || ' #' || f.numero || ' (total ' || f.total || ' + taxa ' || f.taxa_servico || ', débito ' || f.debito || ')',
                            '; ' ORDER BY l.nome, f.numero)
            FROM (SELECT * FROM fiado_com_taxa ORDER BY numero LIMIT 20) f JOIN lojas l ON l.id = f.deposito_id)
)
SELECT ordem, item, resultado, pare_se,
       CASE WHEN ordem = 6 AND resultado <> '0' THEN 'INFO — Ryan confirma a lista'
            WHEN ordem = 6 THEN 'OK'
            WHEN pare_se LIKE 'nunca%' THEN 'INFO' WHEN parar THEN 'PARE' ELSE 'OK' END AS situacao,
       detalhe
FROM linhas
ORDER BY ordem, item COLLATE "C";
