import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { estadoTraccar, configurarTraccar } from "@/lib/traccar.functions";
import { TRACCAR_INSTALL, TRACCAR_RECEIVER } from "@/lib/traccar.shared";
import { Button } from "@/components/ui/button";
import { BackToPortal } from "@/components/BackToPortal";
import { appMessage } from "@/components/AppMessage";
import { Smartphone, Download, Copy, RotateCcw, KeyRound } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

export const Route = createFileRoute("/_authenticated/portal/traccar")({ head: () => ({ meta: [
  { title: "Instalar Traccar — Entregas.net.br" },
  { name: "description", content: "Instalação e configuração segura do rastreador do entregador." },
  { property: "og:title", content: "Instalar Traccar — Entregas.net.br" },
  { property: "og:description", content: "Configure o Traccar Client para suas entregas." },
  { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  { name: "robots", content: "noindex, nofollow" },
] }), component: TraccarPage });

function TraccarPage() {
  const { user, isEntregador } = useAuth();
  const consultar = useServerFn(estadoTraccar);
  const configurar = useServerFn(configurarTraccar);
  const [identificador, setIdentificador] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const query = useQuery({ queryKey: ["traccar", user?.id], queryFn: () => consultar(), enabled: !!user && isEntregador, refetchInterval: 15000 });
  async function alterar(acao: "gerar" | "desativar") {
    if (acao === "gerar" && query.data?.enabled && !window.confirm("Gerar uma nova configuração invalida a anterior. Continuar?")) return;
    setOcupado(true);
    try {
      const result = await configurar({ data: { acao } });
      setIdentificador(result.identificador);
      await query.refetch();
      if (acao === "desativar") appMessage.info("Rastreamento anterior restaurado. Toque em Parar no Traccar para desligar o GPS do celular.");
    } catch (error) { appMessage.error(error instanceof Error ? error.message : "Não foi possível configurar."); }
    finally { setOcupado(false); }
  }
  async function copiar(texto: string) { try { await navigator.clipboard.writeText(texto); appMessage.success("Copiado."); } catch { appMessage.error("Não foi possível copiar neste navegador."); } }
  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold flex items-center gap-2"><Smartphone />Traccar Client</h1></header>
    <BackToPortal />
    {!isEntregador ? <p>Acesso exclusivo do entregador.</p> : <>
      {query.error && <p role="alert" className="text-destructive">Não foi possível consultar o rastreador.</p>}
      <section className="space-y-3"><h2 className="text-lg font-bold">1. Instale no celular</h2>
        <Button asChild className="min-h-12"><a href={TRACCAR_INSTALL} target="_blank" rel="noopener noreferrer"><Download />Abrir instalação oficial</a></Button>
        <p className="text-sm text-muted-foreground">Escolha Traccar Client, não Traccar Manager. A versão comum funciona com início e parada manuais. A automação exige uma versão preparada com o Firebase do Entregas.</p>
      </section>
      <section className="space-y-3 border-t pt-5"><h2 className="text-lg font-bold">2. Configure a conexão</h2>
        <p>No Traccar, preencha “URL do servidor” com o endereço abaixo.</p>
        <div className="flex gap-2 items-center"><code className="text-sm break-all flex-1">{TRACCAR_RECEIVER}</code><Button variant="outline" size="icon" aria-label="Copiar endereço do servidor" onClick={() => void copiar(TRACCAR_RECEIVER)}><Copy /></Button></div>
        <Button variant="outline" disabled={ocupado || query.isPending} onClick={() => void alterar("gerar")}><KeyRound />{query.data?.enabled ? "Gerar nova identificação" : "Gerar identificação do celular"}</Button>
        {identificador && <div className="space-y-2"><p className="text-sm">Identificação gerada. Copie e cole em “Identificador do dispositivo”. Ela é pessoal e aparece somente nesta configuração.</p><Button variant="outline" onClick={() => void copiar(identificador)}><Copy />Copiar identificação pessoal</Button></div>}
        <p className="text-sm text-muted-foreground">Autorize localização precisa e em segundo plano (“Sempre”). No Android, permita notificações e retire a restrição de bateria. Use precisão máxima e intervalo de 10 segundos; o celular pode variar esse intervalo.</p>
      </section>
      <section className="space-y-3 border-t pt-5"><h2 className="text-lg font-bold">3. Durante a entrega</h2>
        <p>Na versão comum, toque em Iniciar no Traccar e depois em Iniciar entrega no Entregas. Ao finalizar a última entrega, toque em Pedido Entregue e em Parar no Traccar.</p>
        <p className="text-sm text-muted-foreground">A localização só é salva durante uma entrega ativa. O rastreamento pelo navegador permanece como alternativa. Um comando enviado não confirma que o celular executou a ação.</p>
        <p className="font-semibold">{query.data?.lastContact ? `Último GPS recebido: ${new Date(query.data.lastContact).toLocaleString("pt-BR")}` : "Aguardando localização de uma entrega ativa"}</p>
        <p className="text-sm text-muted-foreground">{query.data?.commandStatus.includes("enviado") ? "Comando enviado; aguardando confirmação pelo GPS do celular." : "Automação ainda não confirmada neste celular. Use Iniciar/Parar no Traccar."}</p>
      </section>
      {query.data?.enabled && <Button variant="outline" disabled={ocupado} onClick={() => void alterar("desativar")}><RotateCcw />Voltar ao rastreamento anterior</Button>}
    </>}
  </div>;
}