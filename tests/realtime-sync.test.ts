import { afterEach, describe, expect, it } from "bun:test";
import { REALTIME_TABLES, subscribeToChanges } from "../src/lib/realtime-sync";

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
