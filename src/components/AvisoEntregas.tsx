import { useEffect, useRef } from "react";
import { appMessage } from "@/components/AppMessage";
import { MENSAGEM_ENTREGAS_PAUSADAS } from "@/lib/disponibilidade-entregas";

export function AvisoEntregas({ depositoId, disponivel }: { depositoId: string | null | undefined; disponivel: boolean | undefined }) {
  const avisado = useRef<string | null>(null);
  useEffect(() => {
    if (disponivel === true) avisado.current = null;
    if (depositoId && disponivel === false && avisado.current !== depositoId) {
      avisado.current = depositoId;
      appMessage.info(MENSAGEM_ENTREGAS_PAUSADAS);
    }
  }, [depositoId, disponivel]);
  if (disponivel !== false) return null;
  return <p role="status" className="border border-border bg-muted p-4 rounded-md text-sm text-foreground">{MENSAGEM_ENTREGAS_PAUSADAS}</p>;
}