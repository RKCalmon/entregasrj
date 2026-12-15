import { afterEach, describe, expect, mock, test } from "bun:test";
import type { RetratoEscolhas } from "../src/lib/opcoes.shared";

// Leitura da venda e chamada da marcação, falsas: o teste confere o que vai para a cozinha e quando marca.
let vendaLida: unknown = null;
let comandaDaLoja = true;
// O que venda_itens_cozinha_marcar devolve (o que o banco separou).
let separado: unknown[] = [];
// Ordem dos acontecimentos: "rpc" (separar) e "imprimir" (iframe criado).
const eventos: string[] = [];
const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
const consulta = (dados: () => unknown) => {
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.eq = () => q;
  q.maybeSingle = async () => ({ data: dados(), error: null });
  return q;
};
mock.module("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => consulta(() => tabela === "vendas" ? vendaLida
      : tabela === "empresa_config" ? { comanda_cozinha: comandaDaLoja, nome_fantasia: "Loja Um" }
      : tabela === "funcionarios" ? { nome: "Caixa Um" } : null),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      // Quem lançou vem de equipe_resumo (a equipe não lê funcionarios).
      if (fn === "equipe_resumo") return { data: [{ id: "f1", nome: "Caixa Um", user_id: "u1" }], error: null };
      rpcs.push({ fn, args }); eventos.push("rpc");
      return { data: separado, error: null };
    },
  },
}));
const { botaoEnviarCozinha, itensParaCozinha, comandaCozinhaHtml, imprimirComandaCozinha } = await import("../src/lib/comanda-cozinha");

const retratoMassa: RetratoEscolhas = {
  v: 1, preco_base: 29.9, embalagem: null, regra_sabores: null, acrescimo: 10,
  grupos: [
    { grupo_id: "g1", nome: "Massa", tipo: "comum", valor: 0,
      opcoes: [{ opcao_id: "o1", nome: "Penne", quantidade: 1, acrescimo: 0, produto_id: null }] },
    { grupo_id: "g2", nome: "Adicionais", tipo: "comum", valor: 10,
      opcoes: [{ opcao_id: "o2", nome: "Camarão", quantidade: 1, acrescimo: 10, produto_id: null }] },
  ],
};
const massa = {
  id: "m", quantidade: 3, cozinha_qtd: 1, categoria_imprime_cozinha: true,
  descricao: "Monte sua massa", escolhas: retratoMassa, observacoes: "sem cebola",
};
const cerveja = {
  id: "c", quantidade: 2, cozinha_qtd: 0, categoria_imprime_cozinha: false,
  descricao: "Brahma 600 ml", escolhas: null, observacoes: null,
};

