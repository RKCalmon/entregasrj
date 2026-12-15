import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { VAPID_PUBLIC_KEY } from "@/lib/push.shared";
import { estadoDosAvisos, type EstadoAvisos } from "@/lib/push-activation";
import { registrarAvisos, mensagemFalhaAvisos } from "@/lib/push-registration";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction } from "@/components/ui/alert-dialog";

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const suportado = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function salvar(userId: string) {
  await registrarAvisos(
    () => navigator.serviceWorker.register("/push-sw.js"),
    () => navigator.serviceWorker.ready,
    b64ToBytes(VAPID_PUBLIC_KEY),
    async j => {
      if (!j.endpoint || !j.keys?.p256dh || !j.keys.auth) throw new Error("Inscrição incompleta.");
      const { error } = await supabase.from("push_subscriptions").upsert(
        { user_id: userId, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth },
        { onConflict: "endpoint" },
      );
      return error;
    },
  );
}

/** Cartão que ativa os avisos no celular, mesmo com o app fechado. */
export function AtivarAvisosPush({ entregador = false }: { entregador?: boolean }) {
  const { user } = useAuth();
  const [estado, setEstado] = useState<EstadoAvisos>("carregando");
  const [ativando, setAtivando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [orientacao, setOrientacao] = useState(false);
  const operacao = useRef(0);
  const pathname = useRouterState({ select: (r) => r.location.pathname });

  useEffect(() => {
    const userId = user?.id;
    if (!userId) { setEstado("carregando"); return; }
    let encerrado = false;
    async function verificar() {
      if (!userId) return;
      const id = ++operacao.current;
      const suporta = suportado();
      const permissao = suporta ? Notification.permission : "default";
      setEstado(estadoDosAvisos(suporta, permissao));
      setFalha(null);
      if (!suporta || permissao !== "granted") return;
      try {
        await salvar(userId);
        if (!encerrado && id === operacao.current) setEstado(estadoDosAvisos(true, Notification.permission, true));
      } catch (error) {
        if (!encerrado && id === operacao.current) { setEstado(estadoDosAvisos(true, Notification.permission)); setFalha(mensagemFalhaAvisos(error)); }
      }
    }
    const aoVoltar = () => { if (document.visibilityState === "visible") void verificar(); };
    void verificar();
    window.addEventListener("focus", aoVoltar);
    window.addEventListener("online", aoVoltar);
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      encerrado = true;
      ++operacao.current;
      window.removeEventListener("focus", aoVoltar);
      window.removeEventListener("online", aoVoltar);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [user?.id, pathname]);

  async function ativar() {
    if (!user?.id || ativando) return;
    setAtivando(true);
    setFalha(null);
    try {
      const p = await Notification.requestPermission();
      setEstado(estadoDosAvisos(true, p));
      if (p !== "granted") return;
      await salvar(user.id);
      setEstado(estadoDosAvisos(true, Notification.permission, true));
    } catch (error) { setEstado(estadoDosAvisos(true, Notification.permission)); setFalha(mensagemFalhaAvisos(error)); }
    finally { setAtivando(false); }
  }

  if (estado === "carregando" || estado === "ativo") return null;
  return (
    <div className="rounded-lg border bg-card p-3 text-sm space-y-2">
      <p className="flex items-center gap-2 font-semibold"><BellRing className="h-4 w-4 text-primary" />{entregador ? "Avisos das suas entregas" : "Avisos dos seus pedidos"}</p>
      {estado === "pendente" && (<>
        <p className="text-muted-foreground">{entregador ? "Ative para receber um aviso quando uma entrega for atribuída a você." : "Ative para receber no celular cada mudança do seu pedido, mesmo com o app fechado."}</p>
        {falha && <p className="text-destructive" role="alert">{falha}</p>}
        <Button size="sm" className="min-h-11" onClick={ativar} disabled={ativando}><BellRing className="h-4 w-4 mr-2" />{ativando ? "Ativando..." : "Ativar avisos"}</Button>
      </>)}
      {estado === "bloqueado" && <><p className="text-muted-foreground">Os avisos estão bloqueados neste navegador.</p><Button size="sm" variant="outline" className="min-h-11" onClick={() => setOrientacao(true)}>Como autorizar</Button></>}
      {estado === "indisponivel" && <p className="text-muted-foreground">No Android, abra este site no Chrome. No iPhone, adicione à Tela de Início e abra pelo ícone para ativar os avisos.</p>}
      <AlertDialog open={orientacao} onOpenChange={setOrientacao}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader><AlertDialogTitle>Autorizar avisos</AlertDialogTitle><AlertDialogDescription>Nas configurações deste site no navegador, permita as notificações. Confira também se o Android permite notificações do Chrome. Depois, volte ao app para ativar os avisos.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogAction onClick={() => setOrientacao(false)}>Ok</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
