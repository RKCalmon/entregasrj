import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Pedido pelo link do estabelecimento (entregas.net.br/pedidos/<slug>), sem login.
 * O cliente é identificado apenas pelo celular (decisão do responsável):
 * localizado no estabelecimento do link → confirma endereço e envia; não localizado →
 * cadastra-se no estabelecimento e o pedido é enviado. Preços e taxa são conferidos aqui.
 */

const celularSchema = z.string().regex(/^\d{10,11}$/, "Informe um celular válido (DDD + número).");

async function depositoDoSlug(supabaseAdmin: any, slug: string) {
  const { data } = await supabaseAdmin
    .from("depositos").select("id, slug").eq("slug", slug).eq("ativo", true).maybeSingle();
  if (!data) throw new Error("Estabelecimento não encontrado. Confira o link recebido.");
  return data as { id: string; slug: string };
}

/**
 * Busca pelo celular no pedido pelo link: só o primeiro nome e os endereços resumidos
 * (rua · bairro, sem número nem complemento), cada um com um identificador opaco.
 * Limite: 10 por minuto por IP e 5 por minuto por celular.
 */
export const identificarCelularPedido = createServerFn({ method: "POST" })
  .inputValidator(z.object({ slug: z.string().min(1).max(80), celular: celularSchema }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { cabecalhosDaRequisicao, exigirLimiteDaBusca } = await import("./limite-consulta.server");
    const { identificacaoDoCelular } = await import("./pedido-convidado.server");
    await exigirLimiteDaBusca(supabaseAdmin, await cabecalhosDaRequisicao(), data.celular, "pedido");
    const dep = await depositoDoSlug(supabaseAdmin, data.slug);
    return identificacaoDoCelular(supabaseAdmin, dep.id, data.celular);
  });

const enderecoSchema = z.object({
  cep: z.string().max(12).nullable().optional(),
  logradouro: z.string().max(200).nullable().optional(),
  numero: z.string().max(30).nullable().optional(),
  complemento: z.string().max(120).nullable().optional(),
  bairro: z.string().max(120).nullable().optional(),
  cidade: z.string().max(120).nullable().optional(),
  uf: z.string().max(2).nullable().optional(),
  ponto_referencia: z.string().max(300).nullable().optional(),
});

