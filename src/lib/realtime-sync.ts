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
  // Periodic recovery disabled during development to save database time.
  const recovery: number | undefined = undefined;
  return () => {
    disposed = true;
    window.clearInterval(recovery);
    window.removeEventListener("online", update);
    window.removeEventListener("focus", foreground);
    document.removeEventListener("visibilitychange", foreground);
    void client.removeChannel(channel);
  };
}
/** Intervalo de recuperação do catálogo, só enquanto o canal está desconectado. */
export const CATALOGO_RECUPERACAO_MS = 60_000;

type CanalCatalogo = {
  canal: ReturnType<SupabaseClient["channel"]>;
  ouvintes: Set<() => void>;
  conectado: boolean;
  recuperacao: number | undefined;
};
const catalogos = new WeakMap<object, Map<string, CanalCatalogo>>();

/**
 * Aviso de catálogo para telas públicas e do cliente (0051, tg_catalogo_aviso): cliente e
 * visitante não leem produtos, tags, caixa nem configuração, então o postgres_changes não
 * lhes mandaria nada. O banco manda um aviso SEM dados (evento "mudou") no canal público
 * catalogo:<deposito_id> e a tela busca de novo pelas funções públicas.
 * O nome do canal é o tópico da loja: telas da mesma loja dividem um único canal (contado
 * por ouvintes), que só é removido quando a última sai. Atualiza no evento e ao (re)conectar;
 * consulta periodicamente só enquanto desconectado.
 */
export function subscribeToCatalogo(
  client: Pick<SupabaseClient, "channel" | "removeChannel">,
  depositoId: string,
  refresh: () => void,
) {
  const topico = `catalogo:${depositoId}`;
  let porTopico = catalogos.get(client);
  if (!porTopico) { porTopico = new Map(); catalogos.set(client, porTopico); }
  let entrada = porTopico.get(topico);
  if (!entrada) {
    const nova: CanalCatalogo = { canal: client.channel(topico), ouvintes: new Set(), conectado: false, recuperacao: undefined };
    const todos = () => { for (const ouvinte of [...nova.ouvintes]) ouvinte(); };
    const pararRecuperacao = () => {
      if (nova.recuperacao !== undefined) window.clearInterval(nova.recuperacao);
      nova.recuperacao = undefined;
    };
    nova.canal.on("broadcast", { event: "mudou" }, todos);
    nova.canal.subscribe((status: string, error?: Error) => {
      if (!porTopico!.has(topico) || porTopico!.get(topico) !== nova) return;
      nova.conectado = status === "SUBSCRIBED";
      if (nova.conectado) {
        pararRecuperacao();
        todos(); // Busca o que mudou antes de entrar ou durante a queda.
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        if (status !== "CLOSED") console.warn("Aviso de catálogo indisponível; recuperação automática ativa.", error?.message ?? status);
        todos();
        if (nova.recuperacao === undefined) nova.recuperacao = window.setInterval(todos, CATALOGO_RECUPERACAO_MS);
      }
    });
    entrada = nova;
    porTopico.set(topico, nova);
  }
  const canal = entrada;
  let encerrado = false;
  const ouvinte = () => { if (!encerrado) refresh(); };
  canal.ouvintes.add(ouvinte);
  const foreground = () => { if (document.visibilityState === "visible") ouvinte(); };
  window.addEventListener("online", ouvinte);
  window.addEventListener("focus", foreground);
  document.addEventListener("visibilitychange", foreground);
  return () => {
    encerrado = true;
    canal.ouvintes.delete(ouvinte);
    window.removeEventListener("online", ouvinte);
    window.removeEventListener("focus", foreground);
    document.removeEventListener("visibilitychange", foreground);
    if (canal.ouvintes.size === 0 && porTopico!.get(topico) === canal) {
      porTopico!.delete(topico);
      if (canal.recuperacao !== undefined) window.clearInterval(canal.recuperacao);
      canal.recuperacao = undefined;
      void client.removeChannel(canal.canal);
    }
  };
}
