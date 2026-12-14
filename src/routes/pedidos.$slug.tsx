import { createFileRoute } from "@tanstack/react-router";
import { FazerPedido } from "./portal.pedido";
import { TemaLoja, headLoja } from "@/components/loja/TemaLoja";

// Link que o estabelecimento envia aos clientes: www.entregas.net.br/pedidos/<estabelecimento>.
// A tela de pedido abre direto nesta URL, sem redirecionar — o endereço na barra
// permanece /pedidos/<estabelecimento> para o cliente copiar e reenviar.
export const Route = createFileRoute("/pedidos/$slug")({
  validateSearch: (search: Record<string, unknown>): { carrinho?: boolean } => search['carrinho'] === true || search['carrinho'] === 'true' ? { carrinho: true } : {},
  component: PedidoPorLink,
  head: () => ({ meta: [
    { title: "Fazer pedido — Entregas.net.br" },
    { name: "description", content: "Faça seu pedido de entrega direto no estabelecimento, só com o seu celular." },
    { property: "og:title", content: "Fazer pedido — Entregas.net.br" },
    { property: "og:description", content: "Escolha os produtos e receba em casa." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    ...headLoja("deposito").meta,
  ], links: headLoja("deposito").links }),
});

function PedidoPorLink() {
  const { slug } = Route.useParams();
  const { carrinho } = Route.useSearch();
  return <TemaLoja estilo="deposito"><FazerPedido slugRota={slug.toLowerCase()} abrirCarrinhoInicial={carrinho ?? false} /></TemaLoja>;
}
