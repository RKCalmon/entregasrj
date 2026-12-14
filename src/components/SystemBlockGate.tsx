import { useState } from "react";
import { useBloqueioSistema } from "@/hooks/useSystemBlocked";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ShieldAlert } from "lucide-react";

export function SystemBlockGate() {
  const { bloqueado, mensagem } = useBloqueioSistema();
  const [dismissed, setDismissed] = useState(false);

  if (!bloqueado || dismissed) return null;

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
            {mensagem ?? "Entre em contato com o representante da POWER SYS para desbloquear o sistema."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="sm:justify-center">
          <AlertDialogAction onClick={() => setDismissed(true)}>Ok</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