describe("cozinha: só o que falta", () => {
  test("massa com 3 e 1 já enviada vai com 2; cerveja de categoria sem cozinha fica fora", () => {
    const r = itensParaCozinha([massa, cerveja]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: "m", quantidade: 2, descricao: "Monte sua massa" });
    expect(r[0].linhas).toContain("+ Camarão");
    expect(r[0].linhas).toContain("OBS: sem cebola");
  });

  test("todos imprime a quantidade inteira", () => {
    const r = itensParaCozinha([massa, cerveja], true);
    expect(r).toHaveLength(1);
    expect(r[0].quantidade).toBe(3);
  });

  test("linha já enviada inteira, ou com cozinha_qtd acima da quantidade (correção), não vai", () => {
    expect(itensParaCozinha([{ ...massa, cozinha_qtd: 3 }])).toHaveLength(0);
    expect(itensParaCozinha([{ ...massa, quantidade: 1, cozinha_qtd: 3 }])).toHaveLength(0);
    expect(itensParaCozinha([{ ...massa, quantidade: 1, cozinha_qtd: 3 }], true)[0].quantidade).toBe(1);
  });

  test("comandaCozinhaHtml: COZINHA, origem, itens e escolhas, sem nenhum valor em reais", () => {
    const html = comandaCozinhaHtml({ origem: "Balcão #45", hora: "19:30", atendente: "Caixa Um", itens: itensParaCozinha([massa, cerveja]) });
    expect(html).toContain("COZINHA");
    expect(html).toContain("Balcão #45");
    expect(html).toContain("19:30");
    expect(html).toContain("Caixa Um");
    expect(html).toContain("2x Monte sua massa");
    expect(html).toContain("+ Camarão");
    expect(html).toContain("OBS: sem cebola");
    expect(html).toContain("thermal-receipt");
    expect(html).not.toContain("R$");
    expect(html).not.toContain("39,90");
    expect(html).not.toContain("Brahma");
  });

  test("comandaCozinhaHtml: sem estilo inline; recuo e OBS pelas classes compartilhadas", async () => {
    const { thermalReceiptStyles } = await import("../src/lib/thermalPrint");
    const html = comandaCozinhaHtml({ origem: "Mesa 5", hora: "19:30", atendente: null, itens: itensParaCozinha([massa]) });
    expect(html).not.toContain("style=");
    expect(html).toContain('class="receipt-sub"');
    expect(html).toContain('class="receipt-obs"');
    expect(thermalReceiptStyles).toContain(".receipt-sub");
    expect(thermalReceiptStyles).toContain(".receipt-obs");
  });
});

