import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { listarMinhasEntregas, alterarStatusEntregador, prepararDestinoRastreio } from "@/lib/tracking.functions";
import { notificarStatusEntrega } from "@/lib/push.functions";
import { useEntregaGps } from "@/hooks/useEntregaGps";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { AtivarAvisosPush } from "@/components/AtivarAvisosPush";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { appMessage } from "@/components/AppMessage";
import { Truck, MapPin, Navigation, CheckCircle2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/minhas-entregas")({
  head: () => ({ meta: [
    { title: "Minhas entregas — Entregas.net.br" },
    { name: "description", content: "Entregas atribuídas ao entregador, início, GPS e conclusão." },
    { property: "og:title", content: "Minhas entregas — Entregas.net.br" },
    { property: "og:description", content: "Acompanhe as entregas atribuídas a você." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: MinhasEntregas,
});

function MinhasEntregas() {
  const { user } = useAuth(); const { depositoId } = useDepositoAtual();
  const listar = useServerFn(listarMinhasEntregas);
  const alterar = useServerFn(alterarStatusEntregador);
  const avisar = useServerFn(notificarStatusEntrega);
  const preparar = useServerFn(prepararDestinoRastreio);
  const qc = useQueryClient();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const { data = [], isLoading, error } = useQuery({ queryKey: ["minhas-entregas", user?.id, depositoId], queryFn: () => listar(), enabled: !!user && !!depositoId, refetchInterval: 15_000 });
  const gps = useEntregaGps(data.filter(e => e.status === "em_rota").map(e => e.id));
  async function mudar(entregaId: string, status: "em_rota" | "entregue") {
    setOcupado(entregaId);
    try {
      await alterar({ data: { entregaId, status } });
      await qc.invalidateQueries({ queryKey: ["minhas-entregas"] });
      void qc.invalidateQueries({ queryKey: ["entregas"] });
      avisar({ data: { entregaId } }).catch(() => appMessage.info("O status foi atualizado, mas não foi possível enviar o aviso ao cliente."));
      if (status === "em_rota") preparar({ data: { entregaId } }).catch(() => appMessage.info("Não foi possível localizar o destino no mapa. A entrega continuará normalmente."));
      else appMessage.success("Seu pedido foi entregue. Rastreamento encerrado.");
    } catch (e) { appMessage.error(e instanceof Error ? e.message : "Não foi possível alterar a entrega."); }
    finally { setOcupado(null); }
  }
  return <div className="max-w-3xl mx-auto space-y-5">
    <header><p className="text-sm text-primary font-semibold">Entregas.net.br</p><h1 className="text-2xl font-bold flex items-center gap-2"><Truck />Minhas entregas</h1></header>
    <AtivarAvisosPush entregador />
    {data.some(e => e.status === "em_rota") && <div className="border-l-4 border-primary pl-4 space-y-1"><p className={gps === "Localização compartilhada" ? "text-success font-semibold" : "text-warning font-semibold"}>{gps}</p><p className="text-sm text-muted-foreground">Mantenha esta tela aberta e permita a localização durante a entrega. Não bloqueie o celular.</p></div>}
    {isLoading && <p>Carregando entregas...</p>}
    {error && <p role="alert" className="text-destructive">Não foi possível carregar suas entregas.</p>}
    {!isLoading && !error && data.length === 0 && <div className="py-12 text-center text-muted-foreground"><Truck className="h-10 w-10 mx-auto mb-3" /><p>Nenhuma entrega atribuída a você neste depósito.</p></div>}
    <div className="space-y-3">{data.map(e => {
      const venda = Array.isArray(e.venda) ? e.venda[0] : e.venda;
      return <article key={e.id} className="rounded-lg border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-lg">Pedido #{venda?.numero}</h2><Badge variant="outline">{e.status === "em_rota" ? "Saiu para entrega" : "Aguardando saída"}</Badge></div>
        <p className="font-medium">{e.destinatario}</p><p className="text-sm flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-primary" />{[e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.uf].filter(Boolean).join(", ")}</p>
        {e.referencia && <p className="text-sm text-muted-foreground">{e.referencia}</p>}
        {e.telefone && <p className="text-sm">Telefone: {e.telefone}</p>}
        <Button className="w-full min-h-12" disabled={ocupado !== null} onClick={() => mudar(e.id, e.status === "em_rota" ? "entregue" : "em_rota")}>
          {e.status === "em_rota" ? <CheckCircle2 className="h-5 w-5" /> : <Navigation className="h-5 w-5" />}{ocupado === e.id ? "Atualizando..." : e.status === "em_rota" ? "Pedido Entregue" : "Iniciar entrega"}
        </Button>
      </article>;
    })}</div>
  </div>;
}