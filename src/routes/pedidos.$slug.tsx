import { createFileRoute } from "@tanstack/react-router";
import { FazerPedido } from "./portal.pedido";

// Link que o estabelecimento envia aos clientes: www.entregas.net.br/pedidos/<estabelecimento>.
// A tela de pedido abre direto nesta URL, sem redirecionar — o endereço na barra
// permanece /pedidos/<estabelecimento> para o cliente copiar e reenviar.
export const Route = createFileRoute("/pedidos/$slug")({
  component: PedidoPorLink,
  head: () => ({ meta: [
    { title: "Fazer pedido — Entregas.net.br" },
    { name: "description", content: "Faça seu pedido de entrega direto no estabelecimento, só com o seu celular." },
    { property: "og:title", content: "Fazer pedido — Entregas.net.br" },
    { property: "og:description", content: "Escolha os produtos e receba em casa." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
});

function PedidoPorLink() {
  const { slug } = Route.useParams();
  return <FazerPedido slugRota={slug.toLowerCase()} />;
}
