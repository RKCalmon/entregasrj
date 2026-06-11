import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { BarChart3 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/relatorios")({
  head: () => ({ meta: [{ title: "Relatórios — Gestão Total" }] }),
  component: RelatoriosPage,
});

function RelatoriosPage() {
  return (
    <div>
      <PageHeader title="Relatórios" description="Vendas, estoque e melhores clientes." />
      <Card>
        <CardContent className="p-10 text-center">
          <BarChart3 className="h-12 w-12 mx-auto text-muted-foreground mb-3" />
          <h3 className="text-lg font-semibold">Disponível na Fase 3</h3>
          <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto">
            Relatório financeiro de vendas por período, conferência de estoque e ranking dos melhores clientes
            ficam prontos após implementarmos o PDV.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
