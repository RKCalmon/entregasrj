import { EMPRESA_COLUNAS } from "@/lib/empresa-colunas";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import type { ConfigTaxaEndereco } from "@/lib/taxa-entrega-endereco";

export interface EmpresaConfig extends ConfigTaxaEndereco {
  razao_social: string | null;
  nome_fantasia: string | null;
  cnpj: string | null;
  telefone: string | null;
  whatsapp: string | null;
  email: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  logo_url: string | null;
  slogan?: string | null;
}

export function useEmpresa() {
  const { depositoId } = useDepositoAtual();
  return useQuery({
    queryKey: ["empresa_config", depositoId],
    enabled: !!depositoId,
    queryFn: async () => {
      const { data } = await supabase
        .from("empresa_config")
        .select(EMPRESA_COLUNAS)
        .eq("deposito_id", depositoId!)
        .maybeSingle();
      if (!data) return null;
      const { data: email } = await supabase.rpc("empresa_config_email", { p_deposito: depositoId! });
      return { ...(data as unknown as EmpresaConfig), email: (email as string | null) ?? null };
    },
    staleTime: 60_000,
  });
}

export function enderecoLinha(e: EmpresaConfig | null | undefined): string {
  if (!e) return "";
  const parts = [
    [e.logradouro, e.numero].filter(Boolean).join(", "),
    e.complemento,
    e.bairro,
    [e.cidade, e.uf].filter(Boolean).join("/"),
    e.cep,
  ].filter(Boolean);
  return parts.join(" - ");
}
