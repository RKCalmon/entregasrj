import { createFileRoute, Link } from "@tanstack/react-router";
import { Card, CardContent } from "@/components/ui/card";
import { User, ShoppingBag, Wallet, KeyRound, MessageCircle, ShoppingCart, ArrowLeftRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEmpresa } from "@/hooks/useEmpresa";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { buscarClienteDoUsuario } from "@/lib/meu-cliente";
import { useDisponibilidadeEntregas } from "@/hooks/useDisponibilidadeEntregas";
import { AvisoEntregas } from "@/components/AvisoEntregas";
import { fiadoAutorizado } from "@/lib/fiado.shared";

export const Route = createFileRoute("/_authenticated/portal/")({
  head: () => ({ meta: [
    { title: "Minha conta — Entregas.net.br" },
    { name: "description", content: "Acesse seus pedidos, dados e disponibilidade de entregas." },
    { property: "og:title", content: "Minha conta — Entregas.net.br" },
    { property: "og:description", content: "Acesse seus pedidos, dados e disponibilidade de entregas." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: PortalHome,
});

function PortalHome() {
  const { user, profile } = useAuth();
  const { data: empresa } = useEmpresa();
  const { depositoId, deposito, depositos } = useDepositoAtual();
  const { data: disponivel } = useDisponibilidadeEntregas(depositoId);

  const { data: clienteInfo } = useQuery({
    queryKey: ["portal-nome", user?.id, depositoId],
    enabled: !!user?.id,
    queryFn: async () => {
      if (!user || !depositoId) return null;
      const c = await buscarClienteDoUsuario(user.id, user.email, "nome, pode_pedir_app, pode_comprar_fiado", depositoId);
      return { nome: c?.nome ?? null, pode_pedir_app: c?.pode_pedir_app ?? true, pode_comprar_fiado: c?.pode_comprar_fiado ?? false };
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

  const cards: Array<{ to?: string; search?: { d: string }; href?: string; label: string; desc: string; icon: any }> = [
    ...(podeApp ? [{ to: "/portal/pedido", search: deposito?.slug ? { d: deposito.slug } : undefined, label: "Fazer pedido", desc: "Monte seu pedido e envie pelo sistema.", icon: ShoppingCart }] : []),
    { to: "/portal/dados", label: "Meus dados", desc: "Veja suas informações de cadastro.", icon: User },
    { to: "/portal/pedidos", label: "Meus pedidos", desc: "Acompanhe o histórico de pedidos.", icon: ShoppingBag },
    ...(fiadoAutorizado(clienteInfo) ? [{ to: "/portal/conta", label: "Minha conta", desc: "Extrato de compras e pagamentos.", icon: Wallet }] : []),
    { to: "/trocar-senha", label: "Alterar a senha", desc: "Troque sua senha de acesso.", icon: KeyRound },
    ...(depositos.length > 1
      ? [{ to: "/selecionar-deposito", label: "Trocar de Depósito", desc: "Escolha outro depósito para fazer seu pedido.", icon: ArrowLeftRight }]
      : []),
  ];


  return (
    <div className="space-y-6">
      <AvisoEntregas depositoId={depositoId} disponivel={disponivel} />
      <div className="text-center py-6">
        <h1 className="text-2xl font-bold">Olá, {primeiroNome}! 👋</h1>
        <p className="text-muted-foreground mt-1">Seja bem-vindo(a) ao {empresaNome}.</p>
        <p className="text-xs text-muted-foreground mt-3">Use o menu no canto superior para navegar.</p>
      </div>

      <div className="grid gap-3">
        {cards.map((c) =>
          c.to ? (
            <Link key={c.label} to={c.to} search={(c as any).search}>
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
