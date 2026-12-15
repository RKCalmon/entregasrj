import { z } from "zod";
import { linhasDasEscolhas, type RetratoEscolhas } from "./opcoes.shared";

export const GPS_INTERVAL_MS = 10_000;
export const GPS_STALE_MS = 35_000;
export const TRACKING_ORIGIN = "https://entregasrj.lovable.app";
export const APP_ORIGIN = "https://entregas.net.br";
export const trackingTokenSchema = z.string().regex(/^[a-f0-9]{64}$/);

const APP_ORIGINS = new Set([APP_ORIGIN, "https://www.entregas.net.br", TRACKING_ORIGIN]);
export function origemAppPermitida(origin: string) {
  if (APP_ORIGINS.has(origin)) return true;
  return /^https:\/\/[a-z0-9-]+\.lovable\.app$/.test(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin);
}
export const gpsSchema = z.object({
  entregaId: z.string().uuid(),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  precisao: z.number().finite().min(0).max(100_000),
});
export function trackingUrl(token: string, de?: string, retorno?: "/minhas-entregas") {
  const base = `${TRACKING_ORIGIN}/rastrear/${trackingTokenSchema.parse(token)}`;
  const search = new URLSearchParams();
  if (de && origemAppPermitida(de)) search.set("de", de);
  if (retorno === "/minhas-entregas") search.set("retorno", retorno);
  return search.size ? `${base}?${search}` : base;
}
/** Preserva a origem autenticada e aceita apenas a tela de retorno da equipe. */
export function retornoAppUrl(de?: string, retorno?: string) {
  const origem = de && origemAppPermitida(de) ? de : APP_ORIGIN;
  return `${origem}${retorno === "/minhas-entregas" ? retorno : "/"}`;
}
/** Para onde o app leva o cliente quando o rastreamento termina. */
export function meusPedidosUrl(de?: string) {
  return `${de && origemAppPermitida(de) ? de : APP_ORIGIN}/portal/pedidos`;
}
export function gpsDisponivel(status: string, atualizado: string | null, latitude: number | null, longitude: number | null, agora = Date.now()) {
  if (!gpsPosicaoVisivel(status, atualizado, latitude, longitude, agora)) return false;
  const idade = agora - Date.parse(atualizado ?? "");
  return Number.isFinite(idade) && idade >= 0 && idade <= GPS_STALE_MS;
}
/** Uma posição antiga continua visível, mas não é uma posição ao vivo. */
export function gpsPosicaoVisivel(status: string, atualizado: string | null, latitude: number | null, longitude: number | null, agora = Date.now()) {
  if (status !== "em_rota" || latitude === null || longitude === null || !atualizado) return false;
  const timestamp = Date.parse(atualizado);
  return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180 && Number.isFinite(timestamp) && timestamp <= agora;
}
export type TrackingView = {
  ativo: boolean;
  status?: string;
  numero?: number;
  destino?: string;
  destino_lat?: number | null;
  destino_lng?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  atualizado_em?: string | null;
  disponivel?: boolean;
};/** Link do WhatsApp com a mensagem de acompanhamento; sem telefone válido, o usuário escolhe o contato. */
export function rastreioWhatsAppUrl(link: string, telefone?: string | null) {
  return whatsAppUrl(`Acompanhe sua entrega: ${link}`, telefone);
}

/** Link do WhatsApp com o novo status da entrega; "saiu para entrega" leva também o link do rastreio. */
export function statusEntregaWhatsAppUrl({ numero, status, telefone, rastreio }: {
  numero?: number | null; status: string; telefone?: string | null; rastreio?: string | null;
}) {
  const linha = numero ? `Pedido #${numero}: ${status}.` : `${status}.`;
  return whatsAppUrl(rastreio ? `${linha}\nAcompanhe sua entrega: ${rastreio}` : linha, telefone);
}

function whatsAppUrl(mensagem: string, telefone?: string | null) {
  const texto = encodeURIComponent(mensagem);
  let num = (telefone ?? "").replace(/\D/g, "");
  if (num.length === 10 || num.length === 11) num = `55${num}`;
  return /^55\d{10,11}$/.test(num) ? `https://wa.me/${num}?text=${texto}` : `https://wa.me/?text=${texto}`;
}
type VendaDoAceite = { numero: number | null } | { numero: number | null }[] | null | undefined;
/** Aviso de nova entrega ao entregador: `numero` continua sendo o número do endereço e o
 * número do pedido vem em `pedidoNumero`, com o nome e a logomarca da loja que enviou. */
export function aceitePendenteEntregador<T extends { venda?: VendaDoAceite }>(
  entrega: T,
  cfg: { nome_fantasia?: string | null; logo_url?: string | null } | null | undefined,
  dep: { nome?: string | null } | null | undefined,
) {
  const { venda, ...resto } = entrega;
  const v = Array.isArray(venda) ? venda[0] : venda;
  return {
    ...resto,
    pedidoNumero: v?.numero ?? null,
    depositoNome: cfg?.nome_fantasia?.trim() || dep?.nome || "Estabelecimento",
    depositoLogo: cfg?.logo_url ?? null,
  };
}

/**
 * O item do pedido que verPedidoEntregador devolve ao navegador do entregador: descrição,
 * quantidade, subtotal, as linhas de texto das escolhas (linhasDasEscolhas, sem a observação) e a
 * observação do item. Nunca o retrato cru (ids e acréscimos ficam no servidor).
 */
export function itemDoPedidoEntregador(i: {
  quantidade: number | string; preco_unitario: number | string; subtotal?: number | string | null;
  escolhas?: RetratoEscolhas | null; observacoes?: string | null;
  produto?: { descricao?: string | null } | Array<{ descricao?: string | null }> | null;
}): { descricao: string; quantidade: number; subtotal: number; linhas: string[]; observacoes: string | null } {
  const p = Array.isArray(i.produto) ? i.produto[0] : i.produto;
  const observacoes = (i.observacoes ?? "").trim() || null;
  return {
    descricao: p?.descricao ?? "Produto", quantidade: Number(i.quantidade),
    subtotal: Number(i.subtotal ?? Number(i.quantidade) * Number(i.preco_unitario)),
    linhas: linhasDasEscolhas(i.escolhas ?? null, null),
    observacoes,
  };
}
