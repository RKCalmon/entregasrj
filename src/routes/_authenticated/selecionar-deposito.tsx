import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { useAuth } from "@/hooks/useAuth";
import { destinoAposEscolherLoja, nivelAtende } from "@/lib/acesso.shared";
import { supabase } from "@/integrations/supabase/client";
import { useDistanciasDepositos, formatarKm } from "@/hooks/useDistanciasDepositos";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MapPin, Warehouse, ArrowLeft, AlertTriangle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/selecionar-deposito")({
  head: () => ({
    meta: [
      { title: "Selecionar estabelecimento — Entregas.net.br" },
      { name: "description", content: "Escolha o estabelecimento que você deseja acessar." },
      { property: "og:title", content: "Selecionar estabelecimento" },
      { property: "og:description", content: "Escolha o estabelecimento que você deseja acessar." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SelecionarDeposito,
});

function SelecionarDeposito() {
  const { depositos, depositoId, trocar, isLoading } = useDepositoAtual();
  const { profile, isEntregador, nivel, isMaster } = useAuth();
  // Cliente (ou sem nível de equipe): vê a distância e a disponibilidade de entregas.
  const isCliente = !nivelAtende(nivel, "equipe", isMaster) && !isEntregador;
  const navigate = useNavigate();

  const cpf = (profile?.cpf ?? "").replace(/\D/g, "");
  // Cliente cadastrado sem CPF entra com o celular (conta tel<celular>@gestao.local)
  const celular = (profile?.email ?? "").match(/^tel(\d+)@/)?.[1] ?? "";
  // O nível é por loja e muda com a escolha (R33): equipe da loja escolhida vai ao painel,
  // mesmo sendo entregador em outra; o entregador que não é equipe nela vai fazer o pedido;
  // cliente vai a "/" e o layout o leva ao app.
  const destinoDe = (id: string | null) => destinoAposEscolherLoja({
    nivelNaLoja: id ? depositos.find((d) => d.id === id)?.nivel : undefined, master: isMaster, entregador: isEntregador,
  });
  const destinoAposEscolha = destinoDe(depositoId);

  // Endereço do cliente (para medir a distância até cada estabelecimento)
  const { data: cliente } = useQuery({
    queryKey: ["cliente-endereco-selecao", cpf, celular],
    enabled: !!cpf || !!celular,
    staleTime: 60_000,
    queryFn: async () => {
      let q = supabase
        .from("clientes")
        .select("cep, logradouro, numero, bairro, cidade, uf")
        .limit(1);
      q = cpf ? q.eq("cpf", cpf) : q.or(`telefone.eq.${celular},whatsapp.eq.${celular}`);
      const { data } = await q;
      return (data ?? [])[0] ?? null;
    },
  });

  const enderecoCliente = cliente?.logradouro
    ? {
        cep: cliente.cep ?? null,
        logradouro: cliente.logradouro ?? null,
        numero: cliente.numero ?? null,
        bairro: cliente.bairro ?? null,
        cidade: cliente.cidade ?? null,
        uf: cliente.uf ?? null,
      }
    : null;

  // Só clientes têm distância; a equipe entra direto no estabelecimento.
  // Sem endereço cadastrado, o próprio navegador do cliente fornece a localização.
  const { distancias, carregando: carregandoDist } = useDistanciasDepositos(
    cliente !== undefined ? (depositos as any) : [],
    enderecoCliente,
  );

  // Disponibilidade de entregas de cada estabelecimento (caixa aberto + flag do estabelecimento).
  const chavesDepositos = depositos.map((d) => d.id).sort().join(",");
  const { data: disponibilidade } = useQuery({
    queryKey: ["disponibilidade-entregas-lista", chavesDepositos],
    enabled: isCliente && depositos.length > 0,
    // O tempo real invalida esta consulta na hora; o intervalo é só um fallback.
    refetchInterval: false,
    staleTime: 0,
    queryFn: async () => {
      const resultados = await Promise.all(
        depositos.map(async (d) => {
          const { data, error } = await supabase.rpc("entregas_disponiveis", {
            _deposito_id: d.id,
          });
          return [d.id, !error && data === true] as const;
        }),
      );
      return Object.fromEntries(resultados) as Record<string, boolean>;
    },
  });

  // Lista ordenada do estabelecimento mais próximo para o mais distante.
  const depositosOrdenados = useMemo(
    () =>
      [...depositos].sort(
        (a, b) =>
          (distancias[a.id] ?? Number.POSITIVE_INFINITY) -
          (distancias[b.id] ?? Number.POSITIVE_INFINITY),
      ),
    [depositos, distancias],
  );

  useEffect(() => {
    if (!isLoading && depositoId && depositos.length === 1) {
      navigate({ to: destinoAposEscolha, replace: true });
    }
  }, [isLoading, depositoId, depositos.length, navigate]);

  async function escolher(id: string) {
    // Espera a troca (e o nível da loja nova) antes de navegar: o layout decide pela loja nova.
    await trocar(id);
    navigate({ to: destinoDe(id), replace: true });
  }

  return (
    <div className="mx-auto max-w-5xl py-8 md:py-14 space-y-8">
      <div className="space-y-2">
        {depositoId ? (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 mb-1 text-muted-foreground"
            onClick={() => navigate({ to: destinoAposEscolha, replace: true })}
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Voltar
          </Button>
        ) : null}
        <div className="flex items-center gap-2 text-xs font-bold uppercase text-primary">
          <span className="h-2 w-2 rounded-full bg-success animate-pulse" />
          Sistema online
        </div>
        <h1 className="text-3xl text-foreground">Selecione o estabelecimento</h1>
        <p className="text-sm text-muted-foreground">
          Você tem acesso a mais de um estabelecimento. Escolha em qual deseja acessar.
        </p>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando estabelecimentos...</p>
      ) : depositos.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Nenhum estabelecimento vinculado ao seu usuário. Fale com o Master do sistema.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {depositosOrdenados.map((d) => (
            <Button
              key={d.id}
              variant="outline"
              aria-label={`Selecionar estabelecimento ${d.nome}`}
              onClick={() => escolher(d.id)}
              className="h-auto min-h-24 w-full justify-start whitespace-normal p-5 text-left bg-card/80"
            >
                <span className="flex w-full items-center gap-4">
                  {d.logo_url ? (
                    <img
                      src={d.logo_url}
                      alt={`Logomarca do estabelecimento ${d.nome}`}
                      className="h-12 w-12 rounded-md object-contain bg-foreground border border-border"
                    />
                  ) : (
                    <span className="flex h-12 w-12 items-center justify-center rounded-md border border-primary/30 bg-primary/10">
                      <Warehouse className="h-6 w-6 text-primary" />
                    </span>
                  )}
                   <span className="min-w-0">
                     <span className="font-display text-base text-foreground break-words block">{d.nome}</span>
                    {distancias[d.id] != null ? (
                      <span className="flex items-center gap-1 text-xs text-primary">
                        <MapPin className="h-3 w-3" />
                         {formatarKm(distancias[d.id] ?? 0)} de você
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {carregandoDist ? "Calculando distância..." : "Unidade operacional"}
                      </span>
                    )}
                    {disponibilidade?.[d.id] === false ? (
                      <span className="mt-1 flex items-start gap-1 text-xs font-semibold text-destructive">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                        Não está fazendo entregas nesse momento, tente mais tarde.
                      </span>
                    ) : null}
                   </span>
                 </span>
             </Button>
          ))}
        </div>
      )}
    </div>
  );
}
