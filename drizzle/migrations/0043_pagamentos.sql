CREATE TABLE public.pagamentos_recorrentes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deposito_id uuid NOT NULL DEFAULT public.deposito_atual_usuario() REFERENCES public.depositos(id) ON DELETE CASCADE,
  nome text NOT NULL,
  boleto_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pagamentos_recorrentes TO authenticated;
GRANT ALL ON public.pagamentos_recorrentes TO service_role;
ALTER TABLE public.pagamentos_recorrentes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pag_rec_deposito" ON public.pagamentos_recorrentes FOR ALL TO authenticated
  USING (deposito_id = public.deposito_atual_usuario())
  WITH CHECK (deposito_id = public.deposito_atual_usuario());
CREATE TRIGGER trg_pag_rec_updated BEFORE UPDATE ON public.pagamentos_recorrentes
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TABLE public.pagamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deposito_id uuid NOT NULL DEFAULT public.deposito_atual_usuario() REFERENCES public.depositos(id) ON DELETE CASCADE,
  recorrente_id uuid REFERENCES public.pagamentos_recorrentes(id) ON DELETE SET NULL,
  descricao text NOT NULL,
  valor numeric(12,2) NOT NULL,
  vencimento date NOT NULL,
  pago boolean NOT NULL DEFAULT false,
  pago_em timestamptz,
  observacoes text,
  boleto_path text,
  recibo_path text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pagamentos_dep_venc ON public.pagamentos(deposito_id, vencimento);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pagamentos TO authenticated;
GRANT ALL ON public.pagamentos TO service_role;
ALTER TABLE public.pagamentos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pagamentos_deposito" ON public.pagamentos FOR ALL TO authenticated
  USING (deposito_id = public.deposito_atual_usuario())
  WITH CHECK (deposito_id = public.deposito_atual_usuario());
CREATE TRIGGER trg_pagamentos_updated BEFORE UPDATE ON public.pagamentos
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE POLICY "pagamentos_arquivos_rw" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'pagamentos' AND (storage.foldername(name))[1] = public.deposito_atual_usuario()::text)
  WITH CHECK (bucket_id = 'pagamentos' AND (storage.foldername(name))[1] = public.deposito_atual_usuario()::text);