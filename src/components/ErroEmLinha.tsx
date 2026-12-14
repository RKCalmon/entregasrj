import { useState } from "react";
import { toast } from "sonner";

/** Erro mostrado na linha (perto do campo) e em toast, como as outras telas de cadastro. */
export function useErroEmLinha() {
  const [erro, setErro] = useState<string | null>(null);
  const falhou = (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    setErro(msg);
    toast.error(msg);
  };
  return { erro, setErro, falhou };
}

export function ErroEmLinha({ erro }: { erro: string | null }) {
  if (!erro) return null;
  return <p role="alert" className="text-sm text-destructive">{erro}</p>;
}
