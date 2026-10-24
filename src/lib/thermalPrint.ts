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

export function printThermal(lines: string[], title = "Impressão") {
  const content = lines.join("\n");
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
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] ?? char)}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'Courier New', ui-monospace, monospace; font-size: 12px; color: #000; background: #fff; }
  pre { margin: 0; white-space: pre; font: inherit; text-align: left; }
  @media screen { body { padding: 16px; } pre { width: 80ch; } }
</style></head><body><pre>${content
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")}</pre>
</body></html>`;
  document.body.appendChild(frame);
}
