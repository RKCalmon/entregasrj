import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

describe('prévia do link de rastreio', () => {
  const tela = readFileSync('src/routes/rastrear.$token.tsx', 'utf8');
  test('a página carrega a loja da entrega antes de montar a prévia', () => {
    expect(tela).toContain('loader: ({ params }) => consultarPreviaRastreio');
    expect(tela).toContain('`Acompanhe sua entrega — ${loaderData.nome}`');
  });
  test('sempre manda uma imagem (logo da loja ou do Entregas), nunca a captura da página', () => {
    expect(tela).toContain('loaderData?.logo ?? LOGO_ENTREGAS');
    expect(tela).toContain('{ property: "og:image", content: logo }');
  });
  test('a função só entrega nome e logo, e é liberada ao anon', () => {
    const sql = readFileSync('drizzle/migrations/0073_previa_rastreio.sql', 'utf8');
    expect(sql).toContain("jsonb_build_object(\n    'nome'");
    expect(sql.slice(sql.indexOf('AS $$'), sql.indexOf('$$;'))).not.toMatch(/latitude|cliente|destino/);
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.rastreio_previa(text) TO anon, authenticated;');
  });
});
