import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Users,
  Briefcase,
  UserCog,
  Package,
  Truck,
  ShoppingCart,
  ClipboardList,
  BarChart3,
  LogOut,
  Settings,
  Tag,
  Tags,
  Wallet,
  Bike,
  Receipt,
  Gift,
  ChevronRight,
  History,
  CreditCard,
  ListChecks,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import logoEntregas from "@/assets/logo-entregas-preta-fundo-transparente.png.asset.json";
import { useEmpresa } from "@/hooks/useEmpresa";
import { useSystemBlocked } from "@/hooks/useSystemBlocked";
import { EntregadorNotifier } from "@/components/EntregadorNotifier";
import { chaveDaRota, itensDeMenuPermitidos } from "@/lib/acesso.shared";
import { sairDaConta } from "@/lib/sessao";

const operacaoItemsAll = [
  { title: "Painel", url: "/", icon: LayoutDashboard },
  { title: "Caixa", url: "/caixa", icon: Wallet },
  { title: "PDV / Balcão", url: "/pdv", icon: ShoppingCart },
  { title: "Comandas", url: "/comandas", icon: ClipboardList },
  { title: "Entregas", url: "/entregas", icon: Bike },
  { title: "Minhas entregas", url: "/minhas-entregas", icon: Truck },
  { title: "Cortesia / Desperdício", url: "/cortesias", icon: Gift },
];
const BLOCKED_URLS = ["/caixa", "/pdv", "/comandas", "/entregas"];

const cadastroItems = [
  { title: "Produtos", url: "/produtos", icon: Package },
  { title: "Opções do cardápio", url: "/opcoes", icon: ListChecks },
  { title: "Categorias", url: "/categorias", icon: Tag },
  { title: "Tags", url: "/tags", icon: Tags },
  { title: "Clientes", url: "/clientes", icon: Users },
  { title: "Fornecedores", url: "/fornecedores", icon: Truck },
  { title: "Equipe", url: "/equipe", icon: Briefcase },
  { title: "Cargos", url: "/cargos", icon: UserCog },
];

const financeiroItems = [
  { title: "Fiado / Conta corrente", url: "/fiado", icon: Receipt },
  { title: "Gestão financeira", url: "/pagamentos", icon: CreditCard },
  { title: "Relatórios", url: "/relatorios", icon: BarChart3 },
  { title: "Auditoria", url: "/auditoria", icon: History },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const navigate = useNavigate();
  const { profile, isMaster, nivel, isEntregador } = useAuth();
  const { data: empresa } = useEmpresa();
  const blocked = useSystemBlocked();
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const { isMobile, setOpenMobile } = useSidebar();
  // Menu pelo nível na loja ativa: a equipe não vê Equipe, Cargos, Configurações, Contas a
  // pagar nem Auditoria; gerente, admin e Master veem tudo. "Minhas entregas" só para quem
  // também é entregador.
  const permitidos = itensDeMenuPermitidos(nivel, isMaster, isEntregador);
  const doNivel = <T extends { url: string }>(items: T[]) => items.filter((i) => permitidos.has(chaveDaRota(i.url) ?? ""));
  const empresaNome = empresa?.nome_fantasia || empresa?.razao_social || "Entregas.net.br";

  // No celular, recolhe o menu imediatamente ao escolher uma opção.
  const fecharMenuMobile = () => {
    if (isMobile) setOpenMobile(false);
  };

  const isActive = (path: string) => (path === "/" ? pathname === "/" : pathname.startsWith(path));

  async function handleLogout() {
    // Apaga a inscrição de avisos deste aparelho antes do signOut (não bloqueia a saída).
    await sairDaConta();
    navigate({ to: "/auth", replace: true });
  }

  const renderGroup = (label: string, items: typeof operacaoItemsAll) => (
    <SidebarGroup className="px-3 py-1">
      {!collapsed && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => (
            <SidebarMenuItem key={item.url}>
              <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title} className="h-10">
                <Link
                  to={item.url}
                  search={item.url === "/pdv" ? { nova: true } : undefined}
                  onClick={fecharMenuMobile}
                  className="flex items-center gap-3"
                >
                  <item.icon className="h-[18px] w-[18px] shrink-0" />
                  {!collapsed && <span>{item.title}</span>}
                  {!collapsed && isActive(item.url) && <ChevronRight className="ml-auto h-3.5 w-3.5" />}
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );

  return (
    <Sidebar collapsible="icon" className="border-sidebar-border">
      <EntregadorNotifier />
      <SidebarHeader className="border-b border-sidebar-border">
        <div className="flex items-center gap-3 px-2 py-3">
          <img
            src={empresa?.logo_url || logoEntregas.url}
            alt={empresaNome}
            className="h-10 w-10 rounded-md object-contain bg-foreground border border-sidebar-border shrink-0"
          />
          {!collapsed && (
            <div className="leading-tight min-w-0">
              <p className="font-display text-sm text-sidebar-foreground truncate">{empresaNome}</p>
              <p className="text-[10px] uppercase text-muted-foreground">Operação & gestão</p>
            </div>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent className="py-3">
        {renderGroup("Operação", doNivel(blocked ? operacaoItemsAll.filter((i) => !BLOCKED_URLS.includes(i.url)) : operacaoItemsAll))}
        {renderGroup("Cadastros", doNivel(cadastroItems))}
        {renderGroup("Financeiro & Análise", doNivel(financeiroItems))}
        {permitidos.has("configuracoes") && renderGroup("Sistema", [{ title: "Configurações", url: "/configuracoes", icon: Settings }])}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border">
        <div className="px-2 py-2">
          {!collapsed && profile && (
            <div className="text-xs text-muted-foreground mb-2 px-1">
              <p className="font-medium text-foreground truncate">{profile.nome}</p>
              <p className="truncate">{profile.cargo_nome ?? "Sem cargo"}</p>
            </div>
          )}
          <Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground hover:text-foreground" onClick={() => { fecharMenuMobile(); void handleLogout(); }}>
            <LogOut className="h-4 w-4" />
            {!collapsed && <span className="ml-2">Sair</span>}
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
