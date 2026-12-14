import { afterEach, describe, expect, it } from "bun:test";
import { CATALOGO_ESPERA_MS, CATALOGO_GRACA_MS, REALTIME_TABLES, subscribeToCatalogo, subscribeToChanges } from "../src/lib/realtime-sync";

type Client = Parameters<typeof subscribeToChanges>[0];
const globals = globalThis as unknown as { window: unknown; document: unknown };
const original = { window: globals.window, document: globals.document };

afterEach(() => {
  globals.window = original.window;
  globals.document = original.document;
});

function setup() {
  const intervals: number[] = [];
  const windowTarget = Object.assign(new EventTarget(), {
    setInterval: (_fn: () => void, ms: number) => { intervals.push(ms); return intervals.length; },
    clearInterval: () => {},
  });
  const documentTarget = Object.assign(new EventTarget(), { visibilityState: "visible" });
  globals.window = windowTarget;
  globals.document = documentTarget;

  const handlers = new Map<string, () => void>();
  let statusCallback: (status: string) => void = () => {};
  let channelName = "";
  let removeCount = 0;
  let refreshes = 0;
  const channel = {
    on(_event: string, options: { table: string }, callback: () => void) {
      handlers.set(options.table, callback);
      return channel;
    },
    subscribe(callback: (status: string) => void) {
      statusCallback = callback;
      return channel;
    },
  };
  const client = {
    channel(name: string) { channelName = name; return channel; },
    removeChannel() { removeCount += 1; },
  } as unknown as Client;

  const cleanup = subscribeToChanges(client, REALTIME_TABLES, () => { refreshes += 1; });
  return {
    cleanup,
    intervals,
    handlers,
    windowTarget,
    documentTarget,
    refreshes: () => refreshes,
    clearRefreshes: () => { refreshes = 0; },
    channelName: () => channelName,
    removeCount: () => removeCount,
    status: (value: string) => statusCallback(value),
  };
}

describe("sincronização imediata", () => {
  it("não assina mesas inexistente que interrompe todas as entregas", () => {
    expect(REALTIME_TABLES).not.toContain("mesas");
    expect(REALTIME_TABLES).toContain("entregas");
    expect(REALTIME_TABLES).toContain("pedidos_app");
  });

  it("assina os pagamentos da venda (pagamento dividido, publicados na 0059)", () => {
    expect(REALTIME_TABLES).toContain("venda_pagamentos");
  });

  it("assina as opções do cardápio e as embalagens (publicadas na 0066)", () => {
    for (const tabela of ["opcao_grupos", "opcoes", "opcao_precos", "produto_opcao_grupos", "produto_embalagens"]) {
      expect(REALTIME_TABLES).toContain(tabela);
    }
  });

  it("atualiza no evento de entrega sem esperar polling", () => {
    const s = setup();
    s.status("SUBSCRIBED");
    s.clearRefreshes();
    s.handlers.get("entregas")?.();
    expect(s.refreshes()).toBe(1);
    expect(s.intervals).toHaveLength(0);
    s.cleanup();
  });

  it("recupera alterações perdidas ao reconectar", () => {
    const s = setup();
    s.status("SUBSCRIBED");
    s.status("CLOSED");
    s.clearRefreshes();
    s.status("SUBSCRIBED");
    expect(s.refreshes()).toBe(1);
    s.cleanup();
  });

  it("mantém polling desligado e recupera ao retornar ao app", () => {
    const s = setup();
    s.status("CLOSED");
    expect(s.intervals).toHaveLength(0);
    s.clearRefreshes();
    s.windowTarget.dispatchEvent(new Event("online"));
    s.documentTarget.dispatchEvent(new Event("visibilitychange"));
    expect(s.refreshes()).toBe(2);
    s.cleanup();
  });

  it("canais únicos e limpeza impedem assinaturas duplicadas", () => {
    const a = setup();
    const b = setup();
    expect(a.channelName()).not.toBe(b.channelName());
    a.cleanup();
    a.status("SUBSCRIBED");
    a.handlers.get("entregas")?.();
    a.windowTarget.dispatchEvent(new Event("online"));
    expect(a.refreshes()).toBe(0);
    expect(a.removeCount()).toBe(1);
    b.cleanup();
  });
});

