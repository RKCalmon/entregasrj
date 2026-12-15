// Imagem da prévia de links públicos (WhatsApp, redes sociais).
// Sem imagem própria, a hospedagem põe uma captura de tela da página (fica branca): sempre manda uma.
export const LOGO_ENTREGAS = "https://entregas.net.br/__l5e/assets-v1/c60b66ca-e738-4739-896f-0ff65b373c42/og-logo-entregas-novo.jpg";

/** Metatags de imagem com a logomarca da loja (só https) ou, sem ela, a logo do Entregas. */
export function imagemDaPrevia(logo?: string | null): Array<Record<string, string>> {
  const imagem = logo && /^https:\/\//.test(logo) ? logo : LOGO_ENTREGAS;
  return [{ property: "og:image", content: imagem }, { name: "twitter:image", content: imagem }];
}
