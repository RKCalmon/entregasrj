import { createFileRoute, Link } from "@tanstack/react-router";
import { Card, CardContent } from "@/components/ui/card";
import { User, ShoppingBag, Wallet } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useEmpresa } from "@/hooks/useEmpresa";

export const Route = createFileRoute("/_authenticated/portal/")({
  head: () => ({ meta: [{ title: "Bem-vindo — Minha conta" }] }),
  component: PortalHome,
});

function PortalHome() {
  const { profile } = useAuth();
  const { data: empresa } = useEmpresa();
  const nome = profile?.nome?.split(" ")[0] ?? "cliente";
  const empresaNome = empresa?.nome_fantasia || empresa?.razao_social || "nosso sistema";

  const cards = [
    { to: "/portal/dados", label: "Meus dados", desc: "Veja suas informações de cadastro.", icon: User },
    { to: "/portal/pedidos", label: "Meus pedidos", desc: "Acompanhe o histórico de pedidos.", icon: ShoppingBag },
    { to: "/portal/conta", label: "Minha conta", desc: "Extrato de compras e pagamentos.", icon: Wallet },
  ];

  return (
    <div className="space-y-6">
      <div className="text-center py-6">
        <h1 className="text-2xl font-bold">Olá, {nome}! 👋</h1>
        <p className="text-muted-foreground mt-1">Seja bem-vindo(a) ao {empresaNome}.</p>
        <p className="text-xs text-muted-foreground mt-3">Use o menu no canto superior para navegar.</p>
      </div>

      <div className="grid gap-3">
        {cards.map((c) => (
          <Link key={c.to} to={c.to}>
            <Card className="hover:shadow-md transition-shadow">
              <CardContent className="p-4 flex items-center gap-4">
                <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <c.icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold">{c.label}</p>
                  <p className="text-xs text-muted-foreground">{c.desc}</p>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
