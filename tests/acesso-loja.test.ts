import { describe, expect, it } from "bun:test";
import { QueryClient } from "@tanstack/query-core";
import {
  carregarAcessoDaLoja,
  chaveDoAcesso,
  LojaMudouDuranteConsulta,
  type ServidorDeAcesso,
} from "../src/lib/acesso-loja";

/** Servidor falso: meu_nivel lê a loja gravada no perfil NO SERVIDOR, como o banco. */
function servidor(niveis: Record<string, string | null>) {
  const estado = { loja: "A" as string | null, equipeFalha: false };
  const s: ServidorDeAcesso = {
    async rpc(fn) {
      if (fn === "meu_nivel") return { data: estado.loja ? niveis[estado.loja] ?? null : null, error: null };
      return { data: false, error: null };
    },
    async lojaGravadaNoPerfil() { return estado.loja; },
    async equipeResumo() {
      if (estado.equipeFalha) throw new Error("equipe_resumo falhou");
      return [{ user_id: "u1", ativo: true, cargo_nome: "Caixa" }];
    },
  };
  return { s, estado };
}

const consultar = (qc: QueryClient, s: ServidorDeAcesso, loja: string) =>
  qc.fetchQuery({ queryKey: chaveDoAcesso("u1", loja), queryFn: () => carregarAcessoDaLoja(s, "u1", loja), retry: false });

describe("nível por loja no cache (A → B → A)", () => {
  it("a revalidação da chave A depois de trocar para B não grava o nível de B em A", async () => {
    const qc = new QueryClient();
    const { s, estado } = servidor({ A: "equipe", B: "cliente" });
    expect((await consultar(qc, s, "A")).nivel).toBe("equipe");

    // trocar(B): grava o perfil e invalida tudo; a chave A ainda ativa é buscada de novo.
    estado.loja = "B";
    await expect(qc.fetchQuery({
      queryKey: chaveDoAcesso("u1", "A"), queryFn: () => carregarAcessoDaLoja(s, "u1", "A"), staleTime: 0, retry: false,
    })).rejects.toBeInstanceOf(LojaMudouDuranteConsulta);
    expect((await consultar(qc, s, "B")).nivel).toBe("cliente");

    // Volta para A dentro do gcTime: o cache de A continua com o nível de A.
    estado.loja = "A";
    expect(qc.getQueryData<{ nivel: string }>(chaveDoAcesso("u1", "A"))?.nivel).toBe("equipe");
    expect((await consultar(qc, s, "A")).nivel).toBe("equipe");
  });

  it("o nome do cargo é só aparência: falha no equipe_resumo deixa o nome vazio, não derruba o acesso", async () => {
    const { s, estado } = servidor({ A: "equipe" });
    estado.equipeFalha = true;
    const acesso = await carregarAcessoDaLoja(s, "u1", "A");
    expect(acesso.nivel).toBe("equipe");
    expect(acesso.cargoNome).toBeNull();
    estado.equipeFalha = false;
    expect((await carregarAcessoDaLoja(s, "u1", "A")).cargoNome).toBe("Caixa");
  });

  it("falha do meu_nivel sobe (não vira sem acesso)", async () => {
    const { s } = servidor({ A: "equipe" });
    const falho: ServidorDeAcesso = { ...s, async rpc() { return { data: null, error: new Error("rede") }; } };
    await expect(carregarAcessoDaLoja(falho, "u1", "A")).rejects.toThrow("rede");
  });
});
