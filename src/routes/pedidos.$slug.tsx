import { createFileRoute, redirect } from "@tanstack/react-router";

// Link que o depósito envia aos clientes: entregas.net.br/pedidos/<depósito>
export const Route = createFileRoute("/pedidos/$slug")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/portal/pedido", search: { d: params.slug.toLowerCase() }, replace: true });
  },
  head: () => ({ meta: [
    { title: "Fazer pedido — Entregas.net.br" },
    { name: "description", content: "Faça seu pedido de entrega direto no depósito, só com o seu celular." },
    { property: "og:title", content: "Fazer pedido — Entregas.net.br" },
    { property: "og:description", content: "Escolha os produtos e receba em casa." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});