describe("imprimirComandaCozinha", () => {
  const originalDocument = globalThis.document;
  const originalRaf = globalThis.requestAnimationFrame;
  afterEach(() => {
    globalThis.document = originalDocument;
    globalThis.requestAnimationFrame = originalRaf;
    rpcs.length = 0;
    eventos.length = 0;
    separado = [];
    comandaDaLoja = true;
  });
  function falsoNavegador() {
    const frames: Array<{ srcdoc: string }> = [];
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => { cb(0); return 0; }) as typeof requestAnimationFrame;
    globalThis.document = {
      createElement: () => {
        const f = { title: "", style: { cssText: "" }, srcdoc: "", setAttribute() {}, remove() {}, onload: () => {} };
        frames.push(f); eventos.push("imprimir");
        return f;
      },
      body: { appendChild() {} },
    } as unknown as Document;
    return frames;
  }
  const vendaCom = (itens: unknown[]) => ({
    id: "v1", numero: 45, tipo: "balcao", mesa_numero: null, deposito_id: "d1", vendedor_id: "u1",
    itens: itens.map((i: any): any => ({
      id: i.id, created_at: null, quantidade: i.quantidade, cozinha_qtd: i.cozinha_qtd, escolhas: i.escolhas, observacoes: i.observacoes,
      produto: { descricao: i.descricao, categoria: { imprime_cozinha: i.categoria_imprime_cozinha } },
    })),
  });

  test("o banco não separou nada (outro aparelho já enviou): devolve false e não imprime", async () => {
    const frames = falsoNavegador();
    vendaLida = vendaCom([massa, cerveja]);
    separado = [];
    expect(await imprimirComandaCozinha("v1", {})).toBe(false);
    expect(frames).toHaveLength(0);
    expect(rpcs).toEqual([{ fn: "venda_itens_cozinha_marcar", args: { _venda: "v1" } }]);
  });

  test("separa no banco ANTES de imprimir e imprime só o que voltou (não o que a tela leu)", async () => {
    const frames = falsoNavegador();
    // A tela leu 3 com 1 enviada (faltariam 2), mas o banco separou 3: vale o que voltou.
    vendaLida = vendaCom([massa, cerveja]);
    separado = [{ id: "m", quantidade: 3, descricao: "Monte sua massa", escolhas: retratoMassa, observacoes: "sem cebola" }];
    expect(await imprimirComandaCozinha("v1", {})).toBe(true);
    expect(eventos).toEqual(["rpc", "imprimir"]);
    expect(frames).toHaveLength(1);
    expect(frames[0].srcdoc).toContain("3x Monte sua massa");
    expect(frames[0].srcdoc).toContain("+ Camarão");
    expect(frames[0].srcdoc).toContain("OBS: sem cebola");
    expect(frames[0].srcdoc).not.toContain("R$");
    expect(frames[0].srcdoc).not.toContain("Brahma");
    expect(rpcs).toEqual([{ fn: "venda_itens_cozinha_marcar", args: { _venda: "v1" } }]);
  });

  test("loja sem comanda: não separa nem imprime", async () => {
    const frames = falsoNavegador();
    comandaDaLoja = false;
    vendaLida = vendaCom([massa]);
    separado = [{ id: "m", quantidade: 2, descricao: "Monte sua massa", escolhas: null, observacoes: null }];
    expect(await imprimirComandaCozinha("v1", {})).toBe(false);
    expect(frames).toHaveLength(0);
    expect(rpcs).toHaveLength(0);
  });

  test("reimprimir (todos) imprime tudo e não marca", async () => {
    const frames = falsoNavegador();
    vendaLida = vendaCom([{ ...massa, cozinha_qtd: 3 }]);
    expect(await imprimirComandaCozinha("v1", { todos: true })).toBe(true);
    expect(frames[0].srcdoc).toContain("3x Monte sua massa");
    expect(frames[0].srcdoc).toContain("REIMPRESSÃO");
    expect(rpcs).toHaveLength(0);
  });

  test("a comanda normal não diz reimpressão e traz quem lançou pelo equipe_resumo", async () => {
    const frames = falsoNavegador();
    vendaLida = vendaCom([massa]);
    separado = [{ id: "m", quantidade: 2, descricao: "Monte sua massa", escolhas: null, observacoes: null }];
    expect(await imprimirComandaCozinha("v1", {})).toBe(true);
    expect(frames[0].srcdoc).not.toContain("REIMPRESSÃO");
    expect(frames[0].srcdoc).toContain("Caixa Um");
  });

  test("reimprimir segue a ordem de lançamento dos itens", async () => {
    const frames = falsoNavegador();
    const venda = vendaCom([{ ...massa, id: "b", descricao: "Segunda" }, { ...massa, id: "a", descricao: "Primeira" }]);
    venda.itens[0].created_at = "2026-12-14T10:00:02+00:00";
    venda.itens[1].created_at = "2026-12-14T10:00:01+00:00";
    vendaLida = venda;
    expect(await imprimirComandaCozinha("v1", { todos: true })).toBe(true);
    const html = frames[0].srcdoc;
    expect(html.indexOf("Primeira")).toBeLessThan(html.indexOf("Segunda"));
  });
});

describe("botão Enviar para a cozinha", () => {
  test("aberta: sempre à vista, ligado só com pendente", () => {
    expect(botaoEnviarCozinha("aberta", 0)).toMatchObject({ mostrar: true, ligado: false, aviso: null });
    expect(botaoEnviarCozinha("aberta", 2)).toMatchObject({ mostrar: true, ligado: true, rotulo: "Enviar para a cozinha (2)" });
  });
  test("finalizada: some sem pendente; com pendente aparece com aviso neutro (venda antiga, mesa ou correção)", () => {
    expect(botaoEnviarCozinha("finalizada", 0).mostrar).toBe(false);
    const b = botaoEnviarCozinha("finalizada", 1);
    expect(b).toMatchObject({ mostrar: true, ligado: true, rotulo: "Enviar para a cozinha (1)", aviso: "1 item ainda não foi para a cozinha." });
    expect(botaoEnviarCozinha("finalizada", 3).aviso).toBe("3 itens ainda não foram para a cozinha.");
    expect(b.aviso).not.toContain("correção");
  });
  test("cancelada: não aparece", () => {
    expect(botaoEnviarCozinha("cancelada", 1).mostrar).toBe(false);
  });
});
