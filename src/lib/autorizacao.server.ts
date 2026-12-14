import type { MotivoAutorizacao, ValoresAutorizados } from "./autorizacao.shared";

/**
 * Confere a senha do responsável no Auth, num cliente à parte e sem sessão persistida: a sessão
 * do operador nunca é trocada. Chame só depois de conferir que ele é responsável da loja ativa
 * (caixa_responsaveis): o e-mail de acesso vem pelo cliente de serviço, porque a equipe não lê
 * perfis de outras pessoas (0051).
 */
export async function verificarSenhaResponsavel(responsavelId: string, senha: string): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: profile } = await supabaseAdmin.from("profiles").select("email").eq("id", responsavelId).maybeSingle();
  if (!profile?.email) throw new Error("O responsável não possui acesso cadastrado.");
  const { createClient } = await import("@supabase/supabase-js");
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Não foi possível verificar a senha neste momento.");
  const authClient = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: (input, init) => {
    const headers = new Headers(init?.headers);
    if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  } } });
  const { data: auth, error: authError } = await authClient.auth.signInWithPassword({ email: profile.email, password: senha });
  if (authError || auth.user?.id !== responsavelId) throw new Error("Senha incorreta ou acesso indisponível. Confira a senha do responsável.");
  await authClient.auth.signOut({ scope: "local" });
}

/** SHA-256 em hexadecimal: o banco guarda só o hash do código (autorizacao_consumir confere igual). */
export async function hashDoToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
}

/**
 * Grava a autorização de uso único (vale 5 minutos), presa ao operador, à loja, ao registro, à
 * ação, aos motivos, aos valores autorizados e à versão atual do registro. Devolve o código em texto, que só o operador
 * recebe; o banco guarda o hash.
 */
export async function gravarAutorizacao(entrada: {
  operadorId: string;
  responsavelId: string;
  depositoId: string;
  tipo: "venda" | "movimento" | "sessao";
  registroId: string;
  acao: string;
  motivos: MotivoAutorizacao[];
  valores?: ValoresAutorizados;
}): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: version, error: versionError } = await supabaseAdmin.rpc("caixa_registro_versao", { _tipo: entrada.tipo, _id: entrada.registroId, _deposito_id: entrada.depositoId });
  if (versionError || !version) throw new Error("Registro não encontrado neste estabelecimento.");
  const token = crypto.randomUUID() + crypto.randomUUID();
  const tokenHash = await hashDoToken(token);
  // TODO(tipos do Lovable): caixa_autorizacoes.motivos e .valores (0057) entram nos tipos gerados na regeneração.
  const linha = { token_hash: tokenHash, operador_id: entrada.operadorId, responsavel_id: entrada.responsavelId, deposito_id: entrada.depositoId, registro_id: entrada.registroId, tipo: entrada.tipo, acao: entrada.acao, versao: version, motivos: entrada.motivos, valores: entrada.valores ?? {} };
  const { error } = await supabaseAdmin.from("caixa_autorizacoes").insert(linha as never);
  if (error) throw new Error("Não foi possível registrar a autorização.");
  return token;
}
