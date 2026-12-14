import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { receiptPdfDimensions, receiptWhatsAppNumber, receiptWhatsAppUrl } from "../src/lib/receipt-whatsapp.shared";
import { cupomItensHtml, receiptPdfDocument, thermalReceiptStyles } from "../src/lib/thermalPrint";
import { linhasMassa, retratoMassa } from "./escolhas-fixtures";

test("WhatsApp uses the customer's registered number with Brazil country code", () => {
  expect(receiptWhatsAppNumber("(21) 98887-5050")).toBe("5521988875050");
  expect(receiptWhatsAppNumber("+55 (21) 98887-5050")).toBe("5521988875050");
});
test("missing or invalid WhatsApp requires a number instead of opening a wrong recipient", () => {
  expect(receiptWhatsAppNumber(null)).toBeNull();
  expect(receiptWhatsAppNumber("123")).toBeNull();
  expect(() => receiptWhatsAppUrl("123")).toThrow();
});
test("WhatsApp conversation carries the requested consumption message", () => {
  const url = new URL(receiptWhatsAppUrl("21988875050"));
  expect(url.pathname).toBe("/5521988875050");
  expect(url.searchParams.get("text")).toBe("Confira o seu consumo no Cupom");
});
test("PDF preserves 80 mm paper, 74 mm useful width and proportional receipt height", () => {
  expect(receiptPdfDimensions(740, 1480)).toEqual({ paperWidth: 80, contentWidth: 74, margin: 3, contentHeight: 148 });
});
test("o PDF do WhatsApp sai do mesmo markup congelado do cupom, com as escolhas", () => {
  const cupom = `<div class="thermal-receipt"><table><tbody>${cupomItensHtml([
    { descricao: "Monte sua massa", quantidade: 1, preco_unitario: 39.9, escolhas: retratoMassa, observacoes: "sem cebola" },
  ])}</tbody></table></div>`;
  const doc = receiptPdfDocument(cupom);
  expect(doc).toContain(cupom);
  for (const linha of linhasMassa) expect(doc).toContain(linha);
  expect(doc).toContain(thermalReceiptStyles);
});
test("receipt-whatsapp.shared não importa thermalPrint (o documento do PDF mora em thermalPrint)", () => {
  const fonte = readFileSync(new URL("../src/lib/receipt-whatsapp.shared.ts", import.meta.url), "utf8");
  expect(fonte.includes("thermalPrint")).toBe(false);
  expect(fonte.includes("receiptPdfDocument")).toBe(false);
});
