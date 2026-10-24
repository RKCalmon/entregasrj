import { afterEach, expect, test } from "bun:test";
import { printThermal, thermalReceiptStyles } from "../src/lib/thermalPrint";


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
