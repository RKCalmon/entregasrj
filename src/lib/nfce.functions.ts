import { EMPRESA_COLUNAS } from "@/lib/empresa-colunas";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { exigirNivel } from "./acesso.server";
import { formasPagamentoNfce, valorTrocoNfce, type ParteNfce } from "./nfce-pagamentos";
import { descricaoFiscal, type RetratoEscolhas } from "./opcoes.shared";

/**
 * Unidade comercial do item vendido numa embalagem (caixa/engradado). Pergunta aberta 3 do spec,
 * à espera do contador: por enquanto o engradado sai como 1 "CX" ao preço do engradado. Se o
 * contador pedir N "UN", a troca é só aqui e em itemFiscal (quantidade × unidades, preço ÷ unidades).
 */
export const UNIDADE_FISCAL_EMBALAGEM = "CX";

/**
 * O item da NFC-e a partir do item da venda: xProd com a embalagem e as escolhas (até 120
 * caracteres), uCom "CX" quando há embalagem e vUnCom = preco_unitario (o acréscimo das escolhas
 * já está dentro dele).
 */
export function itemFiscal(item: { descricao: string; unidade: string; quantidade: number; preco_unitario: number; escolhas: RetratoEscolhas | null }):
  { xProd: string; uCom: string; qCom: number; vUnCom: number } {
  return {
    xProd: descricaoFiscal(item.descricao, item.escolhas, 120, { comGrupo: true }),
    uCom: item.escolhas?.embalagem ? UNIDADE_FISCAL_EMBALAGEM : item.unidade || "UN",
    qCom: item.quantidade,
    vUnCom: item.preco_unitario,
  };
}


function host(ambiente: string) {
  return ambiente === "producao" ? "https://api.focusnfe.com.br" : "https://homologacao.focusnfe.com.br";
}

function authHeader() {
  const token = process.env["FOCUS_NFE_TOKEN"];
  if (!token) throw new Error("Chave do emissor de NFC-e não configurada. Fale com o suporte.");
  return "Basic " + btoa(token + ":");
}

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

