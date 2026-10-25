import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { VAPID_PUBLIC_KEY } from "@/lib/push.shared";

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const suportado = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function salvar(userId: string) {
  const reg = await navigator.serviceWorker.register("/push-sw.js");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) });
  }
  const j = sub.toJSON() as any;
  await supabase.from("push_subscriptions").delete().eq("endpoint", j.endpoint);
  await supabase.from("push_subscriptions").insert({ user_id: userId, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
}

/** Cartão que ativa os avisos no celular, mesmo com o app fechado. */
export function AtivarAvisosPush() {
  const { user } = useAuth();
  const [estado, setEstado] = useState<"carregando" | "ativo" | "pendente" | "bloqueado" | "indisponivel">("carregando");

  useEffect(() => {
    if (!user?.id) return;
    if (!suportado()) { setEstado("indisponivel"); return; }
    if (Notification.permission === "denied") { setEstado("bloqueado"); return; }
    if (Notification.permission === "granted") {
      salvar(user.id).then(() => setEstado("ativo")).catch(() => setEstado("pendente"));
    } else setEstado("pendente");
  }, [user?.id]);

  async function ativar() {
    if (!user?.id) return;
    const p = await Notification.requestPermission();
    if (p !== "granted") { setEstado(p === "denied" ? "bloqueado" : "pendente"); return; }
    try { await salvar(user.id); setEstado("ativo"); } catch { setEstado("pendente"); }
  }

  if (estado === "carregando" || estado === "ativo") return null;
  return (
    <div className="rounded-lg border bg-card p-3 text-sm space-y-2">
      <p className="flex items-center gap-2 font-semibold"><BellRing className="h-4 w-4 text-primary" />Avisos dos seus pedidos</p>
      {estado === "pendente" && (<>
        <p className="text-muted-foreground">Ative para receber no celular cada mudança do seu pedido, mesmo com o app fechado.</p>
        <Button size="sm" onClick={ativar}>Ativar avisos</Button>
      </>)}
      {estado === "bloqueado" && <p className="text-muted-foreground">Os avisos estão bloqueados. Libere as notificações deste site nas configurações do navegador.</p>}
      {estado === "indisponivel" && <p className="text-muted-foreground">No iPhone, toque em Compartilhar → "Adicionar à Tela de Início" e abra o app pelo ícone para ativar os avisos.</p>}
    </div>
  );
}
