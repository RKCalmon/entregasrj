import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { ClipboardList } from "lucide-react";

export const Route = createFileRoute("/_authenticated/comandas")({
  head: () => ({ meta: [{ title: "Comandas — Gestão Total" }] }),
  component: ComandasPage,
});

function ComandasPage() {
  return (
    <div>
      <PageHeader title="Comandas" description="Comandas abertas nas mesas." />
      <Card>
        <CardContent className="p-10 text-center">
          <ClipboardList className="h-12 w-12 mx-auto text-muted-foreground mb-3" />
          <h3 className="text-lg font-semibold">Disponível na Fase 2</h3>
          <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto">
            Controle de mesas, comandas abertas, adição de itens em tempo real e fechamento da conta.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