export const emitirNfce = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { vendaId: string }) => input)
  .handler(async ({ data, context }) => {
    // Só a equipe da loja ativa emite, e só para vendas da própria loja.
    const { depositoId } = await exigirNivel(context.supabase, "equipe", context.userId);
    const sb = context.supabase as any;
    const { data: venda, error } = await sb
      .from("vendas")
      .select("*, itens:venda_itens(*, produto:produtos(codigo, descricao, unidade, ncm, cfop))")
      .eq("id", data.vendaId)
      .eq("deposito_id", depositoId)
      .maybeSingle();
    if (error || !venda) return { ok: false, mensagem: "Venda não encontrada." };
    if (venda.status !== "finalizada") return { ok: false, mensagem: "A venda precisa estar finalizada." };

    const { data: cfg } = await sb.from("empresa_config").select(EMPRESA_COLUNAS).eq("deposito_id", venda.deposito_id).maybeSingle();
    if (!cfg?.nfce_habilitado) return { ok: false, mensagem: "A emissão de NFC-e não está habilitada neste estabelecimento." };
    if (!digits(cfg.cnpj)) return { ok: false, mensagem: "Cadastre o CNPJ do estabelecimento em Configurações." };

    const semNcm = (venda.itens ?? []).filter((i: any) => digits(i.produto?.ncm).length !== 8);
    if (semNcm.length) {
      return { ok: false, mensagem: "Produtos sem NCM válido (8 dígitos): " + semNcm.map((i: any) => i.produto?.descricao).join(", ") };
    }

    const { data: existente } = await sb.from("nfce_notas").select("*").eq("venda_id", venda.id).eq("status", "autorizado").maybeSingle();
    if (existente) return { ok: true, mensagem: "Esta venda já possui NFC-e autorizada.", nota: existente };

    const subtotal = (venda.itens ?? []).reduce((s: number, i: any) => s + Number(i.quantidade) * Number(i.preco_unitario), 0);
    const desconto = Number(venda.desconto ?? 0);
    const total = Number((subtotal - desconto + Number(venda.taxa_entrega ?? 0)).toFixed(2));

    const items = (venda.itens ?? []).map((i: any, idx: number) => {
      const bruto = Number((Number(i.quantidade) * Number(i.preco_unitario)).toFixed(2));
      const desc = subtotal > 0 ? Number(((bruto / subtotal) * desconto).toFixed(2)) : 0;
      const fiscal = itemFiscal({
        descricao: i.produto?.descricao ?? "Produto", unidade: i.produto?.unidade ?? "",
        quantidade: Number(i.quantidade), preco_unitario: Number(i.preco_unitario), escolhas: i.escolhas ?? null,
      });
      return {
        numero_item: idx + 1,
        codigo_produto: i.produto?.codigo || String(idx + 1),
        descricao: fiscal.xProd,
        codigo_ncm: digits(i.produto?.ncm),
        cfop: digits(i.produto?.cfop) || "5102",
        unidade_comercial: fiscal.uCom,
        unidade_tributavel: fiscal.uCom,
        quantidade_comercial: fiscal.qCom,
        quantidade_tributavel: fiscal.qCom,
        valor_unitario_comercial: fiscal.vUnCom,
        valor_unitario_tributavel: fiscal.vUnCom,
        valor_bruto: bruto,
        valor_desconto: desc > 0 ? desc : undefined,
        icms_origem: 0,
        icms_situacao_tributaria: "102",
        pis_situacao_tributaria: "07",
        cofins_situacao_tributaria: "07",
      };
    });

    // Venda dividida: um detPag por parte não estornada (venda_pagamentos, 0059).
    let partes: ParteNfce[] = [];
    if (venda.forma_pagamento === "misto") {
      const { data: pags, error: errPags } = await sb.from("venda_pagamentos")
        .select("forma, valor, estornado_em, created_at").eq("venda_id", venda.id).eq("deposito_id", depositoId)
        .order("created_at");
      if (errPags) return { ok: false, mensagem: "Não foi possível ler os pagamentos da venda." };
      partes = pags ?? [];
    }

    const formasPagamento = formasPagamentoNfce(venda.forma_pagamento, total, partes);
    // Partes que somam mais que o vNF (a taxa de serviço não entra na nota): o excesso é o troco.
    const troco = valorTrocoNfce(formasPagamento, total);

    const payload = {
      cnpj_emitente: digits(cfg.cnpj),
      data_emissao: new Date().toISOString(),
      natureza_operacao: "VENDA AO CONSUMIDOR",
      presenca_comprador: venda.tipo === "entrega" ? 4 : 1,
      modalidade_frete: 9,
      local_destino: 1,
      valor_frete: Number(venda.taxa_entrega ?? 0) || undefined,
      items,
      formas_pagamento: formasPagamento,
      ...(troco > 0 ? { valor_troco: troco } : {}),
    };

    const ref = `${venda.id.slice(0, 8)}-${Date.now()}`;
    const ambiente = cfg.nfce_ambiente ?? "homologacao";
    let resp: any = {};
    try {
      const r = await fetch(`${host(ambiente)}/v2/nfce?ref=${ref}`, {
        method: "POST",
        headers: { Authorization: authHeader(), "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      resp = await r.json().catch(() => ({}));
    } catch (e: any) {
      return { ok: false, mensagem: e?.message ?? "Falha ao comunicar com o emissor." };
    }

    const autorizado = resp.status === "autorizado";
    const base = host(ambiente);
    const nota = {
      deposito_id: venda.deposito_id,
      venda_id: venda.id,
      ref,
      ambiente,
      status: resp.status ?? "erro",
      numero: resp.numero ?? null,
      serie: resp.serie ?? null,
      chave: resp.chave_nfe ?? null,
      url_danfe: resp.caminho_danfe ? base + resp.caminho_danfe : null,
      qrcode_url: resp.qrcode_url ?? null,
      mensagem: resp.mensagem_sefaz ?? resp.mensagem ?? (resp.erros ? JSON.stringify(resp.erros) : null),
    };
    await sb.from("nfce_notas").insert(nota);
    return {
      ok: autorizado,
      mensagem: autorizado ? "NFC-e autorizada com sucesso." : `NFC-e não autorizada: ${nota.mensagem ?? "erro desconhecido"}`,
      nota,
    };
  });

export const cancelarNfce = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { notaId: string; justificativa: string }) => input)
  .handler(async ({ data, context }) => {
    // Só a equipe da loja ativa cancela, e só notas da própria loja.
    const { depositoId } = await exigirNivel(context.supabase, "equipe", context.userId);
    const sb = context.supabase as any;
    if ((data.justificativa ?? "").trim().length < 15) return { ok: false, mensagem: "A justificativa precisa ter pelo menos 15 caracteres." };
    const { data: nota } = await sb.from("nfce_notas").select("*").eq("id", data.notaId).eq("deposito_id", depositoId).maybeSingle();
    if (!nota) return { ok: false, mensagem: "Nota não encontrada." };
    const r = await fetch(`${host(nota.ambiente)}/v2/nfce/${nota.ref}`, {
      method: "DELETE",
      headers: { Authorization: authHeader(), "Content-Type": "application/json" },
      body: JSON.stringify({ justificativa: data.justificativa.trim() }),
    });
    const resp: any = await r.json().catch(() => ({}));
    if (resp.status === "cancelado") {
      await sb.from("nfce_notas").update({ status: "cancelado", updated_at: new Date().toISOString() }).eq("id", nota.id).eq("deposito_id", depositoId);
      return { ok: true, mensagem: "NFC-e cancelada." };
    }
    return { ok: false, mensagem: "Não foi possível cancelar: " + (resp.mensagem_sefaz ?? resp.mensagem ?? "erro") };
  });
