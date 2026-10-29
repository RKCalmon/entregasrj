import { afterEach, describe, expect, it, vi } from "vitest";
import { REALTIME_TABLES, subscribeToChanges } from "../src/lib/realtime-sync";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function setup() {
  vi.useFakeTimers();
  const windowTarget = new EventTarget();
  const documentTarget = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("window", Object.assign(windowTarget, { setInterval, clearInterval }));
  vi.stubGlobal("document", documentTarget);
  const handlers = new Map<string, () => void>();
  let statusCallback: (status: string) => void = () => {};
  const channel = {
    on: vi.fn((_event: string, options: { table: string }, callback: () => void) => {
      handlers.set(options.table, callback); return channel;
    }),
    subscribe: vi.fn((callback: (status: string) => void) => { statusCallback = callback; return channel; }),
  };
  const client = { channel: vi.fn(() => channel), removeChannel: vi.fn() };
  const refresh = vi.fn();
  const cleanup = subscribeToChanges(client as unknown as Parameters<typeof subscribeToChanges>[0], REALTIME_TABLES, refresh);
  return { client, refresh, cleanup, handlers, status: (value: string) => statusCallback(value), windowTarget, documentTarget };
}

describe("sincronização imediata", () => {
  it("não assina mesas inexistente que interrompe todas as entregas", () => {
    expect(REALTIME_TABLES).not.toContain("mesas");
    expect(REALTIME_TABLES).toContain("entregas");
    expect(REALTIME_TABLES).toContain("pedidos_app");
  });
  it("atualiza no evento de entrega sem esperar os 15 segundos", () => {
    const s = setup(); s.status("SUBSCRIBED"); s.refresh.mockClear();
    s.handlers.get("entregas")?.();
    expect(s.refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(15_000);
    expect(s.refresh).toHaveBeenCalledTimes(1); s.cleanup();
  });
  it("recupera alterações perdidas ao reconectar", () => {
    const s = setup(); s.status("SUBSCRIBED"); s.status("CLOSED"); s.refresh.mockClear();
    s.status("SUBSCRIBED"); expect(s.refresh).toHaveBeenCalledTimes(1); s.cleanup();
  });
  it("recupera conexão caída em 15 segundos e ao retornar ao app", () => {
    const s = setup(); s.status("CLOSED");
    vi.advanceTimersByTime(15_000); expect(s.refresh).toHaveBeenCalledTimes(1);
    s.windowTarget.dispatchEvent(new Event("online"));
    s.documentTarget.dispatchEvent(new Event("visibilitychange"));
    expect(s.refresh).toHaveBeenCalledTimes(3); s.cleanup();
  });
  it("canais únicos e limpeza impedem assinaturas duplicadas", () => {
    const a = setup(); const b = setup();
    expect(a.client.channel.mock.calls[0]).not.toEqual(b.client.channel.mock.calls[0]);
    a.cleanup(); a.status("SUBSCRIBED"); a.handlers.get("entregas")?.();
    a.windowTarget.dispatchEvent(new Event("online"));
    expect(a.refresh).not.toHaveBeenCalled(); expect(a.client.removeChannel).toHaveBeenCalledTimes(1); b.cleanup();
  });
});