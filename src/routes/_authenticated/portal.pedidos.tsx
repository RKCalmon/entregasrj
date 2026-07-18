import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { BackToPortal } from "@/components/BackToPortal";

export const Route = createFileRoute("/_authenticated/portal/pedidos")({
  head: () => ({ meta: [{ title: "Meus pedidos — Minha conta" }] }),
  component: MeusPedidos,
});

const fmt = (n: number) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const ENTREGA_LABEL: Record<string, string> = {
  pendente: "Pendente",
  recebido: "Pedido recebido",
  preparando: "Pedido sendo preparado",
  em_rota: "Saiu para entrega",
  entregue: "Seu pedido foi entregue",
  cancelada: "Pedido cancelado",
};
const ENTREGA_COLOR: Record<string, string> = {
  pendente: "bg-blue-600 text-white hover:bg-blue-600",
  recebido: "bg-sky-500 text-white hover:bg-sky-500",
  preparando: "bg-orange-500 text-white hover:bg-orange-500",
  em_rota: "bg-yellow-400 text-black hover:bg-yellow-400",
  entregue: "bg-green-600 text-white hover:bg-green-600",
  cancelada: "bg-red-600 text-white hover:bg-red-600",
};

function MeusPedidos() {
  const { user } = useAuth();
  const qc = useQueryClient();

  const { data: pedidos = [], isLoading } = useQuery({
    queryKey: ["meus-pedidos", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data: prof } = await supabase
        .from("profiles")
        .select("cpf")
        .eq("id", user!.id)
        .maybeSingle();
      if (!prof?.cpf) return [];
      const { data: cli } = await supabase
        .from("clientes")
        .select("id")
        .eq("cpf", prof.cpf)
        .maybeSingle();
      if (!cli) return [];
      const { data } = await supabase
        .from("vendas")
        .select("id, numero, tipo, status, total, finalizada_em, created_at, forma_pagamento, itens:venda_itens(quantidade, preco_unitario, produto:produtos(descricao)), entrega:entregas(status)")
        .eq("cliente_id", cli.id)
        .order("created_at", { ascending: false })
        .limit(100);
      return (data ?? []).filter((v: any) => Number(v.total || 0) > 0);
    },
  });

  // Atualiza em tempo real quando o status da entrega muda
  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel("portal-entregas")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "entregas" },
        () => qc.invalidateQueries({ queryKey: ["meus-pedidos", user.id] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, qc]);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Meus pedidos</h1>
      {isLoading && <p className="text-sm text-muted-foreground">Carregando...</p>}
      {!isLoading && pedidos.length === 0 && (
        <p className="text-sm text-muted-foreground">Você ainda não tem pedidos.</p>
      )}
      <div className="space-y-2">
        {(pedidos as any[]).map((p) => {
          const data = p.finalizada_em ?? p.created_at;
          const entregaStatus: string | undefined = Array.isArray(p.entrega)
            ? p.entrega[0]?.status
            : p.entrega?.status;
          return (
            <Card key={p.id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">Pedido #{p.numero}</p>
                    <p className="text-xs text-muted-foreground">
                      {data ? format(new Date(data), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR }) : ""}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Badge variant={p.status === "finalizada" ? "default" : "secondary"} className="capitalize">{p.status}</Badge>
                    <span className="font-bold">{fmt(Number(p.total))}</span>
                  </div>
                </div>
                {entregaStatus && (
                  <div>
                    <Badge className={ENTREGA_COLOR[entregaStatus] ?? ""}>
                      {ENTREGA_LABEL[entregaStatus] ?? entregaStatus}
                    </Badge>
                  </div>
                )}
                <div className="text-xs text-muted-foreground capitalize">
                  {p.tipo} · {String(p.forma_pagamento ?? "—").toUpperCase()}
                </div>
                <ul className="text-sm border-t pt-2 space-y-0.5">
                  {(p.itens ?? []).map((i: any, idx: number) => (
                    <li key={idx} className="flex justify-between">
                      <span className="truncate">{Number(i.quantidade)}x {i.produto?.descricao ?? "—"}</span>
                      <span className="text-muted-foreground">{fmt(Number(i.quantidade) * Number(i.preco_unitario))}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>
      <BackToPortal />
    </div>
  );
}
