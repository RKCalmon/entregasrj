import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { RespostaLogin } from "./auth-login.shared";

export type { CandidatoLogin, RespostaLogin } from "./auth-login.shared";

/**
 * Resolve um identificador de login (CPF ou celular) em escolhas opacas: nome da loja,
 * primeiro nome e um token assinado no servidor (nunca CPF nem e-mail). Quando o mesmo
 * celular pertence a mais de um cadastro, devolve todos para o usuário escolher — nunca
 * bloqueia o acesso. Limite: 10 por minuto por IP e 5 por minuto por CPF/celular.
 */
export const resolverLoginIdentificador = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({ identificador: z.string().min(1).max(40) }),
  )
  .handler(async ({ data }): Promise<RespostaLogin> => {
    const digits = (data.identificador || "").replace(/\D/g, "");
    if (!digits) throw new Error("Informe seu CPF ou celular.");
    if (digits.length !== 10 && digits.length !== 11) throw new Error("CPF ou celular inválido.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { cabecalhosDaRequisicao, exigirLimiteDaBusca } = await import("./limite-consulta.server");
    const { candidatosDoIdentificador, segredoDoToken } = await import("./auth-login.server");
    await exigirLimiteDaBusca(supabaseAdmin, await cabecalhosDaRequisicao(), digits, "login");
    return candidatosDoIdentificador(supabaseAdmin, digits, segredoDoToken());
  });

/**
 * Termina o login no servidor com a escolha (token) e a senha, e devolve só os tokens da
 * sessão (o navegador chama supabase.auth.setSession). Limite: 10 por minuto por IP e 5 por
 * minuto por conta escolhida.
 */
export const entrarComCandidato = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({ token: z.string().min(1).max(600), senha: z.string().min(1).max(200) }),
  )
  .handler(async ({ data }): Promise<{ access_token: string; refresh_token: string }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { LIMITE_POR_IP, cabecalhosDaRequisicao, consumirLimites } = await import("./limite-consulta.server");
    const { chaveDeLimite, ipDaRequisicao } = await import("./auth-login.shared");
    const { entrarComToken, segredoDoToken } = await import("./auth-login.server");
    await consumirLimites(supabaseAdmin, [
      { chave: chaveDeLimite("ip", ipDaRequisicao(await cabecalhosDaRequisicao()), "entrar"), max: LIMITE_POR_IP },
    ]);
    const URL = process.env.SUPABASE_URL;
    const CHAVE_PUBLICA = process.env.SUPABASE_PUBLISHABLE_KEY;
    if (!URL || !CHAVE_PUBLICA) throw new Error("Não foi possível entrar agora. Tente novamente.");
    const { createClient } = await import("@supabase/supabase-js");
    // Cliente anônimo novo a cada chamada, sem sessão guardada: a sessão só volta ao navegador.
    const anonimo = createClient(URL, CHAVE_PUBLICA, {
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    return entrarComToken(supabaseAdmin, anonimo, segredoDoToken(), data.token, data.senha);
  });
