import { primeiroNome } from "./acesso.shared";

export type TipoIdentificador = "cpf" | "telefone";

/**
 * Uma escolha de login devolvida ao navegador: só o nome da loja, o primeiro nome e um token
 * opaco assinado no servidor (nunca CPF nem e-mail). O login termina em entrarComCandidato.
 */
export type CandidatoLogin = { token: string; loja: string; nome: string };

export type RespostaLogin = { candidatos: CandidatoLogin[] };

/** Candidato ainda no servidor: a conta de acesso (nula quando o cadastro não tem acesso). */
export type CandidatoInterno = { contaId: string | null; loja: string; nome: string };

/** Validade do token de escolha do login. */
export const VALIDADE_TOKEN_LOGIN_MS = 10 * 60 * 1000;

/** Mensagem única quando o limite de tentativas estoura. */
export const MSG_MUITAS_TENTATIVAS = "Muitas tentativas. Aguarde um minuto e tente de novo.";

/** Mensagem única de login recusado: não diz se a conta existe. */
export const MSG_LOGIN_RECUSADO = "CPF/celular ou senha incorretos. Verifique e tente novamente.";

/**
 * Monta o e-mail sintético da conta de auth a partir do identificador.
 * Celular sempre leva o prefixo "tel" — um celular de 11 dígitos (DDD + 9xxxx)
 * nunca pode ser confundido com um CPF.
 */
export function emailDeIdentificador(identificador: string, tipo: TipoIdentificador): string {
  const d = identificador.replace(/\D/g, "");
  return tipo === "cpf" ? `${d}@gestao.local` : `tel${d}@gestao.local`;
}

/**
 * Agrupa os cadastros de um mesmo celular por conta de acesso (conta_id resolvida no servidor)
 * ou, sem conta, pela identidade do cadastro (CPF quando informado, celular quando não).
 * Um cliente cadastrado em mais de um estabelecimento aparece uma única vez; quando o
 * celular pertence a pessoas diferentes, todas viram opções de escolha — o acesso nunca é
 * bloqueado por isso. O candidato não leva CPF nem e-mail, só o primeiro nome.
 */
export function mapearCandidatos(rows: Array<Record<string, unknown>>): CandidatoInterno[] {
  const porChave = new Map<string, CandidatoInterno>();
  for (const row of rows) {
    const cpf = String(row.cpf ?? "").replace(/\D/g, "");
    const telefone = String(row.telefone ?? "").replace(/\D/g, "");
    const whatsapp = String(row.whatsapp ?? "").replace(/\D/g, "");
    const email = typeof row.email_acesso === "string" ? row.email_acesso.toLowerCase() : "";
    const contaId = typeof row.conta_id === "string" && row.conta_id ? row.conta_id : null;
    const cpfAcesso = email.match(/^(\d{11})@gestao\.local$/)?.[1];
    const telefoneAcesso = email.match(/^tel(\d{10,11})@gestao\.local$/)?.[1];
    const tipo: TipoIdentificador = cpfAcesso || (!telefoneAcesso && cpf) ? "cpf" : "telefone";
    const identificador = cpfAcesso || telefoneAcesso || cpf || telefone || whatsapp;
    const chave = contaId ? `conta:${contaId}` : email || `${tipo}:${identificador}`;
    if ((!identificador && !contaId) || porChave.has(chave)) continue;
    porChave.set(chave, {
      contaId,
      loja: String((row.depositos as { nome?: string } | null)?.nome ?? ""),
      nome: primeiroNome(String(row.nome ?? "")),
    });
  }
  return [...porChave.values()];
}

// ---- Token de escolha do login (R26: "alvo|exp" cifrado com AES-GCM, Web Crypto) ----

const codificador = new TextEncoder();

function paraBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deBase64Url(texto: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(texto)) return null;
  try {
    const b = atob(texto.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (texto.length % 4)) % 4));
    return Uint8Array.from(b, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

const ROTULO_CHAVE_TOKEN = "entregas:login-candidato:aes-gcm:v1";
const TAMANHO_IV = 12; // 96 bits
const TAMANHO_TAG = 16; // tag do GCM (128 bits)

/**
 * Chave AES-256-GCM derivada do segredo do servidor (a chave de serviço): HMAC(segredo,
 * rótulo próprio do token). O segredo em si nunca cifra nada nem sai daqui.
 */
async function chaveDoToken(segredo: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", codificador.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const derivada = await crypto.subtle.sign("HMAC", base, codificador.encode(ROTULO_CHAVE_TOKEN));
  return crypto.subtle.importKey("raw", derivada, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/**
 * Token opaco "<base64url(iv)>.<base64url(AES-GCM("alvo|exp"))>", válido por 10 minutos.
 * IV aleatório de 96 bits por token; o alvo (uuid da conta ou "cpf:<dígitos>") e o prazo só
 * existem dentro do texto cifrado. O GCM autentica: qualquer alteração é recusada.
 */
export async function assinarTokenLogin(contaId: string, segredo: string, agora = Date.now()): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(TAMANHO_IV));
  const corpo = codificador.encode(`${contaId}|${agora + VALIDADE_TOKEN_LOGIN_MS}`);
  const cifra = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await chaveDoToken(segredo), corpo));
  return `${paraBase64Url(iv)}.${paraBase64Url(cifra)}`;
}

/**
 * Alvo do token, ou nulo se ele foi alterado, venceu ou foi cifrado com outra chave. A tag do
 * GCM é conferida pelo crypto.subtle.decrypt (comparação em tempo constante); o prazo vem de
 * dentro do texto cifrado.
 */
export async function lerTokenLogin(token: string, segredo: string, agora = Date.now()): Promise<string | null> {
  const partes = String(token ?? "").split(".");
  if (partes.length !== 2) return null;
  const iv = deBase64Url(partes[0]);
  const cifra = deBase64Url(partes[1]);
  if (!iv || !cifra || iv.length !== TAMANHO_IV || cifra.length <= TAMANHO_TAG) return null;
  let corpo: ArrayBuffer;
  try {
    corpo = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await chaveDoToken(segredo), cifra);
  } catch {
    return null;
  }
  const [contaId, exp, ...resto] = new TextDecoder().decode(corpo).split("|");
  if (resto.length || !contaId || !/^\d+$/.test(exp ?? "")) return null;
  return Number(exp) >= agora ? contaId : null;
}

// ---- Limite de tentativas ----

/**
 * IP de quem chama (R25): cf-connecting-ip (gravado pelo Cloudflare, não pelo cliente), depois
 * x-real-ip, depois o ÚLTIMO salto do x-forwarded-for (o Cloudflare acrescenta o IP real ao fim
 * de qualquer valor mandado pelo cliente; o primeiro salto é forjável). Sem nenhum,
 * "desconhecido" (o limite vale assim mesmo).
 */
export function ipDaRequisicao(headers: Headers | undefined | null): string {
  const ultimo = headers?.get("x-forwarded-for")?.split(",").map((v) => v.trim()).filter(Boolean).pop();
  const ip = headers?.get("cf-connecting-ip")?.trim() || headers?.get("x-real-ip")?.trim() || ultimo;
  return ip ? ip.slice(0, 64) : "desconhecido";
}

/** Chave do limite: "ip:<ip>:<acao>", "cel:<dígitos>:<acao>" ou "conta:<e-mail de acesso>:<acao>". */
export function chaveDeLimite(tipo: "ip" | "cel" | "conta", valor: string, acao: string): string {
  return `${tipo}:${tipo === "cel" ? valor.replace(/\D/g, "") : valor}:${acao}`;
}
