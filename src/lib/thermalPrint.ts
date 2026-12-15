import logoSistema from "@/assets/logo-entregas-preta-fundo-transparente.png.asset.json";
import { linhasDasEscolhas, type RetratoEscolhas } from "./opcoes.shared";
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

/** Dotted rule: printed as a real dotted line by the thermal stylesheet. */
export const dotted = (cols = COLS) => sep(".", cols);


export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) =>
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
  .thermal-receipt .receipt-logo {
    display: block; max-width: 64.8mm; width: auto; height: auto; max-height: 28.8mm;
    margin: 0 auto 4px; object-fit: contain;
    /* Thermal paper thins the logo: darken and fatten its strokes so it reads bold. */
    filter: grayscale(1) contrast(2.4) brightness(0.8)
      drop-shadow(0.6px 0 0 var(--receipt-ink)) drop-shadow(-0.6px 0 0 var(--receipt-ink))
      drop-shadow(0 0.6px 0 var(--receipt-ink)) drop-shadow(0 -0.6px 0 var(--receipt-ink));
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }

  .thermal-receipt .receipt-heading { font-size: 14px; }
  .thermal-receipt .receipt-detail { font-size: 10px; }
  .thermal-receipt .receipt-cancelada { border: 2px solid var(--receipt-ink); padding: 4px; margin: 4px 0; text-align: center; font-size: 16px; }
  .thermal-receipt .receipt-section { border-top: 1px dashed var(--receipt-ink); padding-top: 4px; margin-top: 4px; }
  .thermal-receipt .receipt-dotted { border-top: 1px dotted var(--receipt-ink); margin: 4px 0; }

  .thermal-receipt table { width: 100%; border-collapse: collapse; table-layout: fixed; font: inherit; }
  .thermal-receipt th { font-weight: inherit; border-bottom: 1px dashed var(--receipt-ink); }
  .thermal-receipt th:first-child, .thermal-receipt td:first-child { width: 40%; text-align: left; }
  .thermal-receipt th:nth-child(2), .thermal-receipt td:nth-child(2) { width: 14%; text-align: right; }
  .thermal-receipt th:nth-child(3), .thermal-receipt td:nth-child(3) { width: 23%; text-align: right; }
  .thermal-receipt th:last-child, .thermal-receipt td:last-child { width: 23%; text-align: right; }
  .thermal-receipt td { vertical-align: top; padding: 2px 0; }
  .thermal-receipt .receipt-escolhas td { width: auto; text-align: left; padding: 0 0 2px; font-size: 10px; }
  .thermal-receipt .receipt-escolha { padding-left: 3mm; }
  /* Comanda da cozinha: escolhas recuadas e a observação do item em destaque. */
  .thermal-receipt .receipt-sub { padding-left: 3mm; }
  .thermal-receipt .receipt-obs { padding-left: 3mm; font-size: 14px; text-decoration: underline; }
  .thermal-receipt .receipt-row { display: flex; justify-content: space-between; gap: 6px; }
  .thermal-receipt .receipt-row > span { min-width: 0; }
  .thermal-receipt .receipt-row span:last-child { text-align: right; }
  .thermal-receipt .receipt-report-table th, .thermal-receipt .receipt-report-table td { width: auto; text-align: left; padding: 3px 2px; }
  .thermal-receipt .receipt-report-table .receipt-number { text-align: right; }
  .thermal-receipt .receipt-report-item { border-bottom: 1px dashed var(--receipt-ink); padding: 4px 0; break-inside: avoid; }
  .thermal-receipt .receipt-gap { height: 12px; }
  .thermal-receipt thead { display: table-header-group; }
  .thermal-receipt tr { break-inside: avoid; }
  .thermal-receipt .receipt-footer { text-align: center; margin-top: 8px; }
  .thermal-receipt .receipt-footer .footer-gap { height: 12px; }
  .thermal-receipt .receipt-footer .footer-dotted { border-top: 1px dotted var(--receipt-ink); }
  .thermal-receipt .receipt-footer .receipt-footer-brand { font-size: 14px; }
  .thermal-receipt .receipt-footer .receipt-footer-phone { font-size: 12px; }
