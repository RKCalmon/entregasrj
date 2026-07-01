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
  Beer,
  Settings,
  Tag,
  Wallet,
  Bike,
  Receipt,
  Gift,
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
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEmpresa } from "@/hooks/useEmpresa";
import { useSystemBlocked } from "@/hooks/useSystemBlocked";

const operacaoItemsAll = [
  { title: "Painel", url: "/", icon: LayoutDashboard },
  { title: "Caixa", url: "/caixa", icon: Wallet },
  { title: "PDV / Balcão", url: "/pdv", icon: ShoppingCart },
  { title: "Comandas", url: "/comandas", icon: ClipboardList },
  { title: "Entregas", url: "/entregas", icon: Bike },
  { title: "Cortesia / Desperdício", url: "/cortesias", icon: Gift },
];
const BLOCKED_URLS = ["/caixa", "/pdv", "/comandas", "/entregas"];

const cadastroItems = [
  { title: "Produtos", url: "/produtos", icon: Package },
  { title: "Categorias", url: "/categorias", icon: Tag },
  { title: "Clientes", url: "/clientes", icon: Users },
  { title: "Fornecedores", url: "/fornecedores", icon: Truck },
  { title: "Equipe", url: "/equipe", icon: Briefcase },
  { title: "Cargos", url: "/cargos", icon: UserCog },
];

const financeiroItems = [
  { title: "Fiado / Conta corrente", url: "/fiado", icon: Receipt },
  { title: "Relatórios", url: "/relatorios", icon: BarChart3 },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const navigate = useNavigate();
  const { profile, isMaster } = useAuth();
  const { data: empresa } = useEmpresa();
  const blocked = useSystemBlocked();
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const isAdmin = (profile?.roles ?? []).includes("admin");
  const empresaNome = empresa?.nome_fantasia || empresa?.razao_social || "Gestão Total";

  const isActive = (path: string) => (path === "/" ? pathname === "/" : pathname.startsWith(path));

  async function handleLogout() {
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const renderGroup = (label: string, items: typeof operacaoItemsAll) => (
    <SidebarGroup>
      {!collapsed && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => (
            <SidebarMenuItem key={item.url}>
              <SidebarMenuButton asChild isActive={isActive(item.url)}>
                <Link
                  to={item.url}
                  search={item.url === "/pdv" ? { nova: true } : undefined}
                  className="flex items-center gap-2"
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span>{item.title}</span>}
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-3">
          {empresa?.logo_url ? (
            <img src={empresa.logo_url} alt={empresaNome} className="h-9 w-9 rounded-lg object-contain bg-white border shrink-0" />
          ) : (
            <div
              className="h-9 w-9 rounded-lg flex items-center justify-center text-primary-foreground shrink-0"
              style={{ background: "var(--gradient-primary)" }}
            >
              <Beer className="h-5 w-5" />
            </div>
          )}
          {!collapsed && (
            <div className="leading-tight min-w-0">
              <p className="font-semibold text-sm truncate">{empresaNome}</p>
              <p className="text-[10px] text-muted-foreground">Depósito & Lanchonete</p>
            </div>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent>
        {renderGroup("Operação", blocked ? operacaoItemsAll.filter((i) => !BLOCKED_URLS.includes(i.url)) : operacaoItemsAll)}
        {renderGroup("Cadastros", cadastroItems)}
        {renderGroup("Financeiro & Análise", financeiroItems)}
        {isMaster && renderGroup("Sistema", [{ title: "Configurações", url: "/configuracoes", icon: Settings }])}
      </SidebarContent>

      <SidebarFooter>
        <div className="px-2 pb-2">
          {!collapsed && profile && (
            <div className="text-xs text-muted-foreground mb-2 px-1">
              <p className="font-medium text-foreground truncate">{profile.nome}</p>
              <p className="truncate">{profile.cargo_nome ?? "Sem cargo"}</p>
            </div>
          )}
          <Button variant="outline" size="sm" className="w-full" onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
            {!collapsed && <span className="ml-2">Sair</span>}
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
