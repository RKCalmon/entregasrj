import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { trackingUrl } from "@/lib/tracking.shared";
import { Button } from "@/components/ui/button";
import { MapPin } from "lucide-react";

export function TrackingButton({ entregaId }: { entregaId: string }) {
  const { data, isLoading } = useQuery({ queryKey: ["link-rastreio", entregaId], queryFn: async () => {
    const { data, error } = await supabase.from("entrega_rastreios").select("token,ativo,expira_em").eq("entrega_id", entregaId).maybeSingle();
    if (error) throw error;
    return data;
  }, refetchInterval: 10_000 });
  if (isLoading) return <p className="text-sm text-muted-foreground">Carregando rastreamento...</p>;
  if (!data?.ativo || Date.parse(data.expira_em) <= Date.now()) return <p className="text-sm text-muted-foreground">Entrega não rastreavel</p>;
  return <Button asChild className="min-h-11"><a href={trackingUrl(data.token, typeof window === "undefined" ? undefined : window.location.origin)}><MapPin className="h-4 w-4" />Acompanhe sua entrega</a></Button>;
}