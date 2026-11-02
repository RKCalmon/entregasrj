import { useEffect, useRef } from "react";
import { appMessage } from "@/components/AppMessage";
import { MENSAGEM_ENTREGAS_PAUSADAS } from "@/lib/disponibilidade-entregas";

/**
 * Estabelecimentos cujo aviso de "entregas pausadas" já foi mostrado nesta sessão do app.
 * Fica fora do componente para que trocar de tela (ex.: "Ok" volta ao início)
 * não mostre a mesma janela outra vez; volta a avisar só depois que as entregas reabrirem.
 */
const depositosAvisados = new Set<string>();

export function AvisoEntregas({
  depositoId,
  disponivel,
  onOk,
}: {
  depositoId: string | null | undefined;
  disponivel: boolean | undefined;
  /** Executada quando o cliente clica em "Ok" na janela do aviso. */
  onOk?: () => void;
}) {
  const onOkRef = useRef(onOk);
  onOkRef.current = onOk;

  useEffect(() => {
    if (!depositoId) return;
    if (disponivel === true) depositosAvisados.delete(depositoId);
    if (disponivel === false && !depositosAvisados.has(depositoId)) {
      depositosAvisados.add(depositoId);
      appMessage.info(MENSAGEM_ENTREGAS_PAUSADAS, undefined, () => onOkRef.current?.());
    }
  }, [depositoId, disponivel]);

  if (disponivel !== false) return null;
  return <p role="status" className="border border-border bg-muted p-4 rounded-md text-sm text-foreground">{MENSAGEM_ENTREGAS_PAUSADAS}</p>;
}
