import { thermalReceiptStyles } from "./thermalPrint";
import { receiptPdfDimensions } from "./receipt-whatsapp.shared";

/** Rasterize the frozen printed markup, not a separately reconstructed receipt. */
export async function createReceiptPdf(content: string, saleNumber: string): Promise<File> {
  const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
    import("html2canvas-pro"), import("jspdf"),
  ]);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.title = "Gerar PDF do cupom";
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:400px;height:1000px;border:0;pointer-events:none;";
  try {
    await new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;} ${thermalReceiptStyles} .thermal-receipt{max-width:none;}</style></head><body>${content}</body></html>`;
      document.body.appendChild(frame);
    });
    const doc = frame.contentDocument;
    const receipt = doc?.querySelector<HTMLElement>(".thermal-receipt");
    if (!doc || !receipt) throw new Error("Não foi possível preparar o cupom.");
    await doc.fonts.ready;
    // Inline remote logos; never silently omit the depot's identity on CORS failure.
    await Promise.all(Array.from(doc.images).map(async (image) => {
      const response = await fetch(image.src);
      if (!response.ok) throw new Error("Não foi possível carregar a logomarca do cupom.");
      const blob = await response.blob();
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Logomarca inválida."));
        reader.onerror = () => reject(new Error("Não foi possível ler a logomarca."));
        reader.readAsDataURL(blob);
      });
      image.src = url;
      await image.decode();
      // Canvas renderers do not implement CSS filters; freeze the actual print filter.
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Não foi possível preparar a logomarca.");
      context.filter = frame.contentWindow?.getComputedStyle(image).filter || "none";
      context.drawImage(image, 0, 0);
      image.style.filter = "none";
      image.src = canvas.toDataURL("image/png");
      await image.decode();
    }));
    const canvas = await html2canvas(receipt, { scale: 3, backgroundColor: null, logging: false });
    const size = receiptPdfDimensions(canvas.width, canvas.height);
    // Stay within PDF's maximum page length and preserve all content on long receipts.
    const maxContentHeight = 4900;
    const pageHeight = Math.min(size.contentHeight, maxContentHeight) + size.margin * 2;
    const pdf = new jsPDF({ unit: "mm", format: [size.paperWidth, pageHeight], orientation: pageHeight < size.paperWidth ? "landscape" : "portrait", compress: true });
    const pixelsPerMm = canvas.width / size.contentWidth;
    const sliceHeight = Math.floor(maxContentHeight * pixelsPerMm);
    for (let offset = 0; offset < canvas.height; offset += sliceHeight) {
      const slice = document.createElement("canvas");
      slice.width = canvas.width;
      slice.height = Math.min(sliceHeight, canvas.height - offset);
      const context = slice.getContext("2d");
      if (!context) throw new Error("Não foi possível gerar o PDF.");
      context.drawImage(canvas, 0, offset, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
      if (offset > 0) pdf.addPage([size.paperWidth, pageHeight]);
      pdf.addImage(slice.toDataURL("image/png"), "PNG", size.margin, size.margin, size.contentWidth, slice.height / pixelsPerMm);
    }
    return new File([pdf.output("blob")], `Cupom-${saleNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`, { type: "application/pdf" });
  } finally {
    frame.remove();
  }
}

export function downloadReceiptPdf(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}