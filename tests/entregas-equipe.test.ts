import { describe, expect, it } from "bun:test";
import {
  avisoDeNovaEntrega, entregaParaAvisoDeStatus, entregasConcluidasDaEquipe, entregasEmRotaDaEquipe,
  usuarioDoEntregadorDaEntrega, type ClientesDoServidor,
} from "../src/lib/entregas-equipe.server";

const L1 = "loja-1";
const L2 = "loja-2";
const MSG = "Você não tem permissão para isso.";
const ze = { user_id: "u-ze", ativo: true, nome: "Zé Entregador" };

const entregas = [
  { id: "e1", deposito_id: L1, status: "pendente", aceite: "pendente", destinatario: "Ana", entregue_em: null, created_at: "2026-12-14",
    entregador: ze, venda: { numero: 7, status: "finalizada", cliente_id: "c1", taxa_entrega: 5 }, rastreio: null },
  { id: "e2", deposito_id: L1, status: "em_rota", aceite: "aceita", destinatario: "Bia", entregue_em: null, created_at: "2026-12-14",
    entregador: ze, venda: { numero: 8, status: "finalizada", cliente_id: "c1", taxa_entrega: 5 }, rastreio: null },
  { id: "e3", deposito_id: L1, status: "entregue", aceite: "aceita", destinatario: "Cid", entregue_em: "2026-12-14", created_at: "2026-12-14",
    entregador: ze, venda: { numero: 9, status: "finalizada", cliente_id: "c1", taxa_entrega: 5 }, rastreio: null },
  { id: "e9", deposito_id: L2, status: "entregue", aceite: "aceita", destinatario: "Outra loja", entregue_em: "2026-12-14", created_at: "2026-12-14",
    entregador: ze, venda: { numero: 1, status: "finalizada", cliente_id: "c9", taxa_entrega: 5 }, rastreio: null },
];
const tabelas: Record<string, any[]> = {
  entregas,
  clientes: [{ id: "c1", deposito_id: L1, cpf: null, telefone: "21999990000", whatsapp: null, portal_usuario_id: "u-ana" }],
  empresa_config: [{ deposito_id: L1, nome_fantasia: " Depósito Um ", logo_url: "logo.png" }],
  entrega_rastreios: [{ entrega_id: "e2", token: "t".repeat(64), ativo: true }],
};

/**
 * Cliente falso. "caixa": a sessão do caixa da L1; como no RLS desde 0051, o cadastro do
 * entregador embutido em entregas volta null (só o gerente lê funcionarios). "servico": o
 * cliente de serviço, que vê tudo e registra os filtros usados.
 */
function cliente(papel: "caixa" | "servico") {
  const filtros: Array<[string, string, unknown]> = [];
  const fake = {
    filtros,
    leituras: [] as string[],
    rpc: async (fn: string) => {
      const respostas: Record<string, unknown> = { deposito_atual_usuario: L1, meu_nivel: "equipe", sou_master: false, entregador_da_entrega: false };
      return { data: respostas[fn] ?? null, error: null };
    },
    from(tabela: string) {
      fake.leituras.push(tabela);
      const conds: Array<(r: any) => boolean> = [];
      const linhas = () => (tabelas[tabela] ?? []).filter((r) => conds.every((c) => c(r)))
        .map((r) => (papel === "caixa" && "entregador" in r ? { ...r, entregador: null } : r));
      const chain: any = {
        select: () => chain,
        order: () => chain,
        eq: (k: string, v: unknown) => { filtros.push([tabela, k, v]); conds.push((r) => r[k] === v); return chain; },
        in: (k: string, vs: unknown[]) => { filtros.push([tabela, k, vs]); conds.push((r) => vs.includes(r[k])); return chain; },
        maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
        then: (ok: any, erro: any) => Promise.resolve({ data: linhas(), error: null }).then(ok, erro),
      };
      return chain;
    },
  };
  return fake;
}

function servidor() {
  const usuario = cliente("caixa");
  const admin = cliente("servico");
  const c = { usuario, admin, userId: "u-caixa" } as unknown as ClientesDoServidor;
  return { c, usuario, admin };
}

describe("funções do servidor para a equipe não dependem de o caixa ler funcionarios", () => {
  it("o caixa avisa o entregador da nova entrega (sem semAcesso falso)", async () => {
    const { c, usuario, admin } = servidor();
    const aviso = await avisoDeNovaEntrega(c, "e1");
    expect(aviso).toEqual({ enviar: true, entregadorUserId: "u-ze", entregaId: "e1", numero: 7, nomeLoja: "Depósito Um", logo: "logo.png" });
    expect(usuario.leituras).toEqual([]);
    expect(admin.filtros).toContainEqual(["entregas", "deposito_id", L1]);
  });

  it("(como era) lendo com a sessão do caixa, o entregador some e o aviso vira semAcesso", async () => {
    const usuario = cliente("caixa");
    const comoEra = { usuario, admin: usuario, userId: "u-caixa" } as unknown as ClientesDoServidor;
    expect(await avisoDeNovaEntrega(comoEra, "e1")).toEqual({ enviar: false, semAcesso: true });
    expect(await usuarioDoEntregadorDaEntrega(comoEra, "e2")).toBeNull();
  });

  it("o aviso de status ao cliente leva o nome do entregador", async () => {
    const { c, admin } = servidor();
    const lido = await entregaParaAvisoDeStatus(c, "e2");
    expect(lido?.entregadorNome).toBe("Zé Entregador");
    expect(lido?.cliente.id).toBe("c1");
    expect(admin.filtros).toContainEqual(["entregas", "deposito_id", L1]);
  });

  it("o rastreador é sincronizado com a conta do entregador", async () => {
    const { c, admin } = servidor();
    expect(await usuarioDoEntregadorDaEntrega(c, "e2")).toBe("u-ze");
    expect(admin.filtros).toContainEqual(["entregas", "deposito_id", L1]);
  });

  it("entrega de outra loja não é alcançada pelo caixa da L1", async () => {
    const { c } = servidor();
    await expect(usuarioDoEntregadorDaEntrega(c, "e9")).rejects.toThrow("Entrega não encontrada.");
    await expect(avisoDeNovaEntrega(c, "e9")).rejects.toThrow("Entrega não encontrada neste estabelecimento.");
  });

  it("as listas da equipe mostram o nome do entregador e só a loja ativa", async () => {
    const { c } = servidor();
    const concluidas = await entregasConcluidasDaEquipe(c, L1);
    expect(concluidas.map((e: any) => [e.id, e.entregador?.nome])).toEqual([["e3", "Zé Entregador"]]);
    const emRota = await entregasEmRotaDaEquipe(c, L1);
    expect(emRota).toEqual([{ id: "e2", destinatario: "Bia", entregador: "Zé Entregador", numero: 8, token: "t".repeat(64) }]);
  });

  it("pedir as listas de outra loja que não a ativa é negado", async () => {
    const { c } = servidor();
    await expect(entregasConcluidasDaEquipe(c, L2)).rejects.toThrow(MSG);
    await expect(entregasEmRotaDaEquipe(c, L2)).rejects.toThrow(MSG);
  });
});
