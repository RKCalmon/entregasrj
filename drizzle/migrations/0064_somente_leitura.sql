-- Bloco 2, Task 11: a equipe só LÊ as tabelas de dinheiro e estoque. Toda gravação passa pelas
-- funções auditadas das 0057–0063 (SECURITY DEFINER, donas das tabelas) ou pelo servidor
-- (service_role). Idempotente: DROP ... IF EXISTS antes de criar, REVOKE repetível.

-- 1) Nove tabelas: só a política de leitura da equipe (as "Cliente lê as próprias linhas" da 0051
--    ficam) e sem privilégio de escrita para PUBLIC, anon e authenticated. Sem o privilégio, a
--    gravação direta dá 42501 (uma política ausente só daria 0 linhas). O SELECT fica como está.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vendas', 'venda_itens', 'venda_pagamentos', 'caixa_sessoes', 'caixa_movimentos',
                           'cliente_lancamentos', 'estoque_movimentos', 'cortesias', 'cortesia_itens'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Equipe opera a loja ativa" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Equipe lê a loja ativa" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Equipe lê a loja ativa" ON public.%I FOR SELECT TO authenticated '
                   'USING (deposito_id = (select public.deposito_ativo((select auth.uid()))) AND (select public.sou_equipe()))', t);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;

-- 2) Taxa calculada da entrega: só venda_gravar_taxa_calculada (chamada pelo servidor, que
--    calcula a faixa) grava um valor. Zerar continua livre (endereço novo, pedido do app). O
--    gatilho vale para todo papel, inclusive as outras funções SECURITY DEFINER.
CREATE OR REPLACE FUNCTION public.tg_vendas_taxa_calculada_protegida()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  IF NEW.taxa_entrega_calculada IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.taxa_entrega_calculada IS DISTINCT FROM OLD.taxa_entrega_calculada)
     AND COALESCE(current_setting('app.taxa_calculada', true), '') <> '1' THEN
    RAISE EXCEPTION 'Você não tem permissão para isso.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_vendas_taxa_calculada_protegida() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tg_vendas_taxa_calculada_protegida ON public.vendas;
CREATE TRIGGER tg_vendas_taxa_calculada_protegida
  BEFORE INSERT OR UPDATE OF taxa_entrega_calculada ON public.vendas
  FOR EACH ROW EXECUTE FUNCTION public.tg_vendas_taxa_calculada_protegida();

-- Mesma assinatura e corpo da 0058; liga app.taxa_calculada só em volta do UPDATE.
CREATE OR REPLACE FUNCTION public.venda_gravar_taxa_calculada(_venda uuid, _taxa numeric, _calculada boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v public.vendas%rowtype;
BEGIN
  IF _taxa IS NULL OR _taxa < 0 THEN RAISE EXCEPTION 'Taxa de entrega inválida.'; END IF;
  SELECT * INTO v FROM public.vendas WHERE id = _venda FOR UPDATE;
  IF NOT FOUND OR v.tipo <> 'entrega' THEN
    RAISE EXCEPTION 'Venda de entrega não encontrada neste estabelecimento.';
  END IF;
  IF v.status <> 'aberta' THEN RAISE EXCEPTION 'A venda já foi finalizada ou cancelada.'; END IF;
  PERFORM set_config('app.taxa_calculada', '1', true);
  UPDATE public.vendas
     SET taxa_entrega_calculada = CASE WHEN COALESCE(_calculada, true) THEN round(_taxa, 2) END,
         taxa_calculada_em = now(),
         taxa_entrega = CASE WHEN taxa_entrega = 0 THEN round(_taxa, 2) ELSE taxa_entrega END
   WHERE id = v.id;
  PERFORM set_config('app.taxa_calculada', '', true);
END;
$$;
REVOKE ALL ON FUNCTION public.venda_gravar_taxa_calculada(uuid, numeric, boolean) FROM PUBLIC, anon, authenticated;

-- 3) Entrega cancelada é final: não sai de "cancelada" para status nenhum (nem direto para
--    "entregue", nem por "em_rota" no caminho), pelo entregador, pela equipe ou por um update
--    direto depois do cancelamento da venda (o dinheiro e o estoque já foram estornados).
--    Nenhum caminho legítimo sai de "cancelada": os dois "reabrir" recusam entrega cancelada e
--    as funções da Task 9 só levam a entrega PARA "cancelada".
CREATE OR REPLACE FUNCTION public.tg_entrega_cancelada_fixa()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'cancelada' AND NEW.status IS DISTINCT FROM 'cancelada' THEN
    RAISE EXCEPTION 'A entrega foi cancelada e não pode mudar de status.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tg_entrega_cancelada_fixa() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tg_entrega_cancelada_fixa ON public.entregas;
CREATE TRIGGER tg_entrega_cancelada_fixa BEFORE UPDATE OF status ON public.entregas
  FOR EACH ROW EXECUTE FUNCTION public.tg_entrega_cancelada_fixa();

-- 4) Fiado não some com o cliente: apagar um cliente com lançamentos dá 23503. O servidor
--    (excluirCadastroDaLoja) pega o 23503 e desativa o cadastro (regra de exclusão do AGENTS).
--    A exclusão de loja já esbarra na auditoria (auditoria_deposito_id_fkey) antes disto.
ALTER TABLE public.cliente_lancamentos DROP CONSTRAINT IF EXISTS cliente_lancamentos_cliente_id_fkey;
ALTER TABLE public.cliente_lancamentos ADD CONSTRAINT cliente_lancamentos_cliente_id_fkey
  FOREIGN KEY (cliente_id) REFERENCES public.clientes(id) ON DELETE RESTRICT;
