import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type AppMessageKind = "info" | "success" | "error";

export interface AppMessageItem {
  id: number;
  kind: AppMessageKind;
  titulo: string;
  texto: string;
  /** Executada quando o usuário clica em "Ok". */
  onOk?: () => void;
}

type Listener = (item: AppMessageItem) => void;

const listeners = new Set<Listener>();
let seq = 0;

function emit(kind: AppMessageKind, texto: string, titulo?: string, onOk?: () => void) {
  const item: AppMessageItem = {
    id: ++seq,
    kind,
    titulo: titulo ?? (kind === "error" ? "Atenção" : kind === "success" ? "Tudo certo!" : "Aviso"),
    texto,
    onOk,
  };
  listeners.forEach((l) => l(item));
}

/** Mensagens do sistema — sempre em português, em janela central com botão "Ok". */
export const appMessage = {
  info: (texto: string, titulo?: string, onOk?: () => void) => emit("info", texto, titulo, onOk),
  success: (texto: string, titulo?: string, onOk?: () => void) => emit("success", texto, titulo, onOk),
  error: (texto: string, titulo?: string, onOk?: () => void) => emit("error", texto, titulo, onOk),
};

/** Host global das mensagens. Renderizar uma única vez na raiz do app. */
export function AppMessageHost() {
  const [fila, setFila] = useState<AppMessageItem[]>([]);

  useEffect(() => {
    const l: Listener = (item) => setFila((f) => [...f, item]);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);

  const atual = fila[0];

  return (
    <AlertDialog open={!!atual}>
      <AlertDialogContent className="max-w-sm">
        <AlertDialogHeader>
          <AlertDialogTitle
            className={atual?.kind === "error" ? "text-destructive" : undefined}
          >
            {atual?.titulo}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-base whitespace-pre-line">
            {atual?.texto}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction
            onClick={() => {
              const acao = atual?.onOk;
              setFila((f) => f.slice(1));
              acao?.();
            }}
            autoFocus
          >
            Ok
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
