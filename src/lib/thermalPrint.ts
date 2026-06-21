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
  const w = window.open("", "_blank", "width=720,height=800");
  if (!w) return;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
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
<script>window.onload=()=>{setTimeout(()=>{window.print();},150);};window.onafterprint=()=>window.close();</script>
</body></html>`);
  w.document.close();
}
