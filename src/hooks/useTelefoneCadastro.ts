import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { verificarTelefoneCadastro } from "@/lib/cadastro-publico.functions";
import { consultaTelefoneAtiva, estadoTelefoneCadastro } from "@/lib/telefone-cliente";

export function useTelefoneCadastro(slug: string | undefined, telefone: string, ativo: boolean) {
  const verificar = useServerFn(verificarTelefoneCadastro);
  const numero = telefone.replace(/\D/g, "");
  // Cada consulta conta no limite (5/min por telefone): só com o celular completo, sem
  // repetir ao voltar para o app e reaproveitando a resposta por 1 minuto.
  const enabled = consultaTelefoneAtiva(ativo, slug, numero);
  const query = useQuery({
    queryKey: ["telefone-cadastro", slug, numero], enabled,
    queryFn: () => verificar({ data: { slug: slug ?? "", telefone: numero } }),
    staleTime: 60_000, refetchOnWindowFocus: false, retry: false,
  });
  return estadoTelefoneCadastro({
    enabled, carregando: query.isPending || query.isFetching, erro: query.error, cadastrado: query.data?.cadastrado,
  });
}
