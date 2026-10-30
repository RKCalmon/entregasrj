import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CheckCircle2, XCircle } from "lucide-react";

/** Na equipe: avisa quando o entregador aceita ou recusa uma entrega. */
export function AceiteEntregaNotifier() {
  const { depositoId } = useDepositoAtual();
  const qc = useQueryClient();
  const [fechando, setFechando] = useState(false);
  const { data = [] } = useQuery({
    queryKey: ["entregas-aceite-avisos", depositoId],
    enabled: !!depositoId,
    refetchInterval: 10_000,
    queryFn: async () => {
      const { data } = await supabase.from("entregas")
        .select("id, aceite, aceite_entregador_nome, destinatario, venda:vendas(numero)")
        .eq("deposito_id", depositoId!).eq("aceite_visto", false).in("aceite", ["aceito", "recusado"])
        .order("aceite_respondido_em", { ascending: true });
      return data ?? [];
    },
  });
  const atual = data[0] as any;
  if (!atual) return null;
  const venda = Array.isArray(atual.venda) ? atual.venda[0] : atual.venda;
  const aceitou = atual.aceite === "aceito";
  async function ok() {
    setFechando(true);
    await supabase.from("entregas").update({ aceite_visto: true }).eq("id", atual.id);
    await qc.invalidateQueries({ queryKey: ["entregas-aceite-avisos"] });
    void qc.invalidateQueries({ queryKey: ["entregas"] });
    setFechando(false);
  }
  return <Dialog open onOpenChange={() => { /* fechar pelo OK */ }}>
    <DialogContent className="max-w-sm" onInteractOutside={e => e.preventDefault()}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          {aceitou ? <CheckCircle2 className="h-5 w-5 text-success" /> : <XCircle className="h-5 w-5 text-destructive" />}
          {aceitou ? "Entrega aceita" : "Entrega recusada"}
        </DialogTitle>
        <DialogDescription>
          {atual.aceite_entregador_nome ?? "O entregador"} {aceitou ? "aceitou" : "não aceitou"} a entrega do pedido #{venda?.numero ?? ""} ({atual.destinatario}).
          {!aceitou && " Selecione outro entregador na tela Entregas."}
        </DialogDescription>
      </DialogHeader>
      <Button disabled={fechando} onClick={ok}>OK</Button>
    </DialogContent>
  </Dialog>;
}
