import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { verificarTelefoneCadastro } from "@/lib/cadastro-publico.functions";

export function useTelefoneCadastro(slug: string | undefined, telefone: string, ativo: boolean) {
  const verificar = useServerFn(verificarTelefoneCadastro);
  const numero = telefone.replace(/\D/g, "");
  const enabled = ativo && !!slug && /^\d{10,11}$/.test(numero);
  const query = useQuery({
    queryKey: ["telefone-cadastro", slug, numero], enabled,
    queryFn: () => verificar({ data: { slug: slug ?? "", telefone: numero } }),
    staleTime: 0, retry: false,
  });
  return {
    bloqueado: enabled && (query.isPending || query.isFetching || !!query.error || query.data?.cadastrado === true),
    mensagem: !enabled ? "" : query.isPending || query.isFetching ? "Verificando telefone..." : query.error ? (String((query.error as Error).message ?? "").startsWith("Muitas tentativas") ? (query.error as Error).message : "Não foi possível verificar o telefone. Tente novamente.") : query.data?.cadastrado ? "Este telefone já está cadastrado neste estabelecimento. Utilize o cadastro existente." : "",
    cadastrado: enabled && query.data?.cadastrado === true,
  };
}