const LS_KEY = "deposito_atual_id";

/* Store global do estabelecimento selecionado, compartilhado por toda a aplicação. */
let selecionadoAtual: string | null =
  typeof window !== "undefined" ? window.localStorage.getItem(LS_KEY) : null;

const listeners = new Set<() => void>();

export function subscribeDeposito(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getDepositoSelecionado() {
  return selecionadoAtual;
}

export function setDepositoSelecionado(id: string | null) {
  if (selecionadoAtual === id) return;
  selecionadoAtual = id;
  try {
    if (id) window.localStorage.setItem(LS_KEY, id);
    else window.localStorage.removeItem(LS_KEY);
  } catch {}
  listeners.forEach((l) => l());
}

/** Limpa o estabelecimento escolhido (usado ao entrar/sair do sistema). */
export function limparDepositoSelecionado() {
  setDepositoSelecionado(null);
}
