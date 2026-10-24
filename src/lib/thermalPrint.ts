// Helpers para impressão em impressora térmica (80 colunas)

export const COLS = 80;

export const money = (n: number) =>
  Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function row(label: string, value: string, cols = COLS): string {
  const l = String(label ?? "");
  const v = String(value ?? "");
  if (l.length + v.length >= cols) return l + " " + v;
  return l + " ".repeat(cols - l.length - v.length) + v;
}

export function center(text: string, cols = COLS): string {
  const t = String(text ?? "");
  if (t.length >= cols) return t;
  const left = Math.floor((cols - t.length) / 2);
  return " ".repeat(left) + t;
}

export function sep(char = "-", cols = COLS): string {
  return char.repeat(cols);
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

// Shared by the receipt preview and its frozen print copy.
export const thermalReceiptStyles = `
  .thermal-receipt {
    --receipt-ink: #000;
    --receipt-paper: #fff;
    box-sizing: border-box; width: 74mm; max-width: 100%; margin: 0 auto;
    background: var(--receipt-paper); color: var(--receipt-ink);
    font-family: Arial, sans-serif; font-weight: 700; font-size: 12px;
    line-height: 1.35; letter-spacing: 0; overflow-wrap: anywhere;
  }
  .thermal-receipt * { box-sizing: border-box; }
  .thermal-receipt p { margin: 0; }
  .thermal-receipt .receipt-center { text-align: center; }
  .thermal-receipt .receipt-logo { display: block; max-width: 64.8mm; width: auto; height: auto; max-height: 28.8mm; margin: 0 auto 4px; object-fit: contain; }
  .thermal-receipt .receipt-heading { font-size: 14px; }
  .thermal-receipt .receipt-detail { font-size: 10px; }
  .thermal-receipt .receipt-section { border-top: 1px dashed var(--receipt-ink); padding-top: 4px; margin-top: 4px; }
  .thermal-receipt table { width: 100%; border-collapse: collapse; table-layout: fixed; font: inherit; }
  .thermal-receipt th { font-weight: inherit; border-bottom: 1px dashed var(--receipt-ink); }
  .thermal-receipt th:first-child, .thermal-receipt td:first-child { width: 40%; text-align: left; }
  .thermal-receipt th:nth-child(2), .thermal-receipt td:nth-child(2) { width: 14%; text-align: right; }
  .thermal-receipt th:nth-child(3), .thermal-receipt td:nth-child(3) { width: 23%; text-align: right; }
  .thermal-receipt th:last-child, .thermal-receipt td:last-child { width: 23%; text-align: right; }
  .thermal-receipt td { vertical-align: top; padding: 2px 0; }
  .thermal-receipt .receipt-row { display: flex; justify-content: space-between; gap: 6px; }
  .thermal-receipt .receipt-row span:last-child { text-align: right; }
  .thermal-receipt .receipt-footer { text-align: center; margin-top: 8px; }
  .thermal-receipt .receipt-footer .footer-gap { height: 12px; }
  .thermal-receipt .receipt-footer .footer-dotted { border-top: 1px dotted var(--receipt-ink); }
  .thermal-receipt .receipt-footer .receipt-footer-brand { font-size: 14px; }
  .thermal-receipt .receipt-footer .receipt-footer-phone { font-size: 12px; }
`;

export function printThermal(lines: string[], title = "Impressão") {
  printThermalHtml(`<pre>${escapeHtml(lines.join("\n"))}</pre>`, title);
}

/** Only trusted, application-rendered markup may be passed here. */
export function printThermalHtml(content: string, title = "Impressão") {
  // Print in the current tab: Edge silent printing may never fire afterprint,
  // leaving a popup displaying the receipt over the next sale.
  const frame = document.createElement("iframe");
  frame.title = title;
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;pointer-events:none;";
  const cleanup = () => frame.remove();
  frame.onload = () => {
    const printWindow = frame.contentWindow;
    if (!printWindow) return cleanup();
    printWindow.addEventListener("afterprint", cleanup, { once: true });
    // Cleanup is not a completion signal: allow silent print engines time to spool.
    setTimeout(cleanup, 60_000);
    setTimeout(() => {
      try {
        printWindow.print();
      } catch {
        cleanup();
      }
    }, 150);
  };
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page { size: 80mm auto; margin: 3mm; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'Courier New', ui-monospace, monospace; font-size: 12px; color: #000; background: #fff; }
  pre { margin: 0; white-space: pre; font: inherit; text-align: left; }
  @media screen { body { padding: 16px; } pre { width: 80ch; } }
  ${thermalReceiptStyles}
  /* A hidden iframe has a zero-width screen viewport; receipt width must remain
     physical even before the browser switches to its print page viewport. */
  .thermal-receipt { max-width: none; }
</style></head><body>${content}
</body></html>`;
  document.body.appendChild(frame);
}
