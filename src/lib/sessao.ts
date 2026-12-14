import { supabase } from "@/integrations/supabase/client";
import { apagarInscricaoDoAparelho } from "@/lib/push-registration";

/** Registro do service worker deste aparelho (o /push-sw.js), quando existe. */
async function registroDoAparelho(): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return undefined;
  const registro = await navigator.serviceWorker.getRegistration();
  // Só espera o "ready" quando há um registro: sem ele, o ready nunca resolve.
  return registro ? navigator.serviceWorker.ready : undefined;
}

/**
 * Sai da conta: primeiro apaga a inscrição de avisos deste aparelho (a linha própria em
 * push_subscriptions, pelo endpoint), depois encerra a sessão. A falha ao apagar não impede
 * a saída.
 */
export async function sairDaConta(): Promise<void> {
  await apagarInscricaoDoAparelho(registroDoAparelho, async (endpoint) => {
    const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
    return error;
  });
  await supabase.auth.signOut();
}
