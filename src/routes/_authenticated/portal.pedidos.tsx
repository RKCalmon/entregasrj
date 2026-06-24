import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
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

function MeusPedidos() {
  const { user } = useAuth();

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
        .select("id, numero, tipo, status, total, finalizada_em, created_at, forma_pagamento, itens:venda_itens(quantidade, preco_unitario, produto:produtos(descricao))")
        .eq("cliente_id", cli.id)
        .order("created_at", { ascending: false })
        .limit(100);
      return (data ?? []).filter((v: any) => Number(v.total || 0) > 0);
    },
  });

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
