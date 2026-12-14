import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import type { CardapioPublico } from './cardapio';
import { COR_LOJA_REGEX, lerCoresDasLojas, salvarCorLoja } from './cor-loja';

export const carregarCardapio = createServerFn({ method: 'GET' })
  .inputValidator(z.object({ slug: z.string().min(1).max(60) }))
  .handler(async ({ data }) => {
    const url = process.env['SUPABASE_URL'];
    const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
    if (!url || !key) throw new Error('Não foi possível carregar o cardápio.');
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (key.startsWith('sb_') && headers.get('Authorization') === `Bearer ${key}`) headers.delete('Authorization');
        headers.set('apikey', key);
        return fetch(input, { ...init, headers });
      } },
    });
    const { data: menu, error } = await client.rpc('cardapio_publico', { _slug: data.slug.toLowerCase() });
    if (error) throw new Error('Não foi possível carregar o cardápio. Tente novamente.');
    // Desde a 0069 o JSON traz `opcoes` (catalogo_opcoes); um banco antigo não traz: catálogo vazio.
    const cardapio = menu as unknown as (Omit<CardapioPublico, 'opcoes'> & { opcoes?: CardapioPublico['opcoes'] | null }) | null;
    if (!cardapio) return null;
    return { ...cardapio, opcoes: cardapio.opcoes ?? { regra_sabores: 'maior', grupos: [], vinculos: [], embalagens: [] } } as CardapioPublico;
  });

export const carregarConfigCardapio = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ deposito: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { data: config, error } = await context.supabase.from('empresa_config')
      .select('cardapio_slug, cardapio_precos').eq('deposito_id', data.deposito).single();
    if (error) throw new Error('Não foi possível consultar o cardápio.');
    const { data: dep, error: depError } = await context.supabase.from('depositos').select('slug').eq('id', data.deposito).single();
    if (depError) throw new Error('Não foi possível consultar o endereço da loja.');
    const cor = (await lerCoresDasLojas(context.supabase, [data.deposito]))[data.deposito] ?? null;
    return { slug: config.cardapio_slug ?? dep.slug, precos: config.cardapio_precos as 'loja' | 'estoque' | 'ambos', cor };
  });

export const salvarConfigCardapio = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ deposito: z.string().uuid(), slug: z.string().min(2).max(60), precos: z.enum(['loja', 'estoque', 'ambos']), cor: z.string().regex(COR_LOJA_REGEX).nullable().optional() }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc('cardapio_salvar', { _deposito: data.deposito, _slug: data.slug, _precos: data.precos });
    if (error) throw new Error(error.message);
    if (data.cor !== undefined) await salvarCorLoja(context.supabase, data.deposito, data.cor);
    return { ok: true };
  });
