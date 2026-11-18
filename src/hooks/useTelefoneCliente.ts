import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useTelefoneCliente(depositoId: string | null, telefone: string, ignorar: string | null, ativo: boolean) {
  const numero = telefone.replace(/\D/g, "");
  const enabled = ativo && !!depositoId && /^\d{10,11}$/.test(numero);
  const query = useQuery({
    queryKey: ["telefone-cliente", depositoId, numero, ignorar], enabled, staleTime: 0, retry: false,
    queryFn: async () => {
      if (!depositoId) return false;
      const { data, error } = await supabase.rpc("cliente_telefone_cadastrado", { _deposito: depositoId, _telefone: numero, _ignorar: ignorar ?? undefined });
      if (error) throw error;
      return data === true;
    },
  });
  return {
    bloqueado: enabled && (query.isPending || query.isFetching || !!query.error || query.data === true),
    mensagem: !enabled ? "" : query.isPending || query.isFetching ? "Verificando telefone..." : query.error ? "Não foi possível verificar o telefone. Tente novamente." : query.data ? "Este telefone já está cadastrado neste estabelecimento. Utilize o cadastro existente." : "",
  };
}