
ALTER TABLE public.empresa_config
  ADD COLUMN IF NOT EXISTS taxa_entrega_padrao numeric NOT NULL DEFAULT 0;

ALTER TABLE public.pedidos_app
  ADD COLUMN IF NOT EXISTS taxa_entrega numeric NOT NULL DEFAULT 0;
