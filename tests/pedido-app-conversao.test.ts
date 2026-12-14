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
// Bloco 3 (0069): o pedido leva o retrato, a embalagem, as unidades e a observação para a venda,
// e a taxa que o cliente confirmou fica como a taxa calculada (baixar pede o código do gerente).
const sql69 = readFileSync(new URL("../drizzle/migrations/0069_pedido_app_escolhas.sql", import.meta.url), "utf8");
test("0069: vincular_pedido_app grava escolhas, embalagem, unidades e observação, na mesma ordem transacional", () => {
  const itens = sql69.indexOf("INSERT INTO public.venda_itens");
  const entrega = sql69.indexOf("INSERT INTO public.entregas");
  const convertido = sql69.indexOf("UPDATE public.pedidos_app SET status='convertido'");
  expect(itens).toBeGreaterThan(0);
  expect(entrega).toBeGreaterThan(itens);
  expect(convertido).toBeGreaterThan(entrega);
  expect(sql69).toContain("escolhas, embalagem_id, unidades_estoque, observacoes");
  expect(sql69).toContain("SECURITY DEFINER");
  expect(sql69).toContain("set_config('app.taxa_calculada', '1', true)");
  expect(sql69).toContain("taxa_entrega_calculada=round(COALESCE(p.taxa_entrega,0),2)");
});
