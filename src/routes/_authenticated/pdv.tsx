import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { ShoppingCart } from "lucide-react";

export const Route = createFileRoute("/_authenticated/pdv")({
  head: () => ({ meta: [{ title: "PDV — Gestão Total" }] }),
  component: PdvPage,
});

function PdvPage() {
  return (
    <div>
      <PageHeader title="PDV / Caixa" description="Abertura de caixa, vendas no balcão, mesas e entregas." />
      <Card>
        <CardContent className="p-10 text-center">
          <ShoppingCart className="h-12 w-12 mx-auto text-muted-foreground mb-3" />
          <h3 className="text-lg font-semibold">Disponível na Fase 2</h3>
          <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto">
            Em seguida implementaremos: abertura/fechamento de caixa, vendas no balcão com cupom não fiscal,
            comandas para mesas, entregas com endereço do cliente e baixa automática do estoque.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
