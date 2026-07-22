ALTER TABLE public.pedidos_app 
  ADD COLUMN IF NOT EXISTS forma_pagamento text,
  ADD COLUMN IF NOT EXISTS troco_para numeric NOT NULL DEFAULT 0;