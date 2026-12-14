import { createFileRoute } from "@tanstack/react-router";
import { MinhasEntregasConteudo } from "@/components/MinhasEntregasConteudo";

// Tela "Minhas entregas" dentro do app do cliente, para o entregador
// acompanhar as entregas sem acessar o painel da equipe.
export const Route = createFileRoute("/_authenticated/portal/entregas")({
  head: () => ({ meta: [
    { title: "Minhas entregas — Entregas.net.br" },
    { name: "description", content: "Entregas atribuídas a você, com início, GPS e conclusão." },
    { property: "og:title", content: "Minhas entregas — Entregas.net.br" },
    { property: "og:description", content: "Acompanhe as entregas atribuídas a você." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: PortalEntregas,
});

function PortalEntregas() {
  return <MinhasEntregasConteudo mostrarVoltar soDoEntregador />;
}
