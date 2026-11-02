import { AceiteEntregaNotifier } from "@/components/AceiteEntregaNotifier";
import { createFileRoute, Outlet, redirect, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { useCaixaAberto } from "@/hooks/useCaixaAberto";
import { useQuery } from "@tanstack/react-query";
import { UserCircle2 } from "lucide-react";
import { SystemBlockGate } from "@/components/SystemBlockGate";
import { useSystemBlocked } from "@/hooks/useSystemBlocked";
import { toast } from "sonner";
import { NovoClienteNotifier } from "@/components/NovoClienteNotifier";
import { NovoPedidoAppNotifier } from "@/components/NovoPedidoAppNotifier";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Warehouse, Check } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

const BLOCKED_PATHS = ["/caixa", "/pdv", "/comandas", "/entregas"];

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    return { user: data.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { profile, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const isCliente = (profile?.roles ?? []).includes("cliente");
  // O entregador usa o app do cliente (com "Minhas entregas") e não
  // tem acesso ao painel da equipe.
  const isEntregador = (profile?.cargo_nome ?? "").trim().toLowerCase().includes("entregador");
  useRealtimeSync();
  const blocked = useSystemBlocked();
  const { precisaSelecionar } = useDepositoAtual();

  useEffect(() => {
    if (profile?.must_change_password && location.pathname !== "/trocar-senha") {
      navigate({ to: "/trocar-senha", replace: true });
      return;
    }
    if (
      precisaSelecionar &&
      location.pathname !== "/selecionar-deposito" &&
      location.pathname !== "/trocar-senha"
    ) {
      navigate({ to: "/selecionar-deposito", replace: true });
      return;
    }
    if (
      isCliente &&
      !location.pathname.startsWith("/portal") &&
      location.pathname !== "/trocar-senha" &&
      location.pathname !== "/selecionar-deposito"
    ) {
      navigate({ to: "/portal", replace: true });
      return;
    }
    // O entregador não tem acesso ao painel da equipe: volta ao app.
    if (
      isEntregador &&
      !location.pathname.startsWith("/portal") &&
      location.pathname !== "/trocar-senha" &&
      location.pathname !== "/selecionar-deposito"
    ) {
      navigate(
        location.pathname === "/minhas-entregas"
          ? { to: "/portal/entregas", replace: true }
          : { to: "/portal", replace: true },
      );
      return;
    }
    if (blocked && !isEntregador && BLOCKED_PATHS.some((p) => location.pathname.startsWith(p))) {
      toast.error("Sistema bloqueado. Acesso indisponível.");
      navigate({ to: "/", replace: true });
    }
  }, [profile?.must_change_password, isCliente, isEntregador, location.pathname, navigate, blocked, precisaSelecionar]);

  // Enquanto o perfil carrega, não renderiza o layout da equipe —
  // evita que o cliente veja a tela da equipe piscando antes da dele.
  if (loading || !profile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <SystemBlockGate />
        <p className="text-sm text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  // Clientes têm layout próprio (mobile-friendly) definido na rota /portal
  if (isCliente) {
    const caminhoCliente =
      location.pathname.startsWith("/portal") ||
      location.pathname === "/trocar-senha" ||
      location.pathname === "/selecionar-deposito";
    // Fora das telas de cliente, mostra "Carregando..." enquanto o
    // redirecionamento para /portal acontece — nunca o painel da equipe.
    if (!caminhoCliente) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background">
          <SystemBlockGate />
          <p className="text-sm text-muted-foreground">Carregando...</p>
        </div>
      );
    }
    return (
      <>
        <SystemBlockGate />
        <Outlet />
      </>
    );
  }

  // O entregador nunca vê o layout da equipe: enquanto o redirecionamento
  // para o app acontece, mostra "Carregando...".
  if (isEntregador) {
    const caminhoApp =
      location.pathname.startsWith("/portal") ||
      location.pathname === "/trocar-senha" ||
      location.pathname === "/selecionar-deposito";
    if (!caminhoApp) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background">
          <SystemBlockGate />
          <p className="text-sm text-muted-foreground">Carregando...</p>
        </div>
      );
    }
    return (
      <>
        <SystemBlockGate />
        <Outlet />
      </>
    );
  }

  return (
    <SidebarProvider defaultOpen={true}>
      <SystemBlockGate />
      {!isCliente && !isEntregador && <NovoClienteNotifier />}
      {!isCliente && !isEntregador && <NovoPedidoAppNotifier />}
      {!isCliente && !isEntregador && <AceiteEntregaNotifier />}
      <div className="min-h-screen flex w-full bg-background">
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-16 flex items-center border-b border-border bg-background/85 backdrop-blur-xl sticky top-0 z-10 px-2 md:px-4">
            <SidebarTrigger className="h-9 w-9" />
            <div className="ml-3 min-w-0">
              <p className="text-[10px] font-bold uppercase text-primary">Central de operação</p>
              <p className="font-display text-sm text-foreground truncate">Sistema de Gestão</p>
            </div>
            <div className="ml-auto mr-3 flex items-center gap-2">
              <DepositoBadge />
              <CaixaOperadorBadge />
            </div>
          </header>
          <main className="flex-1 p-4 md:p-6 lg:p-8 overflow-x-hidden">
            <Outlet />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function DepositoBadge() {
  const { deposito, depositos, trocar } = useDepositoAtual();
  const qc = useQueryClient();
  if (!deposito) return null;

  function escolher(id: string) {
    if (id === deposito?.id) return;
    trocar(id);
    qc.invalidateQueries();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          {deposito.logo_url ? (
            <img src={deposito.logo_url} alt="" className="h-5 w-5 rounded object-contain bg-foreground" />
          ) : (
            <Warehouse className="h-4 w-4 text-primary" />
          )}
          <span className="font-semibold max-w-[160px] truncate">{deposito.nome}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 bg-popover z-50">
        <DropdownMenuLabel>Trocar estabelecimento</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {depositos.map((d) => (
          <DropdownMenuItem key={d.id} onClick={() => escolher(d.id)} className="gap-2">
            {d.id === deposito.id ? <Check className="h-4 w-4" /> : <span className="w-4" />}
            {d.logo_url ? (
              <img src={d.logo_url} alt="" className="h-5 w-5 rounded object-contain bg-foreground" />
            ) : null}
            <span className="truncate">{d.nome}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

}


function CaixaOperadorBadge() {
  const { data: caixa } = useCaixaAberto();
  const { data: nome } = useQuery({
    queryKey: ["caixa_operador_nome", caixa?.aberto_por],
    enabled: !!caixa?.aberto_por,
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("nome")
        .eq("id", caixa!.aberto_por)
        .maybeSingle();
      return data?.nome ?? null;
    },
  });
  if (!caixa) return null;
  return (
    <div className="flex items-center gap-2 text-sm rounded-md border border-border bg-card px-3 py-1.5">
      <span className="h-2 w-2 rounded-full bg-success" />
      <UserCircle2 className="h-4 w-4 text-success" />
      <span className="text-muted-foreground hidden sm:inline">Caixa aberto por</span>
      <span className="font-semibold">{nome ?? "—"}</span>
    </div>
  );
}
