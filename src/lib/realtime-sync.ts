import type { SupabaseClient } from "@supabase/supabase-js";

// Only existing operational tables; one invalid table rejects the entire channel.
export const REALTIME_TABLES = [
  "clientes", "produtos", "vendas", "venda_itens", "entregas",
  "cliente_lancamentos", "caixa_movimentos", "caixa_sessoes",
  "estoque_movimentos", "fornecedores", "funcionarios", "categorias",
  "subcategorias", "cargos", "empresa_config", "auditoria", "pedidos_app",
  "notificacoes", "produto_tags", "tags", "cliente_enderecos", "cortesias",
  "cortesia_itens", "depositos", "nfce_notas",
] as const;

export function subscribeToChanges(
  client: Pick<SupabaseClient, "channel" | "removeChannel">,
  tables: readonly string[],
  refresh: () => void,
) {
  let disposed = false;
  let connected = false;
  const update = () => { if (!disposed) refresh(); };
  const channel = client.channel(`rt-sync-${crypto.randomUUID()}`);
  for (const table of tables) {
    channel.on("postgres_changes", { event: "*", schema: "public", table }, update);
  }
  channel.subscribe((status, error) => {
    if (disposed) return;
    connected = status === "SUBSCRIBED";
    if (connected) update(); // Read changes missed before joining/rejoining.
    else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
      console.warn("Realtime indisponível; recuperação automática ativa.", error?.message ?? status);
      update();
    }
  });
  const foreground = () => { if (document.visibilityState === "visible") update(); };
  window.addEventListener("online", update);
  window.addEventListener("focus", foreground);
  document.addEventListener("visibilitychange", foreground);
  // Recovery only: healthy connections update on events, never wait for polling.
  const recovery = window.setInterval(() => {
    if (!connected && document.visibilityState === "visible") update();
  }, 15_000);
  return () => {
    disposed = true;
    window.clearInterval(recovery);
    window.removeEventListener("online", update);
    window.removeEventListener("focus", foreground);
    document.removeEventListener("visibilitychange", foreground);
    void client.removeChannel(channel);
  };
}