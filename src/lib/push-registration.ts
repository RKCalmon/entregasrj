type PersistError = { code?: string; message?: string } | null;
type Save = (subscription: PushSubscriptionJSON) => Promise<PersistError>;

export async function registrarAvisos(
  register: () => Promise<ServiceWorkerRegistration>,
  ready: () => Promise<ServiceWorkerRegistration>,
  key: Uint8Array,
  save: Save,
): Promise<void> {
  await register();
  const registration = await ready();
  let subscription = await registration.pushManager.getSubscription();
  const criar = () => registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: new Uint8Array(key).buffer });
  if (!subscription) subscription = await criar();
  const persistir = async (sub: PushSubscription) => {
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("Inscrição incompleta.");
    return save(json);
  };
  let error = await persistir(subscription);
  // O endpoint pertence ao navegador, mas a linha pode pertencer à conta anterior.
  // Renova a inscrição local em vez de tomar posse da linha protegida por RLS.
  if (error && ["42501", "23505"].includes(error.code ?? "")) {
    if (!await subscription.unsubscribe()) throw new Error("Não foi possível renovar os avisos deste navegador.");
    subscription = await criar();
    error = await persistir(subscription);
  }
  if (error) throw error;
}

export function mensagemFalhaAvisos(error: unknown): string {
  const name = error && typeof error === "object" && "name" in error ? String(error.name) : "";
  if (name === "NotAllowedError" || name === "AbortError") {
    return "O navegador não permitiu ativar os avisos. Abra o app diretamente no Chrome; no iPhone, abra pelo ícone da Tela de Início e permita as notificações.";
  }
  if (name === "InvalidStateError") return "A inscrição de avisos deste navegador está desatualizada. Feche e reabra o app para tentar novamente.";
  return "Não foi possível salvar a ativação dos avisos. Confira sua conexão e tente novamente.";
}
/**
 * Ao sair: apaga a inscrição de avisos DESTE aparelho (pelo endpoint) antes do signOut, para
 * outra conta no mesmo celular não receber os avisos da anterior. A política "own push delete"
 * (0051) deixa cada um apagar só as próprias linhas. Nunca impede a saída: sem service worker,
 * sem inscrição, demora ou erro, registra e segue.
 */
export async function apagarInscricaoDoAparelho(
  obterRegistro: () => Promise<ServiceWorkerRegistration | undefined>,
  apagar: (endpoint: string) => Promise<PersistError>,
  prazoMs = 3000,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const tentativa = (async () => {
      const registro = await obterRegistro();
      const inscricao = await registro?.pushManager.getSubscription();
      if (!inscricao?.endpoint) return;
      const error = await apagar(inscricao.endpoint);
      if (error) throw error;
    })();
    const prazo = new Promise<never>((_, rejeitar) => {
      timer = setTimeout(() => rejeitar(new Error("Tempo esgotado ao apagar a inscrição de avisos.")), prazoMs);
    });
    await Promise.race([tentativa, prazo]);
  } catch (error) {
    console.warn("Não foi possível apagar a inscrição de avisos deste aparelho; a saída continua.", error);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
