import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { UserPlus } from "lucide-react";

interface Notif {
  id: string;
  titulo: string;
  mensagem: string;
}

export function NovoClienteNotifier() {
  const [current, setCurrent] = useState<Notif | null>(null);
  const [queue, setQueue] = useState<Notif[]>([]);
  const seen = useRef(new Set<string>());
  // O aviso só aparece para o estabelecimento que o cliente escolheu no cadastro.
  const { depositoId } = useDepositoAtual();

  useEffect(() => {
    setCurrent(null);
    setQueue([]);
    seen.current.clear();
    if (!depositoId) return;
    const depId = depositoId;
    let stop = false;
    async function poll() {
      const { data } = await supabase
        .from("notificacoes")
        .select("id, titulo, mensagem")
        .eq("lida", false)
        .in("tipo", ["novo_cliente", "cliente_dados_atualizados"])
        .eq("deposito_id", depId)
        .order("created_at", { ascending: true });
      if (stop || !data || data.length === 0) return;
      const novos = (data as Notif[]).filter((n) => !seen.current.has(n.id));
      novos.forEach(n => seen.current.add(n.id));
      setQueue(q => [...q, ...novos]);
    }
    poll();
    // Tempo real: novo cadastro dispara o aviso imediatamente.
    const channel = supabase
      .channel(`rt-notif-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notificacoes" }, () => { poll(); })
      .subscribe();
    const id: ReturnType<typeof setInterval> | undefined = undefined; // atualização automática desligada durante o desenvolvimento // fallback caso o tempo real caia
    return () => { stop = true; clearInterval(id); supabase.removeChannel(channel); };
  }, [depositoId]);

  useEffect(() => {
    if (!current && queue.length > 0) {
      setCurrent(queue[0]);
      setQueue((q) => q.slice(1));
    }
  }, [current, queue]);

  async function handleOk() {
    if (!current) return;
    await supabase.from("notificacoes").update({ lida: true }).eq("id", current.id).eq("deposito_id", depositoId ?? "");
    setCurrent(null);
  }

  return (
    <AlertDialog open={!!current}>
      <AlertDialogContent onEscapeKeyDown={(e) => e.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-primary" />
            {current?.titulo}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-base pt-2">
            {current?.mensagem}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction onClick={handleOk}>Ok</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
