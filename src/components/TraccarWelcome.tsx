import { Link, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { estadoTraccar, configurarTraccar } from "@/lib/traccar.functions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Smartphone } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { appMessage } from "@/components/AppMessage";

export function TraccarWelcome() {
  const { user } = useAuth();
  const [fechado, setFechado] = useState(false);
  const pathname = useRouterState({ select: state => state.location.pathname });
  const consultar = useServerFn(estadoTraccar);
  const configurar = useServerFn(configurarTraccar);
  const query = useQuery({ queryKey: ["traccar", user?.id], queryFn: () => consultar(), enabled: !!user });
  async function fechar() {
    setFechado(true);
    try { await configurar({ data: { acao: "guia" } }); await query.refetch(); }
    catch { appMessage.info("Não foi possível salvar a leitura do aviso. As instruções continuam disponíveis no menu."); }
  }
  return <Dialog open={!fechado && pathname !== "/portal/traccar" && query.data?.guideSeen === false} onOpenChange={open => { if (!open) void fechar(); }}>
    <DialogContent><DialogHeader><DialogTitle>Localização durante a entrega</DialogTitle><DialogDescription>Instale e configure o Traccar Client para compartilhar a localização enquanto usa o navegador de trânsito. O rastreamento atual continua disponível.</DialogDescription></DialogHeader>
      <Button asChild className="min-h-12"><Link to="/portal/traccar" onClick={() => void fechar()}><Smartphone />Instalar e configurar Traccar</Link></Button>
      <Button variant="ghost" onClick={() => void fechar()}>Agora não</Button>
    </DialogContent>
  </Dialog>;
}