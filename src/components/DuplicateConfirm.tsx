import { useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { DuplicateItem } from "@/lib/duplicateCheck";

export function useDuplicateConfirm() {
  const [items, setItems] = useState<DuplicateItem[]>([]);
  const [open, setOpen] = useState(false);
  const resolverRef = useRef<((v: boolean) => void) | null>(null);

  function confirm(its: DuplicateItem[]): Promise<boolean> {
    return new Promise((resolve) => {
      if (!its || its.length === 0) return resolve(true);
      setItems(its);
      setOpen(true);
      resolverRef.current = resolve;
    });
  }

  function handle(v: boolean) {
    setOpen(false);
    resolverRef.current?.(v);
    resolverRef.current = null;
  }

  const Dialog = (
    <AlertDialog open={open} onOpenChange={(o) => !o && handle(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cadastro já existente</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>Já existe(m) cadastro(s) com os seguintes dados:</p>
              <ul className="list-disc pl-5 text-sm">
                {items.map((i, k) => (
                  <li key={k}>
                    <strong>{i.campo}:</strong> {i.valor} — {i.tabela}
                    {i.nome ? ` (${i.nome})` : ""}
                  </li>
                ))}
              </ul>
              <p className="font-medium pt-2">Deseja prosseguir com o cadastro?</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => handle(false)}>Não</AlertDialogCancel>
          <AlertDialogAction onClick={() => handle(true)}>Sim</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { confirm, Dialog };
}