describe("aviso de catálogo (catalogo:<deposito_id>, evento mudou)", () => {
  function catalogo() {
    const intervals = new Map<number, () => void>();
    const timeouts = new Map<number, { fn: () => void; ms: number }>();
    let proximo = 0;
    const windowTarget = Object.assign(new EventTarget(), {
      setInterval: (fn: () => void) => { proximo += 1; intervals.set(proximo, fn); return proximo; },
      clearInterval: (id: number) => { intervals.delete(id); },
      setTimeout: (fn: () => void, ms: number) => { proximo += 1; timeouts.set(proximo, { fn, ms }); return proximo; },
      clearTimeout: (id: number) => { timeouts.delete(id); },
    });
    const passarGraca = () => { for (const [id, t] of [...timeouts]) { if (t.ms !== CATALOGO_GRACA_MS) continue; timeouts.delete(id); t.fn(); } };
    // Espera do aviso "mudou" (minor da revisão final): um refresh por janela, no fim dela.
    const passarEspera = () => { for (const [id, t] of [...timeouts]) { if (t.ms !== CATALOGO_ESPERA_MS) continue; timeouts.delete(id); t.fn(); } };
    const esperas = () => [...timeouts.values()].filter((t) => t.ms === CATALOGO_ESPERA_MS).length;
    const documentTarget = Object.assign(new EventTarget(), { visibilityState: "visible" });
    globals.window = windowTarget;
    globals.document = documentTarget;
    const canais: Array<{ topico: string; eventos: string[]; status: (s: string) => void; broadcast: () => void; subscribes: number }> = [];
    let removidos = 0;
    const client = {
      channel(topico: string) {
        const registro = { topico, eventos: [] as string[], status: (_s: string) => {}, broadcast: () => {}, subscribes: 0 };
        canais.push(registro);
        const channel = {
          on(tipo: string, filtro: { event: string }, cb: () => void) { registro.eventos.push(`${tipo}:${filtro.event}`); registro.broadcast = cb; return channel; },
          subscribe(cb: (s: string) => void) { registro.subscribes += 1; registro.status = cb; return channel; },
        };
        return channel;
      },
      removeChannel() { removidos += 1; },
    } as unknown as Client;
    return { client, canais, intervals, timeouts, passarGraca, passarEspera, esperas, windowTarget, removidos: () => removidos };
  }

  it("escuta o broadcast mudou no canal da loja e atualiza no fim da espera", () => {
    const c = catalogo();
    let refreshes = 0;
    const cleanup = subscribeToCatalogo(c.client, "dep-1", () => { refreshes += 1; });
    expect(c.canais).toHaveLength(1);
    expect(c.canais[0].topico).toBe("catalogo:dep-1");
    expect(c.canais[0].eventos).toEqual(["broadcast:mudou"]);
    c.canais[0].status("SUBSCRIBED");
    refreshes = 0;
    c.canais[0].broadcast();
    expect(refreshes).toBe(0);
    c.passarEspera();
    expect(refreshes).toBe(1);
    cleanup();
  });

  it("minor da revisão final: uma rajada de mudou (o tópico é público) vira um refresh por janela, sem adiar para sempre", () => {
    const c = catalogo();
    let refreshes = 0;
    const cleanup = subscribeToCatalogo(c.client, "dep-1b", () => { refreshes += 1; });
    c.canais[0].status("SUBSCRIBED");
    refreshes = 0;
    for (let i = 0; i < 50; i++) c.canais[0].broadcast();
    expect(refreshes).toBe(0);
    expect(c.esperas()).toBe(1);
    expect(CATALOGO_ESPERA_MS).toBeGreaterThanOrEqual(1000);
    expect(CATALOGO_ESPERA_MS).toBeLessThanOrEqual(2000);
    c.passarEspera();
    expect(refreshes).toBe(1);
    // Nova rajada depois da janela: mais um refresh.
    c.canais[0].broadcast(); c.canais[0].broadcast();
    c.passarEspera();
    expect(refreshes).toBe(2);
    // Ao sair com uma espera pendente, ela é cancelada.
    c.canais[0].broadcast();
    expect(c.esperas()).toBe(1);
    cleanup();
    c.passarGraca();
    expect(c.esperas()).toBe(0);
    expect(refreshes).toBe(2);
  });

  it("duas telas na mesma loja dividem um único canal e só a última remove", () => {
    const c = catalogo();
    let a = 0; let b = 0;
    const sairA = subscribeToCatalogo(c.client, "dep-2", () => { a += 1; });
    const sairB = subscribeToCatalogo(c.client, "dep-2", () => { b += 1; });
    expect(c.canais).toHaveLength(1);
    expect(c.canais[0].subscribes).toBe(1);
    c.canais[0].broadcast();
    c.passarEspera();
    expect([a, b]).toEqual([1, 1]);
    sairA();
    expect(c.removidos()).toBe(0);
    c.canais[0].broadcast();
    c.passarEspera();
    expect([a, b]).toEqual([1, 2]);
    sairB();
    expect(c.removidos()).toBe(0);
    c.passarGraca();
    expect(c.removidos()).toBe(1);
  });

  it("recupera ao reconectar e só consulta periodicamente enquanto desconectado", () => {
    const c = catalogo();
    let refreshes = 0;
    const cleanup = subscribeToCatalogo(c.client, "dep-3", () => { refreshes += 1; });
    c.canais[0].status("SUBSCRIBED");
    expect(c.intervals.size).toBe(0);
    c.canais[0].status("CHANNEL_ERROR");
    expect(c.intervals.size).toBe(1);
    refreshes = 0;
    [...c.intervals.values()][0]();
    expect(refreshes).toBe(1);
    c.canais[0].status("SUBSCRIBED");
    expect(c.intervals.size).toBe(0);
    expect(refreshes).toBe(2);
    cleanup();
  });

  it("depois de sair não atualiza mais nem deixa consulta periódica", () => {
    const c = catalogo();
    let refreshes = 0;
    const cleanup = subscribeToCatalogo(c.client, "dep-4", () => { refreshes += 1; });
    c.canais[0].status("TIMED_OUT");
    cleanup();
    refreshes = 0;
    c.canais[0].broadcast();
    c.windowTarget.dispatchEvent(new Event("online"));
    expect(refreshes).toBe(0);
    expect(c.intervals.size).toBe(0);
  });

  it("remontagem rápida na mesma loja (cardápio → finalizar pedido) reaproveita o canal vivo", () => {
    const c = catalogo();
    let antes = 0; let depois = 0;
    const sairCardapio = subscribeToCatalogo(c.client, "dep-5", () => { antes += 1; });
    c.canais[0].status("SUBSCRIBED");
    sairCardapio();
    expect(c.timeouts.size).toBe(1);
    expect([...c.timeouts.values()][0].ms).toBe(CATALOGO_GRACA_MS);
    const sairPedido = subscribeToCatalogo(c.client, "dep-5", () => { depois += 1; });
    expect(c.timeouts.size).toBe(0);
    c.passarGraca();
    expect(c.removidos()).toBe(0);
    expect(c.canais).toHaveLength(1);
    c.canais[0].broadcast();
    c.passarEspera();
    expect([antes, depois]).toEqual([1, 1]);
    sairPedido();
    c.passarGraca();
    expect(c.removidos()).toBe(1);
  });

  it("depois da remoção, nova tela espera a saída do canal antes de criar outro (realtime-js reaproveita o tópico)", async () => {
    // Como no realtime-js 2.108: channel(topico) devolve o canal ainda registrado no cliente;
    // removeChannel só o tira de lá quando o servidor confirma a saída; subscribe só age em "closed".
    const c = catalogo();
    const registrados = new Map<string, { estado: string; status: (s: string) => void; broadcast: () => void }>();
    let criados = 0;
    let confirmarSaida: () => void = () => {};
    const client = {
      channel(topico: string) {
        const existente = registrados.get(topico);
        if (existente) return existente;
        criados += 1;
        const canal = {
          estado: "closed", status: (_s: string) => {}, broadcast: () => {},
          on(_t: string, _f: unknown, cb: () => void) { canal.broadcast = cb; return canal; },
          subscribe(cb: (s: string) => void) { if (canal.estado !== "closed") return canal; canal.estado = "joining"; canal.status = cb; return canal; },
        };
        registrados.set(topico, canal);
        return canal;
      },
      removeChannel(canal: { estado: string }) {
        canal.estado = "leaving";
        return new Promise<string>((resolve) => {
          confirmarSaida = () => { canal.estado = "closed"; registrados.delete("catalogo:dep-6"); resolve("ok"); };
        });
      },
    } as unknown as Client;
    let refreshes = 0;
    const sairA = subscribeToCatalogo(client, "dep-6", () => {});
    registrados.get("catalogo:dep-6")!.status("SUBSCRIBED");
    sairA();
    c.passarGraca(); // removeChannel em andamento: canal em "leaving"
    const sairB = subscribeToCatalogo(client, "dep-6", () => { refreshes += 1; });
    expect(criados).toBe(1);
    confirmarSaida();
    await new Promise((r) => setTimeout(r, 0));
    expect(criados).toBe(2);
    const novo = registrados.get("catalogo:dep-6")!;
    expect(novo.estado).toBe("joining");
    novo.status("SUBSCRIBED");
    expect(refreshes).toBe(1);
    novo.broadcast();
    c.passarEspera();
    expect(refreshes).toBe(2);
    sairB();
  });
});
