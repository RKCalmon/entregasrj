import { createFileRoute, Link } from "@tanstack/react-router";
import { Card, CardContent } from "@/components/ui/card";
import { User, ShoppingBag, Wallet, KeyRound, MessageCircle, ShoppingCart } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEmpresa } from "@/hooks/useEmpresa";

export const Route = createFileRoute("/_authenticated/portal/")({
  head: () => ({ meta: [{ title: "Bem-vindo — Minha conta" }] }),
  component: PortalHome,
});

function PortalHome() {
  const { user, profile } = useAuth();
  const { data: empresa } = useEmpresa();

  const { data: clienteInfo } = useQuery({
    queryKey: ["portal-nome", user?.id],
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
  const empresaNome = empresa?.nome_fantasia || empresa?.razao_social || "nosso sistema";

  const whatsappEmpresa = (empresa?.whatsapp ?? "").replace(/\D/g, "");
  const template =
    (empresa as any)?.mensagem_fale_conosco?.trim() ||
    "Olá {nome}, estou precisando de ajuda, favor me retornar assim que possível";
  const mensagemFinal = template
    .replace(/\{nome\}/gi, empresaNome)
    .replace(/\{nome_fantasia\}/gi, empresaNome);
  const msg = encodeURIComponent(mensagemFinal);
  const waUrl = whatsappEmpresa
    ? `https://wa.me/${whatsappEmpresa.startsWith("55") ? whatsappEmpresa : "55" + whatsappEmpresa}?text=${msg}`
    : null;

  const cards: Array<{ to?: string; href?: string; label: string; desc: string; icon: any }> = [
    ...(podeApp ? [{ to: "/portal/pedido", label: "Fazer pedido", desc: "Monte seu pedido e envie pelo WhatsApp.", icon: ShoppingCart }] : []),
    { to: "/portal/dados", label: "Meus dados", desc: "Veja suas informações de cadastro.", icon: User },
    { to: "/portal/pedidos", label: "Meus pedidos", desc: "Acompanhe o histórico de pedidos.", icon: ShoppingBag },
    { to: "/portal/conta", label: "Minha conta", desc: "Extrato de compras e pagamentos.", icon: Wallet },
    { to: "/trocar-senha", label: "Alterar a senha", desc: "Troque sua senha de acesso.", icon: KeyRound },
  ];


  return (
    <div className="space-y-6">
      <div className="text-center py-6">
        <h1 className="text-2xl font-bold">Olá, {primeiroNome}! 👋</h1>
        <p className="text-muted-foreground mt-1">Seja bem-vindo(a) ao {empresaNome}.</p>
        <p className="text-xs text-muted-foreground mt-3">Use o menu no canto superior para navegar.</p>
      </div>

      <div className="grid gap-3">
        {cards.map((c) =>
          c.to ? (
            <Link key={c.label} to={c.to}>
              <CardItem icon={c.icon} label={c.label} desc={c.desc} />
            </Link>
          ) : null,
        )}

        {waUrl ? (
          <a href={waUrl} target="_blank" rel="noopener noreferrer">
            <CardItem
              icon={MessageCircle}
              label="Fale conosco"
              desc="Abrir conversa no WhatsApp."
              accent="bg-success/10 text-success"
            />
          </a>
        ) : (
          <CardItem
            icon={MessageCircle}
            label="Fale conosco"
            desc="WhatsApp não configurado."
            accent="bg-muted text-muted-foreground"
          />
        )}
      </div>
    </div>
  );
}

function CardItem({
  icon: Icon, label, desc, accent,
}: { icon: any; label: string; desc: string; accent?: string }) {
  return (
    <Card className="hover:shadow-md transition-shadow">
      <CardContent className="p-4 flex items-center gap-4">
        <div className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${accent ?? "bg-primary/10 text-primary"}`}>
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="font-semibold">{label}</p>
          <p className="text-xs text-muted-foreground">{desc}</p>
        </div>
      </CardContent>
    </Card>
  );
}
