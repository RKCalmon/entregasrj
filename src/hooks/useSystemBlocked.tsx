import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { buscarEmpresaPublica } from "@/lib/empresa-publica";

/**
 * Bloqueio do sistema na loja ativa, pela configuração pública (empresa_config_publica):
 * cliente, entregador e visitante não leem empresa_config desde 0051. O banco decide pela
 * data de São Paulo. O Master nunca é bloqueado.
 */
export function useBloqueioSistema() {
  const { isMaster } = useAuth();
  const { depositoId } = useDepositoAtual();
  const { data } = useQuery({
    queryKey: ["empresa_config_publica", depositoId],
    enabled: !!depositoId,
    queryFn: () => buscarEmpresaPublica(depositoId!),
    staleTime: 30_000,
  });
  const bloqueado = !isMaster && data?.bloqueado === true;
  return { bloqueado, mensagem: data?.mensagem_bloqueio ?? null };
}

export function useSystemBlocked() {
  return useBloqueioSistema().bloqueado;
}
