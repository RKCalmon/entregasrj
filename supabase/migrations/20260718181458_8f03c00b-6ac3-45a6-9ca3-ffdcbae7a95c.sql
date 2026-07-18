ALTER TABLE public.produtos
  ADD COLUMN IF NOT EXISTS preco_loja numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mostrar_cardapio boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mostrar_app boolean NOT NULL DEFAULT false;