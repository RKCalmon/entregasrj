import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { buscarClienteDoUsuario } from "@/lib/meu-cliente";

/** Uma mesma leitura de permissões para o menu e a tela inicial do cliente. */
export function useClienteContaPortal() {
  const { user } = useAuth();
  const { depositoId } = useDepositoAtual();

  return useQuery({
    queryKey: ["cliente-conta-portal", user?.id, depositoId],
    enabled: Boolean(user?.id && depositoId),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    // Realtime é a atualização principal; esta leitura recupera eventos perdidos no celular.
    refetchInterval: 15_000,
    queryFn: async () => {
      if (!user || !depositoId) return null;
      return buscarClienteDoUsuario(
        user.id, user.email, "id, nome, pode_pedir_app, pode_comprar_fiado", depositoId,
      );
    },
  });
}