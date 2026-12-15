import { supabase } from "@/integrations/supabase/client";
import { linhasDasEscolhas, type RetratoEscolhas } from "./opcoes.shared";
import { escapeHtml, printThermalHtml, thermalDocumentHtml, type ThermalEmpresa } from "./thermalPrint";
import { marcarCozinha } from "./venda-rpc";
import { ordenarItensDaVenda } from "./venda-totais.shared";
import { buscarEquipeResumoParaNomes } from "./equipe-resumo";

/**
 * Comanda da cozinha (Bloco 3, Task 9): impressa à parte do cupom, só com os itens das categorias
 * que vão para a cozinha e sem nenhum valor em reais. Vale só para a loja com
 * empresa_config.comanda_cozinha.
 */

export type ItemDaVendaParaCozinha = {
  id: string; quantidade: number; cozinha_qtd: number; categoria_imprime_cozinha: boolean;
  descricao: string; escolhas: RetratoEscolhas | null; observacoes: string | null;
};
export type ItemDaComanda = { id: string; quantidade: number; descricao: string; linhas: string[] };

/**
 * O que vai para a cozinha: cada linha de categoria da cozinha com `quantidade − cozinha_qtd > 0`,
 * nessa diferença (uma correção pode deixar cozinha_qtd acima da quantidade: aí não vai nada).
 * Com `todos` (reimprimir), cada linha da cozinha com a quantidade inteira.
 */
export function itensParaCozinha(itens: ItemDaVendaParaCozinha[], todos = false): ItemDaComanda[] {
  const arred = (n: number) => Math.round(n * 1000) / 1000;
  return itens
    .filter((i) => i.categoria_imprime_cozinha)
    .map((i) => ({
      id: i.id,
      quantidade: arred(todos ? Number(i.quantidade) : Number(i.quantidade) - Number(i.cozinha_qtd)),
      descricao: i.descricao,
      linhas: linhasDasEscolhas(i.escolhas, i.observacoes),
    }))
    .filter((i) => i.quantidade > 0);
}

/**
 * O botão "Enviar para a cozinha" na tela da venda. Pendente = linhas com quantidade − cozinha_qtd
 * > 0. Na aberta ele fica sempre à vista (desligado sem pendente). Na finalizada só aparece quando
 * há pendente (finalizar não marca cozinha_qtd: venda antiga, mesa ou correção), com um aviso neutro;
 * nada sai sozinho. O rótulo diz quantas linhas faltam.
 */
export function botaoEnviarCozinha(status: string | undefined, pendentes: number):
    { mostrar: boolean; ligado: boolean; rotulo: string; aviso: string | null } {
  const rotulo = pendentes > 0 ? `Enviar para a cozinha (${pendentes})` : "Enviar para a cozinha";
  if (status === "finalizada") {
    return pendentes > 0
      ? { mostrar: true, ligado: true, rotulo,
          aviso: `${pendentes === 1 ? "1 item ainda não foi" : `${pendentes} itens ainda não foram`} para a cozinha.` }
      : { mostrar: false, ligado: false, rotulo, aviso: null };
  }
  return { mostrar: status === "aberta", ligado: pendentes > 0, rotulo, aviso: null };
}

const qtdTexto = (n: number) => String(n).replace(".", ",");

/** O HTML da comanda nos estilos térmicos compartilhados: COZINHA, REIMPRESSÃO (se for), origem, hora, quem lançou e os itens. */
export function comandaCozinhaHtml(
  dados: { origem: string; hora: string; atendente: string | null; itens: ItemDaComanda[]; reimpressao?: boolean },
  empresa?: ThermalEmpresa | null,
): string {
  // A reimpressão diz que é reimpressão: a cozinha não prepara de novo o que já recebeu.
  const cabecalho = `<div class="receipt-section receipt-center">${dados.reimpressao ? '<p class="receipt-heading">*** REIMPRESSÃO ***</p>' : ""}`
    + `<p class="receipt-heading">${escapeHtml(dados.origem)}</p>`
    + `<p>${escapeHtml(dados.hora)}${dados.atendente ? ` · ${escapeHtml(dados.atendente)}` : ""}</p></div>`;
  const itens = dados.itens.map((i) => {
    const linhas = i.linhas.map((l) => l.startsWith("OBS:")
      ? `<p class="receipt-obs">${escapeHtml(l)}</p>`
      : `<p class="receipt-sub">${escapeHtml(l)}</p>`).join("");
    return `<div class="receipt-report-item"><p class="receipt-heading">${escapeHtml(`${qtdTexto(i.quantidade)}x ${i.descricao}`)}</p>${linhas}</div>`;
  }).join("");
  return thermalDocumentHtml(`${cabecalho}<div class="receipt-section">${itens}</div>`, "COZINHA", empresa);
}

// TODO(tipos do Lovable): cozinha_qtd, escolhas, imprime_cozinha e comanda_cozinha entram nos tipos na regeneração.
type Leitura = {
  from: (t: string) => {
    select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => PromiseLike<{ data: unknown; error: { message: string } | null }> } };
  };
};
const db = () => supabase as unknown as Leitura;

