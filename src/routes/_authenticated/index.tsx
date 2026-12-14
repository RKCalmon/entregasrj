import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Users, Package, Truck, Briefcase, ShoppingCart, AlertTriangle, Wallet, TrendingUp } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { buscarEquipeResumo } from "@/lib/equipe-resumo";
import { chaveDaRota, itensDeMenuPermitidos } from "@/lib/acesso.shared";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "Painel — Entregas.net.br" },
      { name: "description", content: "Visão geral do negócio em tempo real." },
      { property: "og:title", content: "Painel — Entregas.net.br" },
      { property: "og:description", content: "Visão geral das operações do estabelecimento no Entregas.net.br." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { profile, nivel, isMaster, isEntregador } = useAuth();
  // Os cards seguem o menu: a equipe não vê o card "Equipe" (spec §8), só gerente, admin e Master.
  const permitidos = itensDeMenuPermitidos(nivel, isMaster, isEntregador);

  const { data: stats } = useQuery({
    queryKey: ["dashboard-stats"],
    queryFn: async () => {
      // janela de 7 dias (incluindo hoje), no fuso de São Paulo
      const tz = "America/Sao_Paulo";
      const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
      const hojeStr = fmt.format(new Date());
      const inicio = new Date(`${hojeStr}T00:00:00-03:00`);
      inicio.setDate(inicio.getDate() - 6);

      const agora = new Date();
      const inicioMes = new Date(agora.getFullYear(), agora.getMonth(), 1);
      const fimMes = new Date(agora.getFullYear(), agora.getMonth() + 1, 0, 23, 59, 59);

      const [clientes, produtos, fornecedores, funcionarios, estoqueBaixo, vendas7d, vendasMes, saldos] = await Promise.all([
        supabase.from("clientes").select("id", { count: "exact", head: true }),
        supabase.from("produtos").select("id", { count: "exact", head: true }),
        supabase.from("fornecedores").select("id", { count: "exact", head: true }),
        // A equipe não lê funcionarios (0051): conta pela visão resumida da loja ativa.
        buscarEquipeResumo(),
        supabase
          .from("produtos")
          .select("id, descricao, estoque_atual, estoque_minimo, unidade")
          .eq("ativo", true)
          .order("descricao"),
        supabase
          .from("vendas")
          .select("total, finalizada_em, tipo, entrega:entregas(status)")
          .eq("status", "finalizada")
          .gte("finalizada_em", inicio.toISOString()),
        supabase
          .from("vendas")
          .select("total, tipo, entrega:entregas(status)")
          .eq("status", "finalizada")
          .gte("finalizada_em", inicioMes.toISOString())
          .lte("finalizada_em", fimMes.toISOString()),
        supabase.from("v_cliente_saldo").select("saldo"),
      ]);
      const baixo = (estoqueBaixo.data ?? []).filter(
        (p: any) => Number(p.estoque_atual) <= Number(p.estoque_minimo),
      );

      // monta 7 buckets na ordem (mais antigo -> hoje)
      const dias: { dataISO: string; label: string; total: number }[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(`${hojeStr}T00:00:00-03:00`);
        d.setDate(d.getDate() - i);
        const iso = fmt.format(d); // YYYY-MM-DD
        const [y, m, day] = iso.split("-");
        dias.push({ dataISO: iso, label: `${day}/${m}/${y.slice(2)}`, total: 0 });
      }
      const idx = new Map(dias.map((d, i) => [d.dataISO, i]));
      for (const v of vendas7d.data ?? []) {
        if (!v.finalizada_em) continue;
        // entregas só contam quando status = entregue
        if ((v as any).tipo === "entrega" && (v as any).entrega?.[0]?.status !== "entregue") continue;
        const iso = fmt.format(new Date(v.finalizada_em as string));
        const i = idx.get(iso);
        if (i !== undefined) dias[i].total += Number(v.total ?? 0);
      }
      const totalFaturamento = dias.reduce((s, d) => s + d.total, 0);
      const totalReceber = (saldos.data ?? []).reduce(
        (s: number, r: any) => s + Math.max(0, Number(r.saldo ?? 0)),
        0,
      );
      let totalVendasMes = 0;
      for (const v of vendasMes.data ?? []) {
        if ((v as any).tipo === "entrega" && (v as any).entrega?.[0]?.status !== "entregue") continue;
        totalVendasMes += Number(v.total ?? 0);
      }

      return {
        clientes: clientes.count ?? 0,
        produtos: produtos.count ?? 0,
        fornecedores: fornecedores.count ?? 0,
        funcionarios: funcionarios.length,
        estoqueBaixo: baixo,
        faturamentoDias: dias,
        totalFaturamento,
        totalReceber,
        totalVendasMes,
      };
    },
  });

  const brl = (n: number) =>
    n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const cards = [
    { label: "Clientes", value: stats?.clientes ?? 0, icon: Users, to: "/clientes", isMoney: false },
    { label: "Produtos", value: stats?.produtos ?? 0, icon: Package, to: "/produtos", isMoney: false },
    { label: "Fornecedores", value: stats?.fornecedores ?? 0, icon: Truck, to: "/fornecedores", isMoney: false },
    { label: "Equipe", value: stats?.funcionarios ?? 0, icon: Briefcase, to: "/equipe", isMoney: false },
    { label: "Fiado / a receber", value: stats?.totalReceber ?? 0, icon: Wallet, to: "/fiado", isMoney: true },
    { label: "Vendas no mês", value: stats?.totalVendasMes ?? 0, icon: TrendingUp, to: "/relatorios", isMoney: true },
  ].filter((c) => permitidos.has(chaveDaRota(c.to) ?? ""));

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-bold uppercase text-primary">Visão geral</p>
        <h1 className="text-3xl text-foreground">
          Olá, {profile?.nome?.split(" ")[0] ?? "bem-vindo"}!
        </h1>
        <p className="text-muted-foreground text-sm">Aqui está um resumo do seu negócio hoje.</p>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3">
        {cards.map((c) => (
          <Link key={c.label} to={c.to}>
            <Card className="group hover:border-primary/40 hover:shadow-elegant transition-[border-color,box-shadow] cursor-pointer h-full">
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold text-muted-foreground uppercase">{c.label}</p>
                  <p className="text-xl font-bold mt-1 whitespace-nowrap">{c.isMoney ? brl(Number(c.value)) : c.value}</p>
                </div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                  <c.icon className="h-5 w-5" />
                </span>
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
              Faturamento — últimos 7 dias
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {(stats?.faturamentoDias ?? []).map((d) => (
                <li key={d.dataISO} className="flex items-center justify-between text-sm py-2">
                  <span className="text-muted-foreground">{d.label}</span>
                  <span className="font-mono">{brl(d.total)}</span>
                </li>
              ))}
              <li className="flex items-center justify-between text-sm py-2 font-semibold">
                <span>Total</span>
                <span className="font-mono text-primary">{brl(stats?.totalFaturamento ?? 0)}</span>
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
