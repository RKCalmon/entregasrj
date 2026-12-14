import { onlyDigits } from "./validators";
import { thermalReceiptStyles } from "./thermalPrint";

export const RECEIPT_WHATSAPP_MESSAGE = "Confira o seu consumo no Cupom";

export function receiptWhatsAppNumber(value?: string | null): string | null {
  const digits = onlyDigits(value);
  const national = digits.length === 12 || digits.length === 13
    ? (digits.startsWith("55") ? digits.slice(2) : "") : digits;
  if (!/^[1-9]\d[2-9]\d{7,8}$/.test(national)) return null;
  return `55${national}`;
}

export function receiptWhatsAppUrl(number: string): string {
  const valid = receiptWhatsAppNumber(number);
  if (!valid) throw new Error("Informe um WhatsApp válido com DDD.");
  return `https://wa.me/${valid}?text=${encodeURIComponent(RECEIPT_WHATSAPP_MESSAGE)}`;
}

export function receiptPdfDimensions(widthPx: number, heightPx: number) {
  if (widthPx <= 0 || heightPx <= 0) throw new Error("O cupom está vazio.");
  return { paperWidth: 80, contentWidth: 74, margin: 3, contentHeight: heightPx * 74 / widthPx };
}

/**
 * O documento que o PDF do WhatsApp rasteriza: o markup congelado do cupom (o mesmo da
 * impressão, com as escolhas recuadas) com os estilos térmicos compartilhados.
 */
export function receiptPdfDocument(content: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;} ${thermalReceiptStyles} .thermal-receipt{max-width:none;}</style></head><body>${content}</body></html>`;
}
