-- Run after inserting an isolated test depot; remove the test depot afterwards.
-- Assert that all existing and newly inserted depots have every required title.
SELECT 1 / CASE WHEN NOT EXISTS (
  SELECT 1
  FROM public.depositos d
  CROSS JOIN (VALUES ('Atendente'), ('Auxiliar de Serviços Gerais'), ('Caixa'), ('Diretor'), ('Entregador'), ('Gerente')) AS expected(nome)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.cargos c
    WHERE c.deposito_id = d.id AND c.nome = expected.nome
  )
) THEN 1 ELSE 0 END AS all_depots_have_required_titles;

SELECT 1 / CASE WHEN count(*) = 6 THEN 1 ELSE 0 END AS new_depot_has_six_titles
FROM public.cargos
WHERE deposito_id = '6a6ec3ec-f230-4f88-8d74-5b2f9d6cb7a3';