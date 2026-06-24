import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Users, Package, Truck, Briefcase, ShoppingCart, AlertTriangle } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "Painel — Gestão Total" },
      { name: "description", content: "Visão geral do negócio em tempo real." },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { profile } = useAuth();

  const { data: stats } = useQuery({
    queryKey: ["dashboard-stats"],
    queryFn: async () => {
      const [clientes, produtos, fornecedores, funcionarios, estoqueBaixo] = await Promise.all([
        supabase.from("clientes").select("id", { count: "exact", head: true }),
        supabase.from("produtos").select("id", { count: "exact", head: true }),
        supabase.from("fornecedores").select("id", { count: "exact", head: true }),
        supabase.from("funcionarios").select("id", { count: "exact", head: true }),
        supabase
          .from("produtos")
          .select("id, descricao, estoque_atual, estoque_minimo, unidade")
          .eq("ativo", true)
          .order("descricao"),
      ]);
      const baixo = (estoqueBaixo.data ?? []).filter(
        (p: any) => Number(p.estoque_atual) <= Number(p.estoque_minimo),
      );
      return {
        clientes: clientes.count ?? 0,
        produtos: produtos.count ?? 0,
        fornecedores: fornecedores.count ?? 0,
        funcionarios: funcionarios.count ?? 0,
        estoqueBaixo: baixo,
      };
    },
  });

  const cards = [
    { label: "Clientes", value: stats?.clientes ?? 0, icon: Users, to: "/clientes", color: "text-blue-600" },
    { label: "Produtos", value: stats?.produtos ?? 0, icon: Package, to: "/produtos", color: "text-emerald-600" },
    { label: "Fornecedores", value: stats?.fornecedores ?? 0, icon: Truck, to: "/fornecedores", color: "text-amber-600" },
    { label: "Equipe", value: stats?.funcionarios ?? 0, icon: Briefcase, to: "/equipe", color: "text-violet-600" },
  ];

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">
          Olá, {profile?.nome?.split(" ")[0] ?? "bem-vindo"}!
        </h1>
        <p className="text-muted-foreground text-sm">Aqui está um resumo do seu negócio hoje.</p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => (
          <Link key={c.label} to={c.to}>
            <Card className="hover:shadow-md transition-shadow cursor-pointer">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">{c.label}</p>
                  <p className="text-2xl font-bold mt-1">{c.value}</p>
                </div>
                <c.icon className={`h-8 w-8 ${c.color}`} />
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning" />
              Estoque baixo
            </CardTitle>
          </CardHeader>
          <CardContent>
            {(stats?.estoqueBaixo ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum produto com estoque crítico.</p>
            ) : (
              <ul className="divide-y">
                {stats!.estoqueBaixo.map((p: any) => (
                  <li key={p.id}>
                    <Link
                      to="/produtos"
                      search={{ edit: p.id }}
                      className="flex items-center justify-between text-sm py-2 px-1 rounded hover:bg-muted transition-colors"
                    >
                      <span className="font-medium truncate pr-2">{p.descricao}</span>
                      <span className="font-mono text-xs whitespace-nowrap">
                        <span className="text-warning font-semibold">{Number(p.estoque_atual)}</span>
                        <span className="text-muted-foreground"> / mín {Number(p.estoque_minimo)} {p.unidade}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-primary" />
              Operação de vendas
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              O PDV, comandas, entregas e fiado serão liberados na <strong>Fase 2</strong> da
              implementação. Concentre-se agora em cadastrar produtos, clientes e equipe.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