`;

/**
 * O documento que o PDF do WhatsApp rasteriza: o markup congelado do cupom (o mesmo da
 * impressão, com as escolhas recuadas) com os estilos térmicos compartilhados.
 */
export function receiptPdfDocument(content: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;} ${thermalReceiptStyles} .thermal-receipt{max-width:none;}</style></head><body>${content}</body></html>`;
}

export type ItemDoCupom = {
  descricao: string; quantidade: number; preco_unitario: number;
  escolhas?: RetratoEscolhas | null; observacoes?: string | null;
};

/**
 * As linhas da tabela de itens do cupom (tbody): descrição, quantidade, unitário e total, e
 * abaixo, numa linha da largura toda do cupom, as escolhas e a observação recuadas, em texto
 * menor e sem valor (o acréscimo já está no preco_unitario). O cupom na tela, a impressão e o
 * PDF do WhatsApp saem deste mesmo markup.
 * Segurança: todo campo que entra aqui (descrição, escolhas, observação e qualquer campo novo) vem
 * do cliente ou do dono e passa por escapeHtml antes de ir para o HTML; nunca interpole texto cru.
 */
export function cupomItensHtml(itens: ItemDoCupom[]): string {
  return itens.map((i) => {
    const qtd = Number(i.quantidade);
    const unitario = Number(i.preco_unitario);
    const linha = `<tr><td>${escapeHtml(String(i.descricao ?? ""))}</td><td>${qtd}</td>`
      + `<td>${escapeHtml(money(unitario))}</td><td>${escapeHtml(money(qtd * unitario))}</td></tr>`;
    const linhas = linhasDasEscolhas(i.escolhas ?? null, i.observacoes);
    if (linhas.length === 0) return linha;
    return `${linha}<tr class="receipt-escolhas"><td colspan="4">`
      + linhas.map((l) => `<p class="receipt-escolha">${escapeHtml(l)}</p>`).join("") + "</td></tr>";
  }).join("");
}

export type ThermalEmpresa = {
  nome_fantasia?: string | null; razao_social?: string | null; cnpj?: string | null;
  logo_url?: string | null; telefone?: string | null; whatsapp?: string | null;
  logradouro?: string | null; numero?: string | null; complemento?: string | null;
  bairro?: string | null; cidade?: string | null; uf?: string | null; cep?: string | null;
};

export function thermalHeaderHtml(empresa?: ThermalEmpresa | null) {
  const e = empresa;
  const address = [[e?.logradouro, e?.numero].filter(Boolean).join(", "), e?.complemento,
    e?.bairro, [e?.cidade, e?.uf].filter(Boolean).join("/"), e?.cep].filter(Boolean).join(" - ");
  // Cada estabelecimento imprime a logomarca cadastrada nele; sem cadastro, usa a do sistema.
  const logoSrc = e?.logo_url || logoSistema.url;
  const logo = `<img src="${escapeHtml(logoSrc)}" class="receipt-logo" alt="Logomarca">`;
  return `<div class="receipt-center">${logo}<p class="receipt-heading">${escapeHtml(e?.nome_fantasia || e?.razao_social || "Empresa")}</p>${e?.cnpj ? `<p class="receipt-detail">CNPJ ${escapeHtml(e.cnpj)}</p>` : ""}${address ? `<p class="receipt-detail">${escapeHtml(address)}</p>` : ""}${e?.telefone || e?.whatsapp ? `<p class="receipt-detail">Tel: ${escapeHtml(e.telefone || e.whatsapp || "")}</p>` : ""}</div>`;
}

