import { onlyDigits } from "./validators";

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
 * Nome do PDF do cupom: "Cupom Beto Calmon - Pedido 12.pdf" (sem cliente: "Cupom - Pedido 12.pdf").
 * Tira os caracteres que o Windows e o WhatsApp não aceitam em nome de arquivo.
 */
export function nomeArquivoCupom({ numero, cliente }: { numero?: number | string | null; cliente?: string | null }): string {
  const limpar = (t: string) => t.replace(/[\\/:*?"<>|#%{}~&]/g, " ").replace(/[\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim();
  const nome = limpar(cliente ?? "").slice(0, 60).trim();
  const pedido = limpar(String(numero ?? ""));
  return `${["Cupom", nome].filter(Boolean).join(" ")}${pedido ? ` - Pedido ${pedido}` : ""}.pdf`;
}

/**
 * Celular/tablet: o menu de compartilhar do aparelho leva o PDF e a mensagem ao WhatsApp.
 * No computador esse menu é o do Windows/macOS (o Windows recusa o PDF e não lista o WhatsApp Web),
 * então lá o caminho é baixar o PDF e abrir a conversa.
 */
export function compartilharPeloAparelho(nav: { userAgent?: string; maxTouchPoints?: number; userAgentData?: { mobile?: boolean } } | undefined): boolean {
  if (!nav) return false;
  if (typeof nav.userAgentData?.mobile === "boolean") return nav.userAgentData.mobile;
  const ua = nav.userAgent ?? "";
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  // iPadOS se apresenta como Mac, mas tem toque.
  return /Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1;
}
