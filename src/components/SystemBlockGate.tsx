import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ShieldAlert } from "lucide-react";

export function SystemBlockGate() {
  const { isMaster } = useAuth();
  const { depositoId } = useDepositoAtual();
  const [dismissed, setDismissed] = useState(false);

  const { data } = useQuery({
    queryKey: ["empresa_config", "data_limite_acesso", depositoId],
    enabled: !!depositoId,
    queryFn: async () => {
      const { data } = await supabase
        .from("empresa_config")
        .select("data_limite_acesso")
        .eq("deposito_id", depositoId!)
        .maybeSingle();
      return (data as any)?.data_limite_acesso as string | null;
    },
    staleTime: 30_000,
  });

  if (!data) return null;
  // data_limite_acesso é uma DATE (YYYY-MM-DD). Bloqueia quando hoje > data limite.
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const limite = new Date(data + "T23:59:59");
  if (hoje <= limite) return null;
  if (isMaster) return null; // Master nunca é bloqueado
  if (dismissed) return null;

  return (
    <AlertDialog open onOpenChange={() => {}}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <div className="flex justify-center mb-2">
            <ShieldAlert className="h-12 w-12 text-destructive" />
          </div>
          <AlertDialogTitle className="text-center text-2xl text-destructive">
            SISTEMA BLOQUEADO
          </AlertDialogTitle>
          <AlertDialogDescription className="text-center pt-2 text-base">
            Entre em contato com o representante da POWER SYS para desbloquear o sistema.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="sm:justify-center">
          <AlertDialogAction onClick={() => setDismissed(true)}>Ok</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
