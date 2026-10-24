import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { Menu, User, ShoppingBag, Wallet, LogOut, Home, ShoppingCart, Warehouse, Check } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useEmpresa } from "@/hooks/useEmpresa";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";


export const Route = createFileRoute("/_authenticated/portal")({
  head: () => ({ meta: [{ title: "Minha conta — Entregas.net.br" }] }),
  component: PortalLayout,
});

function PortalLayout() {
  const { user, profile } = useAuth();
  const { data: empresa } = useEmpresa();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const [open, setOpen] = useState(false);
  const { deposito, depositos, trocar } = useDepositoAtual();
  const empresaNome = empresa?.nome_fantasia || empresa?.razao_social || "Entregas.net.br";

  const { data: clienteInfo } = useQuery({
    queryKey: ["portal-cliente-menu", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data: prof } = await supabase
        .from("profiles")
        .select("cpf, nome")
        .eq("id", user!.id)
        .maybeSingle();
      if (prof?.cpf) {
        const { data: c } = await supabase
          .from("clientes")
          .select("nome, pode_pedir_app")
          .eq("cpf", prof.cpf)
          .maybeSingle();
        if (c) return { nome: c.nome as string, pode_pedir_app: c.pode_pedir_app ?? true };
      }
      return { nome: prof?.nome ?? null, pode_pedir_app: true };
    },
  });
  const baseNome = (clienteInfo?.nome ?? profile?.nome ?? "").trim();
  const primeiroNome = baseNome ? baseNome.split(/\s+/)[0] : "cliente";
  const podeApp = clienteInfo?.pode_pedir_app ?? true;


  const items = [
    { to: "/portal", label: "Início", icon: Home, exact: true },
    ...(podeApp ? [{ to: "/portal/pedido", label: "Fazer pedido", icon: ShoppingCart }] : []),
    { to: "/portal/dados", label: "Meus dados", icon: User },
    { to: "/portal/pedidos", label: "Meus pedidos", icon: ShoppingBag },
    { to: "/portal/conta", label: "Minha conta", icon: Wallet },
  ];


  async function sair() {
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const isActive = (to: string, exact?: boolean) =>
    exact ? pathname === to : pathname === to || pathname.startsWith(to + "/");

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="h-14 flex items-center justify-between border-b bg-card sticky top-0 z-10 px-3">
        <Link to="/portal" className="flex items-center gap-2 min-w-0 hover:opacity-80 transition-opacity">
          {deposito?.logo_url || empresa?.logo_url ? (
            <img
              src={deposito?.logo_url || empresa?.logo_url!}
              alt=""
              className="h-8 w-8 rounded object-contain bg-white border"
            />
          ) : null}
          <span className="font-semibold truncate">{deposito?.nome || empresaNome}</span>
        </Link>

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Menu">
              <Menu className="h-6 w-6" />
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-72">
            <SheetHeader>
              <SheetTitle>Olá, {primeiroNome}!</SheetTitle>
            </SheetHeader>
            <nav className="mt-6 flex flex-col gap-1">
              {items.map((it) => (
                <Link
                  key={it.to}
                  to={it.to}
                  onClick={() => setOpen(false)}
                  className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm ${
                    isActive(it.to, it.exact) ? "bg-accent font-medium" : "hover:bg-accent/50"
                  }`}
                >
                  <it.icon className="h-4 w-4" />
                  {it.label}
                </Link>
              ))}
              {depositos.length > 1 && (
                <div className="mt-4 border-t pt-3">
                  <p className="px-3 pb-2 text-xs font-medium text-muted-foreground">
                    Trocar de depósito
                  </p>
                  {depositos.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={async () => {
                        setOpen(false);
                        await trocar(d.id);
                      }}
                      className={`w-full flex items-center gap-3 rounded-md px-3 py-2 text-sm text-left ${
                        d.id === deposito?.id ? "bg-accent font-medium" : "hover:bg-accent/50"
                      }`}
                    >
                      {d.id === deposito?.id ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Warehouse className="h-4 w-4" />
                      )}
                      <span className="truncate">{d.nome}</span>
                    </button>
                  ))}
                </div>
              )}
              <Button variant="outline" className="mt-4" onClick={sair}>
                <LogOut className="h-4 w-4 mr-2" /> Sair
              </Button>
            </nav>
          </SheetContent>
        </Sheet>
      </header>

      <main className="flex-1 p-4 max-w-2xl w-full mx-auto">
        <Outlet />
      </main>
    </div>
  );
}
