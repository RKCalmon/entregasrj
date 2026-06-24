import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCPF, formatPhone } from "@/lib/validators";
import { BackToPortal } from "@/components/BackToPortal";

export const Route = createFileRoute("/_authenticated/portal/dados")({
  head: () => ({ meta: [{ title: "Meus dados — Minha conta" }] }),
  component: MeusDados,
});

function MeusDados() {
  const { user } = useAuth();

  const { data: cliente, isLoading } = useQuery({
    queryKey: ["meu-cliente", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data: prof } = await supabase
        .from("profiles")
        .select("cpf, nome, email")
        .eq("id", user!.id)
        .maybeSingle();
      if (!prof?.cpf) return null;
      const { data } = await supabase
        .from("clientes")
        .select("*")
        .eq("cpf", prof.cpf)
        .maybeSingle();
      return data ?? { nome: prof.nome, cpf: prof.cpf, email: prof.email };
    },
  });

  if (isLoading) return <p className="text-sm text-muted-foreground">Carregando...</p>;
  if (!cliente) return <p className="text-sm text-muted-foreground">Cadastro não encontrado. Procure o atendente.</p>;

  const c: any = cliente;
  const endereco = [c.logradouro, c.numero, c.complemento, c.bairro, c.cidade, c.uf]
    .filter(Boolean)
    .join(", ");

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Meus dados</h1>
      <Card>
        <CardHeader><CardTitle className="text-base">Informações</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Linha label="Nome" value={c.nome} />
          <Linha label="CPF" value={c.cpf ? formatCPF(c.cpf) : "—"} />
          <Linha label="Telefone" value={c.telefone ? formatPhone(c.telefone) : "—"} />
          <Linha label="Endereço" value={endereco || "—"} />
          <Linha label="Ponto de Referência" value={c.ponto_referencia || "—"} />
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Para atualizar seus dados, procure o atendente.
      </p>
      <BackToPortal />
    </div>
  );
}

function Linha({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-medium break-words">{value}</p>
    </div>
  );
}