const EMPRESA_COMANDA = "comanda_cozinha, razao_social, nome_fantasia, cnpj, telefone, whatsapp, logradouro, numero, complemento, bairro, cidade, uf, cep, logo_url";

/** A loja imprime a comanda da cozinha? (empresa_config.comanda_cozinha) */
export async function comandaCozinhaLigada(depositoId: string): Promise<boolean> {
  const { data, error } = await db().from("empresa_config").select("comanda_cozinha").eq("deposito_id", depositoId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { comanda_cozinha?: boolean } | null)?.comanda_cozinha === true;
}

type VendaLida = {
  id: string; numero: number; tipo: string; mesa_numero: number | null; comanda_nome: string | null; deposito_id: string; vendedor_id: string | null;
  itens: Array<{
    id: string; created_at: string | null; quantidade: number | string; cozinha_qtd: number | string; escolhas: RetratoEscolhas | null; observacoes: string | null;
    produto: { descricao: string; categoria: { imprime_cozinha: boolean } | null } | null;
  }>;
};

function origemDaVenda(v: VendaLida): string {
  if (v.tipo === "mesa") return v.mesa_numero == null && v.comanda_nome ? v.comanda_nome : `Mesa ${v.mesa_numero ?? ""}`.trim();
  if (v.tipo === "entrega") return `Entrega #${v.numero}`;
  return `Balcão #${v.numero}`;
}

const horaAgora = () => new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit",
}).format(new Date());

// Espera o próximo quadro pintado (dois requestAnimationFrame): a impressão congela a página.
const depoisDePintar = () => new Promise<void>((resolve) =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/**
 * Imprime a comanda da venda pelo iframe oculto na mesma aba, depois do próximo quadro pintado.
 * Sem `todos` (reserve-e-imprima): o banco (venda_itens_cozinha_marcar) separa e marca, sob a trava
 * da venda, o que falta ir para a cozinha e devolve exatamente isso; a comanda leva só o que voltou.
 * Assim um aumento no meio não some, dois aparelhos ou um duplo clique não imprimem duas vezes (o
 * segundo recebe vazio) e não existe "imprimiu mas não marcou" (o Edge pode nunca disparar o
 * afterprint). Com `todos` (reimprimir), imprime tudo o que a tela lê e não marca.
 * Sem nada para a cozinha (ou loja sem comanda), devolve false.
 */
export async function imprimirComandaCozinha(vendaId: string, p: { todos?: boolean }): Promise<boolean> {
  const todos = p.todos === true;
  const { data, error } = await db().from("vendas")
    .select("id, numero, tipo, mesa_numero, comanda_nome, deposito_id, vendedor_id, itens:venda_itens(id, created_at, quantidade, cozinha_qtd, escolhas, observacoes, produto:produtos(descricao, categoria:categorias(imprime_cozinha)))")
    .eq("id", vendaId).maybeSingle();
  if (error) throw new Error(error.message);
  const venda = data as VendaLida | null;
  if (!venda) return false;

  const { data: emp, error: errEmp } = await db().from("empresa_config").select(EMPRESA_COMANDA).eq("deposito_id", venda.deposito_id).maybeSingle();
  if (errEmp) throw new Error(errEmp.message);
  const empresa = emp as (ThermalEmpresa & { comanda_cozinha?: boolean }) | null;
  if (empresa?.comanda_cozinha !== true) return false;

  const itens: ItemDaComanda[] = todos
    ? itensParaCozinha(ordenarItensDaVenda(venda.itens ?? []).map((i) => ({
        id: i.id, quantidade: Number(i.quantidade), cozinha_qtd: Number(i.cozinha_qtd ?? 0),
        categoria_imprime_cozinha: i.produto?.categoria?.imprime_cozinha === true,
        descricao: i.produto?.descricao ?? "Produto", escolhas: i.escolhas ?? null, observacoes: i.observacoes ?? null,
      })), true)
    : (await marcarCozinha(vendaId)).map((s) => ({
        id: s.id, quantidade: Number(s.quantidade), descricao: s.descricao ?? "Produto",
        linhas: linhasDasEscolhas(s.escolhas ?? null, s.observacoes ?? null),
      })).filter((i) => i.quantidade > 0);
  if (itens.length === 0) return false;

  try {
    // Quem lançou: pelo equipe_resumo (0051), que toda a equipe lê, e não por funcionarios (só o
    // gerente lê). Sem o nome (falha ou fora da equipe), a comanda sai sem ele.
    let atendente: string | null = null;
    if (venda.vendedor_id) {
      const equipe = await buscarEquipeResumoParaNomes();
      atendente = equipe.find((f) => f.user_id === venda.vendedor_id)?.nome ?? null;
    }
    const html = comandaCozinhaHtml({ origem: origemDaVenda(venda), hora: horaAgora(), atendente, itens, reimpressao: todos }, empresa);
    await depoisDePintar();
    printThermalHtml(html, "Comanda da cozinha");
  } catch (e) {
    if (todos) throw e;
    // Já separado no banco: não volta a sair sozinho. O "Reimprimir comanda" imprime tudo.
    throw new Error("Os itens foram marcados como enviados, mas a comanda não imprimiu. Use \"Reimprimir comanda\".");
  }
  return true;
}
