import { AceiteEntregaNotifier } from "@/components/AceiteEntregaNotifier";
import { createFileRoute, Outlet, redirect, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { sairDaConta } from "@/lib/sessao";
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
import { MSG_SEM_PERMISSAO, nivelAtende, rotaPermitida } from "@/lib/acesso.shared";
import { nomeDoOperador } from "@/lib/operador-caixa";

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

function Carregando() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <SystemBlockGate />
      <p className="text-sm text-muted-foreground">Carregando...</p>
    </div>
  );
}

function AuthenticatedLayout() {
  const { profile, loading, nivel, isMaster, isEntregador, erroAcesso, refetchAcesso } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  // O layout da equipe é só de quem tem nível de equipe NA LOJA ATIVA (admin, gerente, equipe)
  // ou é Master. Cliente, entregador e quem não tem nível usam o app (/portal): o entregador
  // nunca usa as telas da equipe (AGENTS.md).
  const isEquipe = nivelAtende(nivel, "equipe", isMaster);
  useRealtimeSync();
  const blocked = useSystemBlocked();
  const { precisaSelecionar } = useDepositoAtual();
  const caminhoLivre = location.pathname === "/trocar-senha" || location.pathname === "/selecionar-deposito";
  const caminhoApp = location.pathname.startsWith("/portal") || caminhoLivre;
  const permitida = rotaPermitida(location.pathname, nivel, isMaster, isEntregador);
  const temPerfil = !!profile;
  const trocarSenha = !!profile?.must_change_password;

  useEffect(() => {
    if (loading || erroAcesso || !temPerfil) return;
    if (trocarSenha && location.pathname !== "/trocar-senha") {
      navigate({ to: "/trocar-senha", replace: true });
      return;
    }
    if (precisaSelecionar && !caminhoLivre) {
      navigate({ to: "/selecionar-deposito", replace: true });
      return;
    }
    if (!isEquipe) {
      // Fora da equipe nesta loja: volta ao app. O entregador vai para as entregas dele.
      if (!caminhoApp) {
        navigate(
          isEntregador && location.pathname === "/minhas-entregas"
            ? { to: "/portal/entregas", replace: true }
            : { to: "/portal", replace: true },
        );
      }
      return;
    }
    // Equipe: as telas de gestão só abrem para gerente, admin ou Master.
    if (!permitida) {
      toast.error(MSG_SEM_PERMISSAO);
      navigate({ to: "/", replace: true });
      return;
    }
    if (blocked && BLOCKED_PATHS.some((p) => location.pathname.startsWith(p))) {
      toast.error("Sistema bloqueado. Acesso indisponível.");
      navigate({ to: "/", replace: true });
    }
  }, [loading, erroAcesso, temPerfil, trocarSenha, isEquipe, isEntregador, permitida, location.pathname, navigate, blocked, precisaSelecionar, caminhoLivre, caminhoApp]);

  // A consulta do nível falhou: mostra a falha (nunca trata como "sem acesso").
  if (erroAcesso) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background p-4 text-center">
        <p className="text-sm text-muted-foreground">Não foi possível conferir o seu acesso. Confira a conexão e tente novamente.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => { void refetchAcesso(); }}>Tentar novamente</Button>
          <Button variant="ghost" onClick={async () => { await sairDaConta(); navigate({ to: "/auth", replace: true }); }}>Sair</Button>
        </div>
      </div>
    );
  }

  // Enquanto o perfil e o nível carregam, não renderiza o layout da equipe —
  // evita que o cliente veja a tela da equipe piscando antes da dele.
  if (loading || !profile) return <Carregando />;

  // Cliente, entregador e sem nível: layout próprio do app (rota /portal), nunca o da equipe.
  if (!isEquipe) {
    // Fora das telas do app, mostra "Carregando..." enquanto o redirecionamento acontece.
    if (!caminhoApp) return <Carregando />;
    return (
      <>
        <SystemBlockGate />
        <Outlet />
      </>
    );
  }

  // Tela de gestão sem permissão: não renderiza enquanto volta ao painel.
  if (!permitida) return <Carregando />;

  return (
    <SidebarProvider defaultOpen={true}>
      <SystemBlockGate />
      <NovoClienteNotifier />
      <NovoPedidoAppNotifier />
      <AceiteEntregaNotifier />
      <div className="min-h-screen flex w-full bg-background">
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-16 flex items-center border-b border-border bg-background/85 backdrop-blur-xl sticky top-0 z-10 px-2 md:px-4">
            <SidebarTrigger className="h-9 w-9" />
            <div className="ml-3 hidden min-w-0 sm:block">
              <p className="text-[10px] font-bold uppercase text-primary">Central de operação</p>
              <p className="font-display text-sm text-foreground truncate">Sistema de Gestão</p>
            </div>
            <div className="ml-auto flex min-w-0 items-center gap-2 sm:mr-3">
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
          <span className="font-semibold max-w-[96px] truncate sm:max-w-[160px]">{deposito.nome}</span>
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
    // Perfil visível, senão equipe_resumo, senão "Master" ou "Ex-funcionário".
    queryFn: () => nomeDoOperador(caixa!.aberto_por),
  });
  if (!caixa) return null;
  return (
    <div className="flex min-w-0 items-center gap-2 text-sm rounded-md border border-border bg-card px-2 py-1.5 sm:px-3">
      <span className="h-2 w-2 rounded-full bg-success" />
      <UserCircle2 className="h-4 w-4 text-success" />
      <span className="text-muted-foreground hidden sm:inline">Caixa aberto por</span>
      <span className="max-w-[80px] truncate font-semibold sm:max-w-none">{nome ?? "—"}</span>
    </div>
  );
}
