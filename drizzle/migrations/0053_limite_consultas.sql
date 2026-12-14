-- Bloco 1, Task 7: limite de tentativas das buscas públicas (login por celular, pedido pelo
-- link) e da entrada pelo candidato escolhido. Uma contagem por chave ("ip:<ip>:<ação>",
-- "cel:<dígitos>:<ação>", "conta:<id>:<ação>") e por janela de tempo.
--   * A tabela é só do servidor: RLS ligada, nenhuma política e nenhum privilégio para anon
--     ou authenticated.
--   * consumir_limite só para service_role (o servidor chama com supabaseAdmin).
-- Idempotente: pode rodar de novo sem estragar nada.

CREATE TABLE IF NOT EXISTS public.limites_consulta (
  chave text NOT NULL,
  janela timestamptz NOT NULL,
  contagem int NOT NULL DEFAULT 0,
  PRIMARY KEY (chave, janela)
);
ALTER TABLE public.limites_consulta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.limites_consulta FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.limites_consulta TO service_role;
-- A limpeza apaga por janela.
CREATE INDEX IF NOT EXISTS limites_consulta_janela_idx ON public.limites_consulta (janela);

-- Conta mais uma consulta na janela corrente de _janela_seg segundos e devolve se ainda está
-- dentro do limite (contagem <= _max). Aproveita para apagar janelas com mais de 1 hora.
CREATE OR REPLACE FUNCTION public.consumir_limite(_chave text, _max int, _janela_seg int)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE j timestamptz; n int;
BEGIN
  IF _chave IS NULL OR _chave = '' OR _max IS NULL OR _janela_seg IS NULL OR _janela_seg <= 0 THEN
    RAISE EXCEPTION 'Limite de consulta inválido.';
  END IF;
  j := to_timestamp(floor(extract(epoch FROM now()) / _janela_seg) * _janela_seg);
  INSERT INTO public.limites_consulta AS l (chave, janela, contagem) VALUES (_chave, j, 1)
  ON CONFLICT (chave, janela) DO UPDATE SET contagem = l.contagem + 1
  RETURNING l.contagem INTO n;
  DELETE FROM public.limites_consulta WHERE janela < now() - interval '1 hour';
  RETURN n <= _max;
END $$;
REVOKE ALL ON FUNCTION public.consumir_limite(text, int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consumir_limite(text, int, int) TO service_role;
