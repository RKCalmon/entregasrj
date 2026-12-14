import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { linhasDoItemPedido, pedidosAppPendentesOptions } from "@/lib/pedidos-app-pendentes";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RefreshCw, Truck } from "lucide-react";

const fmt = (n: number) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataPedido = (data: string) => new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
}).format(new Date(data));

export function PedidosAppPendentes() {
  const { depositoId } = useDepositoAtual();
  const { data: pedidos = [], isPending, error, refetch, isFetching } = useQuery(pedidosAppPendentesOptions(depositoId));
  return (
    <section className="mb-6 space-y-3" aria-label="Pedidos do app pendentes">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Pedidos do app <Badge variant="outline">{pedidos.length} pendentes</Badge></h2>
        <Button variant="outline" size="icon" aria-label="Atualizar pedidos do app" title="Atualizar pedidos do app" disabled={isFetching || !depositoId} onClick={() => void refetch()}><RefreshCw className="h-4 w-4" /></Button>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar os pedidos do app. Tente atualizar novamente.</p>
        : isPending ? <p className="text-sm text-muted-foreground">Carregando pedidos...</p>
        : pedidos.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum pedido do app pendente.</p> : null}
      {pedidos.map(p => {
        const itens = Array.isArray(p.itens) ? p.itens : [];
        return <Card key={p.id}>
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h3 className="font-semibold">{p.cliente_nome}</h3><p className="text-xs text-muted-foreground">{dataPedido(p.created_at)} · Pedido {p.id.slice(0, 8)}</p></div>
              <Badge variant="outline">Aguardando atendimento</Badge>
            </div>
            <div className="text-sm space-y-1">{itens.map((item, index) => {
              if (!item || typeof item !== "object" || Array.isArray(item)) return null;
              return <div key={index}><p>{Number(item.quantidade)} × {String(item.descricao ?? "Produto")} · {fmt(Number(item.preco) * Number(item.quantidade))}</p>{typeof item.produto_principal_descricao === "string" && <p className="pl-4 text-xs text-muted-foreground">Adicional de {item.produto_principal_descricao}</p>}<LinhasEscolhas linhas={linhasDoItemPedido(item)} /></div>;
            })}</div>
            <p className="text-sm text-muted-foreground">{[p.cliente_logradouro, p.cliente_numero, p.cliente_bairro, p.cliente_cidade, p.cliente_uf].filter(Boolean).join(", ")}</p>
            {p.cliente_ponto_referencia && <p className="text-sm text-muted-foreground">Ref.: {p.cliente_ponto_referencia}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
              <div><p className="font-semibold">{fmt(p.total)} · <span className="uppercase">{p.forma_pagamento ?? "Não informado"}</span></p><p className="text-xs text-muted-foreground">Taxa de entrega: {fmt(p.taxa_entrega)}</p></div>
              <Button asChild><Link to="/entregas" search={{ pedido: p.id }}><Truck className="h-4 w-4" />Atender pedido</Link></Button>
            </div>
          </CardContent>
        </Card>;
      })}
    </section>
  );
}

/** As escolhas e a observação do item, recuadas e em texto menor, abaixo dele. */
function LinhasEscolhas({ linhas }: { linhas: string[] }) {
  if (linhas.length === 0) return null;
  return <ul className="pl-4 text-xs text-muted-foreground">{linhas.map((l, n) => <li key={n}>{l}</li>)}</ul>;
}
