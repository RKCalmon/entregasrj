import { createFileRoute } from "@tanstack/react-router";
import { MinhasEntregasConteudo } from "@/components/MinhasEntregasConteudo";

export const Route = createFileRoute("/_authenticated/minhas-entregas")({
  head: () => ({ meta: [
    { title: "Minhas entregas — Entregas.net.br" },
    { name: "description", content: "Entregas atribuídas ao entregador, início, GPS e conclusão." },
    { property: "og:title", content: "Minhas entregas — Entregas.net.br" },
    { property: "og:description", content: "Acompanhe as entregas atribuídas a você." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: MinhasEntregasPagina,
});

function MinhasEntregasPagina() {
  return <MinhasEntregasConteudo />;
}
