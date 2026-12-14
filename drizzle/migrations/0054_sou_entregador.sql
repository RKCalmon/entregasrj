-- Bloco 1, Task 9 (R33): o app do entregador vale para quem é entregador em QUALQUER loja,
-- não só na loja ativa. AGENTS.md: o entregador lista as entregas de todas as lojas dele
-- (entregador_minhas_entregas) e só escolhe uma loja para fazer pedido. Com a loja ativa onde
-- ele é só cliente, meu_nivel() devolve 'cliente', e o app escondia "Minhas entregas", o aviso
-- de aceite e o menu do entregador.
--   * sou_entregador(): o usuário logado tem um cadastro ATIVO de funcionário cujo cargo tem
--     nível 'entregador', em qualquer loja. Só diz sim/não; não dá acesso a tabela nenhuma.
--   * Fica depois de 0052, que tira a execução de PUBLIC/anon/authenticated de todas as
--     funções: aqui a função nova recebe só o que precisa (authenticated e service_role).
-- Idempotente: pode rodar de novo sem estragar nada.

CREATE OR REPLACE FUNCTION public.sou_entregador()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1
                   FROM public.funcionarios f
                   JOIN public.cargos c ON c.id = f.cargo_id
                  WHERE f.user_id = auth.uid()
                    AND f.ativo
                    AND c.nivel = 'entregador')
$$;

REVOKE ALL ON FUNCTION public.sou_entregador() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sou_entregador() TO authenticated, service_role;
