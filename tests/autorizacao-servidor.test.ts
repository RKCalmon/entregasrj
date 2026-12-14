import { beforeEach, describe, expect, test } from "bun:test";
import { autorizarOperacaoNoServidor, hashDoToken } from "../src/lib/autorizacao.server";
import { MSG_SEM_PERMISSAO } from "../src/lib/acesso.shared";

const LOJA = "loja-1";
const OPERADOR = "caixa-1";
const GERENTE = "gerente-1";
const VENDA = "00000000-0000-4000-8000-000000000001";
const SENHA_CERTA = "senha-do-gerente";

/** Sessão de quem pede: o que exigirNivel lê (loja ativa, nível nela, Master) e caixa_responsaveis. */
function sessao(nivel: string | null, responsaveis = [{ id: GERENTE, nome: "Gerente", cargo: "Gerente" }]) {
  const chamadas: Array<{ fn: string; args: unknown }> = [];
  return {
    chamadas,
    rpc: async (fn: string, args?: unknown) => {
      chamadas.push({ fn, args });
      if (fn === "deposito_atual_usuario") return { data: LOJA, error: null };
      if (fn === "meu_nivel") return { data: nivel, error: null };
      if (fn === "sou_master") return { data: false, error: null };
      if (fn === "caixa_responsaveis") return { data: responsaveis, error: null };
      return { data: null, error: null };
    },
  } as any;
}

/** Cliente de serviço falso: e-mail do perfil, versão do registro e as autorizações gravadas. */
function admin() {
  const gravadas: any[] = [];
  return {
    gravadas,
    from(tabela: string) {
      if (tabela === "caixa_autorizacoes") {
        return { insert: async (linha: any) => { gravadas.push(linha); return { error: null }; } };
      }
      const filtros: Array<[string, unknown]> = [];
      const chain: any = {
        select: () => chain,
        eq: (k: string, v: unknown) => { filtros.push([k, v]); return chain; },
        maybeSingle: async () => ({ data: tabela === "profiles" && filtros.some(([k, v]) => k === "id" && v === GERENTE) ? { email: "gerente@loja.local" } : null, error: null }),
      };
      return chain;
    },
    rpc: async (fn: string, args: any) => ({ data: fn === "caixa_registro_versao" && args._id === VENDA && args._deposito_id === LOJA ? "versao-1" : null, error: null }),
  };
}

/** Cliente de Auth falso: só a senha certa do gerente entra. */
function criarClienteAuth(tentativas: Array<{ email: string; password: string }>) {
  return () => ({
    auth: {
      signInWithPassword: async (c: { email: string; password: string }) => {
        tentativas.push(c);
        return c.password === SENHA_CERTA
          ? { data: { user: { id: GERENTE } }, error: null }
          : { data: { user: null }, error: { message: "Invalid login credentials" } };
      },
      signOut: async () => ({ error: null }),
    },
  });
}

const pedido = (extra: Record<string, unknown> = {}) => ({
  kind: "venda" as const, id: VENDA, action: "finalizar" as const, motivos: ["fiado_acima_limite" as const],
  valores: { fiado: 53 }, responsavelId: GERENTE, senha: SENHA_CERTA, ...extra,
});

describe("autorizarOperacao no servidor", () => {
  beforeEach(() => {
    process.env["SUPABASE_URL"] = "http://supabase.local";
    process.env["SUPABASE_PUBLISHABLE_KEY"] = "chave-publica";
  });

  test("responsável da lista com a senha certa recebe o código", async () => {
    const tentativas: any[] = [];
    const a = admin();
    const s = sessao("equipe");
    const { token } = await autorizarOperacaoNoServidor(s, OPERADOR, pedido(), { admin: a, criarClienteAuth: criarClienteAuth(tentativas) });
    expect(token.length).toBeGreaterThanOrEqual(64);
    expect(tentativas).toEqual([{ email: "gerente@loja.local", password: SENHA_CERTA }]);
    expect(s.chamadas).toContainEqual({ fn: "caixa_responsaveis", args: { _deposito_id: LOJA } });
    expect(a.gravadas.length).toBe(1);
  });

  test("senha errada é recusada e nada é gravado", async () => {
    const a = admin();
    await expect(autorizarOperacaoNoServidor(sessao("equipe"), OPERADOR, pedido({ senha: "errada" }), { admin: a, criarClienteAuth: criarClienteAuth([]) }))
      .rejects.toThrow("Senha incorreta ou acesso indisponível. Confira a senha do responsável.");
    expect(a.gravadas).toEqual([]);
  });

  test("quem não está na lista de responsáveis da loja é recusado antes da senha", async () => {
    const tentativas: any[] = [];
    const a = admin();
    await expect(autorizarOperacaoNoServidor(sessao("equipe", []), OPERADOR, pedido(), { admin: a, criarClienteAuth: criarClienteAuth(tentativas) }))
      .rejects.toThrow("O responsável não tem permissão neste estabelecimento.");
    expect(tentativas).toEqual([]);
    expect(a.gravadas).toEqual([]);
  });

  test("quem pede tem de ser da equipe da loja ativa", async () => {
    const a = admin();
    await expect(autorizarOperacaoNoServidor(sessao("cliente"), OPERADOR, pedido(), { admin: a, criarClienteAuth: criarClienteAuth([]) }))
      .rejects.toThrow(MSG_SEM_PERMISSAO);
    expect(a.gravadas).toEqual([]);
  });

  test("o código fica preso ao operador, à loja, ao registro, à ação, aos motivos e aos valores", async () => {
    const a = admin();
    const { token } = await autorizarOperacaoNoServidor(sessao("equipe"), OPERADOR, pedido(), { admin: a, criarClienteAuth: criarClienteAuth([]) });
    expect(a.gravadas[0]).toEqual({
      token_hash: await hashDoToken(token), operador_id: OPERADOR, responsavel_id: GERENTE, deposito_id: LOJA,
      registro_id: VENDA, tipo: "venda", acao: "finalizar", versao: "versao-1",
      motivos: ["fiado_acima_limite"], valores: { fiado: 53 },
    });
    // O banco guarda só o hash: o código em texto não aparece na linha.
    expect(JSON.stringify(a.gravadas[0])).not.toContain(token);
  });
});
