import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowRight, Warehouse } from "lucide-react";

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
    <div className="mx-auto max-w-5xl py-8 md:py-14 space-y-8">
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase text-primary">
          <span className="h-2 w-2 rounded-full bg-success animate-pulse" />
          Sistema online
        </div>
        <h1 className="text-3xl text-foreground">Selecione o depósito</h1>
        <p className="text-sm text-muted-foreground">
          Você tem acesso a mais de um depósito. Escolha em qual deseja trabalhar.
        </p>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando depósitos...</p>
      ) : depositos.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Nenhum depósito vinculado ao seu usuário. Fale com o Master do sistema.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {depositos.map((d) => (
            <Card key={d.id} className="group border-border bg-card/80 hover:border-primary/50 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-elegant">
              <CardContent className="p-5 space-y-5">
                <div className="flex items-center gap-4">
                  {d.logo_url ? (
                    <img
                      src={d.logo_url}
                      alt={`Logomarca do depósito ${d.nome}`}
                      className="h-12 w-12 rounded-md object-contain bg-foreground border border-border"
                    />
                  ) : (
                    <span className="flex h-12 w-12 items-center justify-center rounded-md border border-primary/30 bg-primary/10">
                      <Warehouse className="h-6 w-6 text-primary" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <span className="font-display text-base text-foreground truncate block">{d.nome}</span>
                    <span className="text-xs text-muted-foreground">Unidade operacional</span>
                  </div>
                </div>

                <Button className="w-full justify-between" onClick={() => escolher(d.id)}>
                  {depositoId === d.id ? "Continuar" : "Acessar"}
                  <ArrowRight className="transition-transform group-hover:translate-x-1" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
