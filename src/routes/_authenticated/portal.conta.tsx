import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { buscarClienteDoUsuario } from "@/lib/meu-cliente";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { BackToPortal } from "@/components/BackToPortal";
import { fiadoAutorizado } from "@/lib/fiado.shared";

export const Route = createFileRoute("/_authenticated/portal/conta")({
  head: () => ({ meta: [
    { title: "Extrato da conta corrente — Entregas.net.br" },
    { name: "description", content: "Extrato de compras fiado e pagamentos do cliente." },
    { property: "og:title", content: "Extrato da conta corrente — Entregas.net.br" },
    { property: "og:description", content: "Consulte o saldo e os lançamentos da sua conta corrente." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: MinhaConta,
});

const fmt = (n: number) =>
  Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function MinhaConta() {
  const { user } = useAuth();
  const { depositoId } = useDepositoAtual();

  const { data, isLoading } = useQuery({
    queryKey: ["minha-conta", user?.id, depositoId],
    enabled: !!user?.id,
    queryFn: async () => {
      const cli = user && depositoId ? await buscarClienteDoUsuario(user.id, user.email, "id, pode_comprar_fiado", depositoId) : null;
      if (!cli?.id || !fiadoAutorizado(cli)) return { autorizado: false, lancamentos: [] as any[] };
      const { data: lanc } = await supabase
        .from("cliente_lancamentos")
        .select("id, tipo, valor, descricao, forma_pagamento, created_at")
        .eq("cliente_id", cli.id)
        .order("created_at", { ascending: true });
      return { autorizado: true, lancamentos: lanc ?? [] };
    },
  });

  const lancamentos = data?.lancamentos ?? [];

  // saldo: débito (compras fiado) + ; crédito (pagamentos) -
  let saldo = 0;
  const linhas = lancamentos.map((l: any) => {
    const v = Number(l.valor);
    if (l.tipo === "debito") saldo += v;
    else saldo -= v;
    return { ...l, saldoApos: saldo };
  });

  // exibir do mais recente para o mais antigo
  const linhasRev = [...linhas].reverse();

  if (isLoading) return <p className="text-sm text-muted-foreground">Carregando...</p>;
  if (!data?.autorizado) return <div className="space-y-4"><BackToPortal /><p className="text-sm text-muted-foreground">Conta corrente não autorizada neste estabelecimento.</p></div>;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Minha conta</h1>
      <BackToPortal />

      <Card>
        <CardHeader><CardTitle className="text-base">Saldo atual</CardTitle></CardHeader>
        <CardContent>
          <p className={`text-3xl font-bold ${saldo > 0 ? "text-destructive" : "text-success"}`}>
            {fmt(saldo)}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {saldo > 0
              ? "Valor em aberto (a pagar)."
              : saldo < 0
              ? "Crédito a seu favor."
              : "Sem pendências."}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Extrato</CardTitle></CardHeader>
        <CardContent className="p-0">
          {isLoading && <p className="p-4 text-sm text-muted-foreground">Carregando...</p>}
          {!isLoading && linhasRev.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">Sem lançamentos.</p>
          )}
          <ul className="divide-y">
            {linhasRev.map((l: any) => (
              <li key={l.id} className="p-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {l.tipo === "debito" ? "Compra (fiado)" : "Pagamento"}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {l.descricao ?? ""}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {format(new Date(l.created_at), "dd/MM/yyyy HH:mm", { locale: ptBR })}
                    {l.forma_pagamento ? ` · ${String(l.forma_pagamento).toUpperCase()}` : ""}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className={`font-semibold ${l.tipo === "debito" ? "text-destructive" : "text-success"}`}>
                    {l.tipo === "debito" ? "+" : "-"} {fmt(Number(l.valor))}
                  </p>
                  <p className="text-[10px] text-muted-foreground">saldo: {fmt(l.saldoApos)}</p>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
