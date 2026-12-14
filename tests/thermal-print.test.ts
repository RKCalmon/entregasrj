import { afterEach, expect, test } from "bun:test";
import { cupomItensHtml, printThermal, removerImagensQuebradas, thermalReceiptStyles } from "../src/lib/thermalPrint";
import { linhasMassa, retratoMassa } from "./escolhas-fixtures";


const originalDocument = globalThis.document;
const originalTimeout = globalThis.setTimeout;
afterEach(() => {
  globalThis.document = originalDocument;
  globalThis.setTimeout = originalTimeout;
});

test("printing uses a same-tab frame even when silent printing emits no afterprint", () => {
  const timers: Array<{ callback: () => void; delay: number }> = [];
  let printed = 0;
  let removed = false;
  let appended = false;
  const frame = {
    title: "", style: { cssText: "" }, srcdoc: "",
    setAttribute() {}, remove() { removed = true; },
    onload: () => {},
    contentWindow: { addEventListener() {}, print() { printed += 1; } },
  };
  globalThis.document = {
    createElement(tag: string) { expect(tag).toBe("iframe"); return frame; },
    body: { appendChild(value: unknown) { expect(value).toBe(frame); appended = true; } },
  } as unknown as Document;
  globalThis.setTimeout = ((callback: () => void, delay: number) => {
    timers.push({ callback, delay });
    return timers.length;
  }) as typeof setTimeout;
  printThermal(["Venda 111", "Total R$ 3,50"], "Cupom 111");
  expect(appended).toBe(true);
  expect(frame.srcdoc).toContain("Total R$ 3,50");
  frame.onload();
  timers.find((timer) => timer.delay === 150)?.callback();
  expect(printed).toBe(1);
  expect(removed).toBe(false);
  timers.find((timer) => timer.delay === 60_000)?.callback();
  expect(removed).toBe(true);
});

test("the printed logo is darkened and fattened so it reads bold", () => {
  const logo = thermalReceiptStyles.match(/\.receipt-logo\s*\{[^}]*\}/)?.[0] ?? "";
  expect(logo).toContain("grayscale(1)");
  expect(logo).toContain("contrast(2.4)");
  expect(logo).toContain("brightness(0.8)");
  expect(logo).toContain("drop-shadow(0.6px 0 0 var(--receipt-ink))");
  expect(logo).toContain("drop-shadow(-0.6px 0 0 var(--receipt-ink))");
  expect(logo).toContain("print-color-adjust: exact");
});

test("o cupom mostra as escolhas recuadas abaixo do item, com o preço só no preco_unitario", () => {
  const html = cupomItensHtml([
    { descricao: "Monte sua massa", quantidade: 1, preco_unitario: 39.9, escolhas: retratoMassa, observacoes: "sem cebola" },
    { descricao: "Água <gelada>", quantidade: 2, preco_unitario: 2.5, escolhas: null, observacoes: null },
  ]);
  for (const linha of linhasMassa) expect(html).toContain(`<p class="receipt-escolha">${linha}</p>`);
  expect(html).toContain("Massa: Penne");
  expect(html).toContain("+ Camarão");
  expect(html).toContain("OBS: sem cebola");
  // A linha do item: quantidade, unitário e total de 39,90 (o acréscimo já está no unitário).
  const massa = html.slice(0, html.indexOf("receipt-escolhas"));
  expect(massa.match(/39,90/g)?.length).toBe(2);
  // As escolhas ocupam a largura toda do cupom, numa linha só delas, sem valor em reais.
  const escolhas = html.match(/<tr class="receipt-escolhas">.*?<\/tr>/)?.[0] ?? "";
  expect(escolhas).toContain('colspan="4"');
  expect(escolhas).not.toContain("R$");
  // Item sem escolhas: uma linha só, e o texto é escapado.
  expect(html.match(/receipt-escolhas/g)?.length).toBe(1);
  expect(html).toContain("Água &lt;gelada&gt;");
  expect(html).toContain("5,00");
  // O estilo das linhas recuadas está nos estilos térmicos compartilhados (tela, impressão e PDF).
  expect(thermalReceiptStyles).toMatch(/\.receipt-escolhas td\s*\{[^}]*text-align: left/);
  expect(thermalReceiptStyles).toMatch(/\.receipt-escolha\s*\{[^}]*padding-left/);
});

test("imagem que não carregou (logo de caminho inexistente) sai antes de imprimir", () => {
  const removidas: string[] = [];
  const img = (nome: string, complete: boolean, naturalWidth: number) =>
    ({ complete, naturalWidth, remove() { removidas.push(nome); } }) as unknown as HTMLImageElement;
  removerImagensQuebradas([img("ok", true, 120), img("quebrada", true, 0), img("carregando", false, 0)]);
  expect(removidas).toEqual(["quebrada", "carregando"]);
});

test("a impressão tira as imagens quebradas do quadro antes de chamar print", () => {
  const timers: Array<{ callback: () => void; delay: number }> = [];
  const ordem: string[] = [];
  const quebrada = { complete: true, naturalWidth: 0, remove() { ordem.push("remove"); } };
  const frame = {
    title: "", style: { cssText: "" }, srcdoc: "", setAttribute() {}, remove() {}, onload: () => {},
    contentDocument: { images: [quebrada] },
    contentWindow: { addEventListener() {}, print() { ordem.push("print"); } },
  };
  globalThis.document = { createElement: () => frame, body: { appendChild() {} } } as unknown as Document;
  globalThis.setTimeout = ((callback: () => void, delay: number) => { timers.push({ callback, delay }); return timers.length; }) as typeof setTimeout;
  printThermal(["Venda 1"], "Cupom 1");
  frame.onload();
  timers.find((t) => t.delay === 150)?.callback();
  expect(ordem).toEqual(["remove", "print"]);
});
