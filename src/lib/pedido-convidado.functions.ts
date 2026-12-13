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

async function clientesDoCelular(supabaseAdmin: any, depositoId: string, celular: string) {
  const { data, error } = await supabaseAdmin
    .from("clientes")
    .select("id, nome, telefone, whatsapp, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia, pode_pedir_app")
    .eq("deposito_id", depositoId)
    .eq("ativo", true)
    .or(`telefone.eq.${celular},whatsapp.eq.${celular}`)
    .order("created_at");
  if (error) throw new Error("Não foi possível verificar seu cadastro. Tente novamente.");
  return (data ?? []) as any[];
}

export const identificarCelularPedido = createServerFn({ method: "POST" })
  .inputValidator(z.object({ slug: z.string().min(1).max(80), celular: celularSchema }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const dep = await depositoDoSlug(supabaseAdmin, data.slug);
    const clientes = await clientesDoCelular(supabaseAdmin, dep.id, data.celular);
    if (clientes.length === 0) return { encontrado: false as const, clientes: [] };
    const ids = clientes.map((c) => c.id);
    const { data: extras } = await supabaseAdmin
      .from("cliente_enderecos")
      .select("id, cliente_id, rotulo, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia")
      .in("cliente_id", ids)
      .order("created_at", { ascending: false });
    return {
      encontrado: true as const,
      clientes: clientes.map((c) => ({
        ...c,
        enderecos: (extras ?? []).filter((e: any) => e.cliente_id === c.id),
      })),
    };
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
      cliente_id: z.string().uuid(),
      endereco: enderecoSchema,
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
    }),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const dep = await depositoDoSlug(supabaseAdmin, data.slug);
    const cliente = (await clientesDoCelular(supabaseAdmin, dep.id, data.celular))
      .find((c) => c.id === data.cliente_id);
    if (!cliente) throw new Error("Cadastro não encontrado para este celular.");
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
    const e = data.endereco;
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
