import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Warehouse } from "lucide-react";

export const Route = createFileRoute("/_authenticated/selecionar-deposito")({
  head: () => ({
    meta: [
      { title: "Selecionar depósito — Sistema de Gestão" },
      { name: "description", content: "Escolha o depósito que você deseja acessar." },
      { property: "og:title", content: "Selecionar depósito" },
      { property: "og:description", content: "Escolha o depósito que você deseja acessar." },
    ],
  }),
  component: SelecionarDeposito,
});

function SelecionarDeposito() {
  const { depositos, depositoId, trocar, isLoading } = useDepositoAtual();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isLoading && depositoId && depositos.length === 1) {
      navigate({ to: "/", replace: true });
    }
  }, [isLoading, depositoId, depositos.length, navigate]);

  function escolher(id: string) {
    trocar(id);
    navigate({ to: "/", replace: true });
  }

  return (
    <div className="max-w-2xl mx-auto py-10 space-y-6">
      <div className="text-center space-y-1">
        <h1 className="text-2xl font-bold">Selecione o depósito</h1>
        <p className="text-sm text-muted-foreground">
          Você tem acesso a mais de um depósito. Escolha em qual deseja trabalhar.
        </p>
      </div>

      {isLoading ? (
        <p className="text-center text-sm text-muted-foreground">Carregando...</p>
      ) : depositos.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Nenhum depósito vinculado ao seu usuário. Fale com o Master do sistema.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {depositos.map((d) => (
            <Card key={d.id} className="hover:border-primary transition-colors">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center gap-3">
                  {d.logo_url ? (
                    <img
                      src={d.logo_url}
                      alt={`Logomarca do depósito ${d.nome}`}
                      className="h-10 w-10 rounded object-contain bg-white"
                    />
                  ) : (
                    <Warehouse className="h-6 w-6 text-primary" />
                  )}
                  <span className="font-semibold truncate">{d.nome}</span>
                </div>

                <Button className="w-full" onClick={() => escolher(d.id)}>
                  {depositoId === d.id ? "Continuar" : "Acessar"}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