export const enviarPedidoConvidado = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      slug: z.string().min(1).max(80),
      celular: celularSchema,
      // Endereço salvo (identificador devolvido por identificarCelularPedido) OU endereço novo completo.
      enderecoId: z.string().min(1).max(64).optional(),
      endereco: enderecoSchema.optional(),
      itens: z.array(z.object({
        produto_id: z.string().uuid(),
        quantidade: z.number().int().min(1).max(999),
        preco: z.number().min(0),
        sem_gelo: z.boolean().optional(),
        produto_principal_id: z.string().uuid().optional(),
      })).min(1).max(100),
      taxa_entrega: z.number().min(0).max(1000),
      forma_pagamento: z.enum(["dinheiro", "pix", "debito", "credito"]),
      troco_para: z.number().min(0).max(100000),
    }).refine((d) => (d.enderecoId ? 1 : 0) + (d.endereco ? 1 : 0) === 1, { message: "Confirme o endereço de entrega." }),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { clienteDoCelular, enderecoSalvoDoCliente } = await import("./pedido-convidado.server");
    const dep = await depositoDoSlug(supabaseAdmin, data.slug);
    const cliente = await clienteDoCelular(supabaseAdmin, dep.id, data.celular);
    if (!cliente) throw new Error("Cadastro não encontrado para este celular.");
    // Endereço salvo: completado aqui, só se for do cliente deste celular nesta loja.
    const e = data.enderecoId
      ? await enderecoSalvoDoCliente(supabaseAdmin, dep.id, cliente, data.enderecoId)
      : data.endereco!;
    if (cliente.pode_pedir_app === false) {
      throw new Error("A opção de fazer pedido pelo app não está habilitada para o seu cadastro. Fale com o estabelecimento.");
    }

    const { data: disponivel } = await supabaseAdmin.rpc("entregas_disponiveis", { _deposito_id: dep.id });
    if (disponivel !== true) throw new Error("No momento o estabelecimento não está recebendo pedidos de entrega.");

    // Preço de cada item deve ser o preço de estabelecimento ou de loja do produto.
    const { data: prods } = await supabaseAdmin
      .from("produtos")
      .select("id, descricao, unidade, preco_venda, preco_loja, categoria_id, subcategoria_id")
      .eq("deposito_id", dep.id).eq("ativo", true).eq("mostrar_app", true).eq("vendas_pausada", false).or("pausar_sem_estoque.eq.false,estoque_atual.gt.0")
      .in("id", data.itens.map((i) => i.produto_id));
    const { data: catsOcultas } = await supabaseAdmin
      .from("categorias").select("id").eq("deposito_id", dep.id).eq("mostrar_app", false);
    const ocultas = new Set((catsOcultas ?? []).map((c: any) => c.id));
    if ((prods ?? []).some((p: any) => p.categoria_id && ocultas.has(p.categoria_id))) {
      throw new Error("Um produto do carrinho não está mais disponível. Revise o carrinho.");
    }
    const itens = data.itens.map((i) => {
      const p = (prods ?? []).find((x: any) => x.id === i.produto_id) as any;
      if (!p) throw new Error("Um produto do carrinho não está mais disponível. Revise o carrinho.");
      const ok = [Number(p.preco_venda), Number(p.preco_loja)].some((v) => Math.abs(v - i.preco) < 0.005);
      if (!ok) throw new Error(`O preço de ${p.descricao} mudou. Revise o carrinho.`);
      const principal = i.produto_principal_id
        ? (prods ?? []).find((x: any) => x.id === i.produto_principal_id) as any
        : null;
      if (i.produto_principal_id && (!principal || principal.subcategoria_id || !p.subcategoria_id || p.categoria_id !== principal.categoria_id)) {
        throw new Error("Um adicional não pertence ao produto principal. Revise o carrinho.");
      }
      return {
        produto_id: p.id, descricao: p.descricao, unidade: p.unidade, quantidade: i.quantidade, preco: i.preco,
        ...(i.sem_gelo ? { sem_gelo: true } : {}),
        ...(principal ? { produto_principal_id: principal.id, produto_principal_descricao: principal.descricao } : {}),
      };
    });

    const { data: cfg } = await supabaseAdmin
      .from("empresa_config")
      .select("taxa_entrega_padrao, faixa_1_taxa, faixa_2_taxa, faixa_3_taxa")
      .eq("deposito_id", dep.id).maybeSingle();
    const taxas = [cfg?.taxa_entrega_padrao, cfg?.faixa_1_taxa, cfg?.faixa_2_taxa, cfg?.faixa_3_taxa, 0]
      .filter((v) => v !== null && v !== undefined).map(Number);
    if (!taxas.some((t) => Math.abs(t - data.taxa_entrega) < 0.005)) {
      throw new Error("Não foi possível confirmar a taxa de entrega. Tente novamente.");
    }

    const subtotal = itens.reduce((s, i) => s + i.preco * i.quantidade, 0);
    const total = Math.round((subtotal + data.taxa_entrega) * 100) / 100;
    const troco = data.forma_pagamento === "dinheiro" ? data.troco_para : 0;
    const { error } = await supabaseAdmin.from("pedidos_app").insert({
      deposito_id: dep.id,
      cliente_id: cliente.id, cliente_nome: cliente.nome, cliente_telefone: cliente.telefone ?? data.celular,
      cliente_cep: e.cep ?? null, cliente_logradouro: e.logradouro ?? null, cliente_numero: e.numero ?? null,
      cliente_complemento: e.complemento ?? null, cliente_bairro: e.bairro ?? null, cliente_cidade: e.cidade ?? null,
      cliente_uf: e.uf ?? null, cliente_ponto_referencia: e.ponto_referencia ?? null,
      itens, total, taxa_entrega: data.taxa_entrega, status: "pendente",
      forma_pagamento: data.forma_pagamento, troco_para: troco,
    } as any);
    if (error) throw new Error("Não foi possível enviar o pedido. Tente novamente.");

    const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const trocoMsg = data.forma_pagamento === "dinheiro" ? (troco > 0 ? ` — Troco para ${fmt(troco)}` : " — Sem troco") : "";
    await supabaseAdmin.from("notificacoes").insert({
      deposito_id: dep.id, tipo: "novo_pedido_app", titulo: "Novo pedido pelo link",
      mensagem: `${cliente.nome} enviou um pedido de ${fmt(total)} (${data.forma_pagamento.toUpperCase()}${trocoMsg}).`,
    } as any);
    return { ok: true, total };
  });
