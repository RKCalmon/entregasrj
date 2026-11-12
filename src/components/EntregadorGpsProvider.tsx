import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/useAuth";
import { useEntregaGps } from "@/hooks/useEntregaGps";
import { listarMinhasEntregas } from "@/lib/tracking.functions";

const GpsEstadoContext = createContext("Aguardando localização");
export function useEntregadorGpsEstado() { return useContext(GpsEstadoContext); }

/** Persiste entre as telas do portal, sem duplicar o transmissor de GPS. */
export function EntregadorGpsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const listar = useServerFn(listarMinhasEntregas);
  const { data = [] } = useQuery({
    queryKey: ["minhas-entregas", user?.id, "ativas"],
    queryFn: () => listar({ data: { historico: false } }),
    enabled: !!user,
    refetchInterval: false,
    refetchIntervalInBackground: false,
  });
  const estado = useEntregaGps(data.filter(e => e.status === "em_rota").map(e => e.id));
  return <GpsEstadoContext.Provider value={estado}>{children}</GpsEstadoContext.Provider>;
}