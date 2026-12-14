import type { SupabaseClient } from "@supabase/supabase-js";

// Only existing operational tables; one invalid table rejects the entire channel.
export const REALTIME_TABLES = [
  "clientes", "produtos", "vendas", "venda_itens", "entregas",
  "cliente_lancamentos", "caixa_movimentos", "caixa_sessoes",
  "estoque_movimentos", "fornecedores", "funcionarios", "categorias",
  "subcategorias", "cargos", "empresa_config", "auditoria", "pedidos_app",
  "notificacoes", "produto_tags", "tags", "cliente_enderecos", "cortesias",
  "cortesia_itens", "depositos", "nfce_notas", "venda_pagamentos",
  "opcao_grupos", "opcoes", "opcao_precos", "produto_opcao_grupos", "produto_embalagens",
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
/**
 * Espera antes de remover o canal quando a última tela sai: a troca cardápio → finalizar
 * pedido desmonta e remonta na mesma loja, e reaproveitar o canal vivo evita a corrida com o
 * realtime-js (channel(topico) devolveria o canal ainda saindo e o subscribe dele não faria nada).
 */
export const CATALOGO_GRACA_MS = 5_000;
/**
 * Espera do aviso "mudou" (minor da revisão final): o tópico catalogo:<deposito_id> é público e
 * qualquer pessoa pode mandar "mudou" nele. Os avisos de uma janela viram UM refresh no fim
 * dela; a janela não é reiniciada por avisos novos, então uma rajada não adia para sempre.
 */
export const CATALOGO_ESPERA_MS = 1_500;

type Canal = ReturnType<SupabaseClient["channel"]>;
type CanalCatalogo = {
  canal: Canal | null;
  ouvintes: Set<() => void>;
  conectado: boolean;
  recuperacao: number | undefined;
  saida: number | undefined;
  espera: number | undefined;
};
type Registro = { ativos: Map<string, CanalCatalogo>; saindo: Map<string, Promise<unknown>> };
const catalogos = new WeakMap<object, Registro>();

/**
 * Aviso de catálogo para telas públicas e do cliente (0051, tg_catalogo_aviso): cliente e
 * visitante não leem produtos, tags, caixa nem configuração, então o postgres_changes não
 * lhes mandaria nada. O banco manda um aviso SEM dados (evento "mudou") no canal público
 * catalogo:<deposito_id> e a tela busca de novo pelas funções públicas.
 * O nome do canal é o tópico da loja: telas da mesma loja dividem um único canal (contado
 * por ouvintes). Quando a última sai, o canal só é removido depois de CATALOGO_GRACA_MS; uma
 * tela que chega durante a remoção espera a saída terminar antes de criar o canal novo, porque
 * o realtime-js devolve o canal do mesmo tópico enquanto ele não sai do cliente.
 * Atualiza no evento (no fim de CATALOGO_ESPERA_MS) e ao (re)conectar; consulta periodicamente
 * só enquanto desconectado.
 */
export function subscribeToCatalogo(
  client: Pick<SupabaseClient, "channel" | "removeChannel">,
  depositoId: string,
  refresh: () => void,
) {
  const topico = `catalogo:${depositoId}`;
  let registro = catalogos.get(client);
  if (!registro) { registro = { ativos: new Map(), saindo: new Map() }; catalogos.set(client, registro); }
  const { ativos, saindo } = registro;

  const todos = (e: CanalCatalogo) => { for (const ouvinte of [...e.ouvintes]) ouvinte(); };
  const pararEspera = (e: CanalCatalogo) => {
    if (e.espera !== undefined) window.clearTimeout(e.espera);
    e.espera = undefined;
  };
  const avisoMudou = (e: CanalCatalogo) => {
    if (e.espera !== undefined || e.ouvintes.size === 0) return; // Já há um refresh marcado.
    e.espera = window.setTimeout(() => { e.espera = undefined; todos(e); }, CATALOGO_ESPERA_MS);
  };
  const pararRecuperacao = (e: CanalCatalogo) => {
    if (e.recuperacao !== undefined) window.clearInterval(e.recuperacao);
    e.recuperacao = undefined;
  };
  const iniciarRecuperacao = (e: CanalCatalogo) => {
    if (e.recuperacao === undefined) e.recuperacao = window.setInterval(() => todos(e), CATALOGO_RECUPERACAO_MS);
  };
  const abrir = (e: CanalCatalogo) => {
    if (ativos.get(topico) !== e || e.canal) return; // Saiu antes de abrir, ou já aberto.
    const canal = client.channel(topico);
    e.canal = canal;
    canal.on("broadcast", { event: "mudou" }, () => avisoMudou(e));
    canal.subscribe((status: string, error?: Error) => {
      if (ativos.get(topico) !== e) return;
      e.conectado = status === "SUBSCRIBED";
      if (e.conectado) {
        pararRecuperacao(e);
        todos(e); // Busca o que mudou antes de entrar ou durante a queda.
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        if (status !== "CLOSED") console.warn("Aviso de catálogo indisponível; recuperação automática ativa.", error?.message ?? status);
        todos(e);
        if (e.ouvintes.size > 0) iniciarRecuperacao(e);
      }
    });
  };

  let entrada = ativos.get(topico);
  if (entrada) {
    if (entrada.saida !== undefined) {
      window.clearTimeout(entrada.saida); // Remontagem rápida: reaproveita o canal vivo.
      entrada.saida = undefined;
      if (entrada.canal && !entrada.conectado) iniciarRecuperacao(entrada);
    }
  } else {
    const nova: CanalCatalogo = { canal: null, ouvintes: new Set(), conectado: false, recuperacao: undefined, saida: undefined, espera: undefined };
    ativos.set(topico, nova);
    entrada = nova;
    const pendente = saindo.get(topico);
    if (pendente) void pendente.then(() => abrir(nova));
    else abrir(nova);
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
    if (encerrado) return;
    encerrado = true;
    canal.ouvintes.delete(ouvinte);
    window.removeEventListener("online", ouvinte);
    window.removeEventListener("focus", foreground);
    document.removeEventListener("visibilitychange", foreground);
    if (canal.ouvintes.size > 0 || ativos.get(topico) !== canal) return;
    pararRecuperacao(canal); // Sem ninguém olhando, não consulta enquanto espera.
    pararEspera(canal);
    canal.saida = window.setTimeout(() => {
      canal.saida = undefined;
      if (canal.ouvintes.size > 0 || ativos.get(topico) !== canal) return;
      ativos.delete(topico);
      if (!canal.canal) return;
      let remocao: Promise<unknown>;
      try { remocao = Promise.resolve(client.removeChannel(canal.canal)); } catch (erro) { remocao = Promise.reject(erro); }
      const saida: Promise<unknown> = remocao
        .catch((erro: unknown) => console.warn("Falha ao sair do aviso de catálogo.", erro))
        .finally(() => { if (saindo.get(topico) === saida) saindo.delete(topico); });
      saindo.set(topico, saida);
    }, CATALOGO_GRACA_MS);
  };
}
