import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { estadoTraccar, configurarTraccar } from "@/lib/traccar.functions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Smartphone } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

export function TraccarWelcome() {
  const { user } = useAuth();
  const consultar = useServerFn(estadoTraccar);
  const configurar = useServerFn(configurarTraccar);
  const query = useQuery({ queryKey: ["traccar", user?.id], queryFn: () => consultar(), enabled: !!user });
  async function fechar() { await configurar({ data: { acao: "guia" } }); await query.refetch(); }
  return <Dialog open={query.data?.guideSeen === false} onOpenChange={open => { if (!open) void fechar(); }}>
    <DialogContent><DialogHeader><DialogTitle>Localização durante a entrega</DialogTitle><DialogDescription>Instale e configure o Traccar Client para compartilhar a localização enquanto usa o navegador de trânsito. O rastreamento atual continua disponível.</DialogDescription></DialogHeader>
      <Button asChild className="min-h-12"><Link to="/portal/traccar" onClick={() => void fechar()}><Smartphone />Instalar e configurar Traccar</Link></Button>
      <Button variant="ghost" onClick={() => void fechar()}>Agora não</Button>
    </DialogContent>
  </Dialog>;
}