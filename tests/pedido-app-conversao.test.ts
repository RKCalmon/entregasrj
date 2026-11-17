import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../drizzle/migrations/0041_pedido_app_conversao_atomica.sql", import.meta.url), "utf8");
test("pedido só muda de estado depois de inserir itens e entrega na mesma transação", () => {
  const itens = sql.indexOf("INSERT INTO public.venda_itens");
  const entrega = sql.indexOf("INSERT INTO public.entregas");
  const convertido = sql.indexOf("UPDATE public.pedidos_app SET status='convertido'");
  expect(itens).toBeGreaterThan(0);
  expect(entrega).toBeGreaterThan(itens);
  expect(convertido).toBeGreaterThan(entrega);
  expect(sql).not.toContain("EXCEPTION WHEN");
});
test("bloqueia atendimento duplicado e preserva taxa já confirmada", () => {
  expect(sql).toContain("FOR UPDATE");
  expect(sql).toContain("IF p.venda_id<>_venda THEN RAISE EXCEPTION");
  expect(sql).toContain("taxa_entrega=p.taxa_entrega");
  expect(sql).toContain("SECURITY INVOKER");
});