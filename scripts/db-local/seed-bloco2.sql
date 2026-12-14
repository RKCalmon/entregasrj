-- Seed do Bloco 2 (caixa, fiado e estoque), aplicado pelo reset.sh DEPOIS do seed.sql base,
-- só quando as funções do bloco existem. O seed.sql base não muda (é o do teste de volta).
-- Cada parte confere a própria função com to_regproc, porque o seed entra depois das
-- migrações e as Tasks 6 e 8 acrescentam as suas chamadas aqui.

-- Task 4: pagamentos das vendas antigas, forma dos movimentos de caixa e motivo do estoque.
DO $$
BEGIN
  IF to_regproc('public.bloco2_migrar_pagamentos') IS NOT NULL THEN
    PERFORM public.bloco2_migrar_pagamentos();
  END IF;
END $$;

-- Task 6: resumo e esperado dos caixas fechados antes da 0060.
DO $$
BEGIN
  IF to_regproc('public.bloco2_migrar_caixas') IS NOT NULL THEN
    PERFORM public.bloco2_migrar_caixas();
  END IF;
END $$;

-- Task 8: pagamentos de fiado antigos sem forma ficam "sem_forma" (lançamento e movimento).
DO $$
BEGIN
  IF to_regproc('public.bloco2_migrar_fiado') IS NOT NULL THEN
    PERFORM public.bloco2_migrar_fiado();
  END IF;
END $$;
