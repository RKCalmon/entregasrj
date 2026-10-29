ALTER TABLE public.empresa_config
  ADD COLUMN faixa_1_km numeric,
  ADD COLUMN faixa_1_taxa numeric,
  ADD COLUMN faixa_2_km numeric,
  ADD COLUMN faixa_2_taxa numeric,
  ADD COLUMN faixa_3_km numeric,
  ADD COLUMN faixa_3_taxa numeric;

COMMENT ON COLUMN public.empresa_config.faixa_1_km IS 'Limite da 1a faixa de distancia (km); nulo = faixa nao usada';
COMMENT ON COLUMN public.empresa_config.faixa_1_taxa IS 'Taxa de entrega da 1a faixa';
COMMENT ON COLUMN public.empresa_config.faixa_2_km IS 'Limite da 2a faixa de distancia (km); nulo = faixa nao usada';
COMMENT ON COLUMN public.empresa_config.faixa_2_taxa IS 'Taxa de entrega da 2a faixa';
COMMENT ON COLUMN public.empresa_config.faixa_3_km IS 'Limite da 3a faixa de distancia (km); maior distancia atendida';
COMMENT ON COLUMN public.empresa_config.faixa_3_taxa IS 'Taxa de entrega da 3a faixa';

-- Compatibilidade: quem ja tinha taxa padrao e distancia maxima passa a ter a faixa 1 equivalente.
UPDATE public.empresa_config
  SET faixa_1_km = distancia_maxima_km, faixa_1_taxa = taxa_entrega_padrao
  WHERE distancia_maxima_km > 0 AND taxa_entrega_padrao > 0 AND faixa_1_km IS NULL;
