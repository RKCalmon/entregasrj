import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { CatalogoOpcoes } from "./opcoes.shared";
import { lerCoresDasLojas } from "./cor-loja";

/**
 * Dados públicos usados na tela "Fazer pedido" quando o cliente ainda
 * não está autenticado (ex.: recebeu um link direto para /portal/pedido).
 * Multi-estabelecimento: recebe o slug do estabelecimento. Sem slug, se houver mais de um
 * estabelecimento ativo, retorna apenas a lista para o cliente escolher.
 */
export const listarPortalPedidoDados = createServerFn({ method: "GET" })
  .inputValidator(
    z.object({ slug: z.string().optional() }).optional(),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: depositosAtivos } = await supabaseAdmin
      .from("depositos")
      .select("id, nome, slug")
      .eq("ativo", true)
      .order("nome");
    const base = (depositosAtivos ?? []) as Array<{ id: string; nome: string; slug: string }>;

    // Nome fantasia + logomarca + endereço de cada estabelecimento
    const { data: configs } = await supabaseAdmin
      .from("empresa_config")
      .select("deposito_id, nome_fantasia, logo_url, slogan, data_limite_acesso, cep, logradouro, numero, bairro, cidade, uf, cardapio_slug")
      .in("deposito_id", base.map((d) => d.id));

    // Cor de destaque de cada loja (tolerante: antes da 0065 vira null).
    const cores = await lerCoresDasLojas(supabaseAdmin, base.map((d) => d.id));

    // Estabelecimentos com o sistema bloqueado (data limite vencida) não aparecem para clientes.
    const hojeIso = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const bloqueados = new Set(
      (configs ?? []).filter((c: any) => c.data_limite_acesso && String(c.data_limite_acesso) < hojeIso).map((c: any) => c.deposito_id),
    );
    const depositos = base.filter((d) => !bloqueados.has(d.id)).map((d) => {
      const cfg = (configs ?? []).find((c: any) => c.deposito_id === d.id) as any;
      return {
        ...d,
        nome: (cfg?.nome_fantasia?.trim() || d.nome) as string,
        logo_url: (cfg?.logo_url ?? null) as string | null,
        slogan: (cfg?.slogan ?? null) as string | null,
        cor_destaque: (cores[d.id] ?? null) as string | null,
        endereco: {
          cep: (cfg?.cep ?? null) as string | null,
          logradouro: (cfg?.logradouro ?? null) as string | null,
          numero: (cfg?.numero ?? null) as string | null,
          bairro: (cfg?.bairro ?? null) as string | null,
          cidade: (cfg?.cidade ?? null) as string | null,
          uf: (cfg?.uf ?? null) as string | null,
        },
      };
    });



    const slug = data?.slug;
    const deposito = slug
      ? depositos.find((d) => d.slug === slug) ?? depositos.find((d) => (configs ?? []).some(c => c.deposito_id === d.id && c.cardapio_slug === slug)) ?? depositos.find((d) => d.slug === `deposito-${slug}`) ?? null
      : depositos.length === 1
        ? depositos[0]
        : null;

    if (!deposito) {
      return {
        deposito: null,
        depositos,
        produtos: [],
        categorias: [],
        subcategorias: [],
        tags: [],
        taxaEntrega: 0,
        distanciaMaximaKm: 0,
        faixasEntrega: [],
        enderecoDeposito: null,
        opcoes: { regra_sabores: "maior", grupos: [], vinculos: [], embalagens: [] } as CatalogoOpcoes,
      };
    }

    // Grupos, opções e embalagens da loja (Bloco 3), pela função interna catalogo_opcoes. Uma
    // falha sobe: sem elas, um produto com escolhas obrigatórias não teria a folha de escolhas.
    const { catalogoOpcoesDaLoja } = await import("./pedido.server");

    const [prod, cat, sub, emp, tagsRes, vinculosRes, opcoes] = await Promise.all([
      supabaseAdmin
        .from("produtos")
        .select("id, descricao, unidade, preco_loja, preco_venda, categoria_id, subcategoria_id, mostrar_detalhes, detalhes, imagem_url")
        .eq("deposito_id", deposito.id)
        .eq("ativo", true)
        .eq("mostrar_app", true)
        .eq("vendas_pausada", false).or("pausar_sem_estoque.eq.false,estoque_atual.gt.0")
        .order("descricao"),
      supabaseAdmin
        .from("categorias")
        .select("id, nome, mostrar_app, ordem")
        .eq("deposito_id", deposito.id)
        .order("ordem")
        .order("nome"),
      supabaseAdmin
        .from("subcategorias")
        .select("id, nome, categoria_id")
        .eq("deposito_id", deposito.id)
        .order("nome"),
      supabaseAdmin
        .from("empresa_config")
        .select("taxa_entrega_padrao, distancia_maxima_km, faixa_1_km, faixa_1_taxa, faixa_2_km, faixa_2_taxa, faixa_3_km, faixa_3_taxa, cep, logradouro, numero, bairro, cidade, uf")
        .eq("deposito_id", deposito.id)
        .maybeSingle(),
      supabaseAdmin
        .from("tags")
        .select("id, nome, modo_preco, ordem")
        .eq("deposito_id", deposito.id)
        .eq("habilitada", true)
        .order("ordem")
        .order("nome"),
      supabaseAdmin
        .from("produto_tags")
        .select("produto_id, tag_id")
        .eq("deposito_id", deposito.id),
      catalogoOpcoesDaLoja(supabaseAdmin, deposito.id),
    ]);

    const vinculos = (vinculosRes.data ?? []) as Array<{ produto_id: string; tag_id: string }>;
    const tagsPorProduto = new Map<string, string[]>();
    for (const v of vinculos) {
      const arr = tagsPorProduto.get(v.produto_id) ?? [];
      arr.push(v.tag_id);
      tagsPorProduto.set(v.produto_id, arr);
    }
    const empData = (emp.data as any) ?? {};
    // TODO(tipos do Lovable): categorias.ordem (0072) entra nos tipos gerados na regeneração.
    const categoriasLidas = (cat.data ?? []) as unknown as Array<{ id: string; nome: string; mostrar_app: boolean; ordem: number | null }>;
    const categoriasOcultas = new Set(categoriasLidas.filter((c) => c.mostrar_app === false).map((c) => c.id));
    return {
      deposito,
      depositos,
      produtos: ((prod.data ?? []) as Array<{
        id: string;
        descricao: string;
        unidade: string;
        preco_loja: number;
        preco_venda: number;
        categoria_id: string | null;
        subcategoria_id: string | null;
        mostrar_detalhes: boolean;
        detalhes: string | null;
        imagem_url: string | null;
      }>).filter((p) => !p.categoria_id || !categoriasOcultas.has(p.categoria_id)).map((p) => ({ ...p, detalhes: p.mostrar_detalhes ? p.detalhes : null, imagem_url: p.mostrar_detalhes ? p.imagem_url : null, tags: tagsPorProduto.get(p.id) ?? [] })),
      // Na ordem escolhida pela loja (categorias.ordem, 0072); a tela reordena com ordenarCategorias.
      categorias: categoriasLidas.filter((c) => c.mostrar_app !== false).map((c) => ({ id: c.id, nome: c.nome, ordem: c.ordem })),
      subcategorias: (sub.data ?? []) as Array<{
        id: string;
        nome: string;
        categoria_id: string;
      }>,
      tags: (tagsRes.data ?? []) as Array<{
        id: string;
        nome: string;
        modo_preco: string;
        ordem: number;
      }>,
      taxaEntrega: Number(empData.taxa_entrega_padrao ?? 0),
      distanciaMaximaKm: Number(empData.distancia_maxima_km ?? 0),
      // Faixas de taxa por distância: até faixa_1_km cobra faixa_1_taxa, etc.
      // Distância maior que a última faixa informada fica fora da área de entrega.
      faixasEntrega: [1, 2, 3]
        .map((i) => ({ km: Number(empData[`faixa_${i}_km`] ?? 0), taxa: Number(empData[`faixa_${i}_taxa`] ?? 0) }))
        .filter((f) => f.km > 0),
      enderecoDeposito: {
        cep: empData.cep ?? null,
        logradouro: empData.logradouro ?? null,
        numero: empData.numero ?? null,
        bairro: empData.bairro ?? null,
        cidade: empData.cidade ?? null,
        uf: empData.uf ?? null,
      },
      opcoes,
    };
  });