export function thermalFooterHtml() {
  return `<div class="receipt-footer"><p>*** Obrigado pela preferência ***</p><div class="footer-gap"></div><div class="footer-dotted"></div><div class="footer-gap"></div><p class="receipt-footer-brand">Sistema desenvolvido por POWER SYS</p><p class="receipt-footer-phone">WhatsApp 21 98887-5050</p></div>`;
}

export function thermalDocumentHtml(body: string, title: string, empresa?: ThermalEmpresa | null) {
  return `<div class="thermal-receipt">${thermalHeaderHtml(empresa)}<div class="receipt-section receipt-center"><p class="receipt-heading">${escapeHtml(title.toUpperCase())}</p></div>${body}${thermalFooterHtml()}</div>`;
}

export function buildThermalLinesHtml(lines: string[], title: string, empresa?: ThermalEmpresa | null) {
  const name = empresa?.nome_fantasia || empresa?.razao_social;
  const body = lines.filter((line) => {
    const text = line.trim();
    return text.toUpperCase() !== title.toUpperCase() &&
      !(name && text.toUpperCase() === name.toUpperCase()) &&
      !(empresa?.cnpj && text.includes(empresa.cnpj) && text.startsWith("CNPJ"));
  }).map((line) => {
    if (!line.trim()) return '<div class="receipt-gap"></div>';
    if (/^[-=]{3,}$/.test(line.trim())) return '<div class="receipt-section"></div>';
    if (/^\.{3,}$/.test(line.trim())) return '<div class="receipt-dotted"></div>';
    if (/^\s{2,}\S/.test(line)) return `<p class="receipt-center">${escapeHtml(line.trim())}</p>`;

    const cells = line.trim().split(/\s{2,}/);
    if (cells.length > 1) return `<div class="receipt-row">${cells.map((cell) => `<span>${escapeHtml(cell)}</span>`).join("")}</div>`;
    return `<p>${escapeHtml(line.trim())}</p>`;
  }).join("");
  return thermalDocumentHtml(body, title, empresa);
}

export function printThermal(lines: string[], title = "Impressão", empresa?: ThermalEmpresa | null) {
  printThermalHtml(buildThermalLinesHtml(lines, title, empresa), title);
}

/**
 * Tira do documento as imagens que deram erro ao carregar, antes de imprimir: o logo do sistema é
 * um caminho da hospedagem do Lovable (/__l5e/assets-v1/...), que não existe em outro servidor (no
 * banco local saía o ícone de imagem quebrada), e o logo da loja pode ter saído do ar. Só o erro
 * conta (não naturalWidth 0, que um logo SVG sem tamanho próprio também tem): a imagem já completa
 * é conferida pelo decode(), que só rejeita a que não carregou; a que ainda carrega fica, e sai se
 * o erro chegar depois.
 */
export async function removerImagensQuebradas(images: ArrayLike<HTMLImageElement>): Promise<void> {
  await Promise.all(Array.from(images).map(async (image) => {
    if (!image.complete) {
      image.addEventListener("error", () => image.remove(), { once: true });
      return;
    }
    if (typeof image.decode !== "function") return;
    try {
      await image.decode();
    } catch {
      image.remove();
    }
  }));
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
    const imprimir = () => {
      try {
        printWindow.print();
      } catch {
        cleanup();
      }
    };
    const print = () => {
      const images = frame.contentDocument?.images ?? [];
      if (images.length === 0) return imprimir();
      void removerImagensQuebradas(images).catch(() => {}).then(imprimir);
    };
    setTimeout(() => {
      const images = Array.from(frame.contentDocument?.images ?? []);
      const ready = Promise.all(images.map((image) => image.complete ? Promise.resolve() :
        new Promise<void>((resolve) => {
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener("error", () => resolve(), { once: true });
        })));
      if (images.every((image) => image.complete)) print();
      else Promise.race([ready, new Promise<void>((resolve) => setTimeout(resolve, 5000))]).then(print);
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
