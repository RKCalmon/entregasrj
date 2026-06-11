import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface EmpresaConfig {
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
}

export function useEmpresa() {
  return useQuery({
    queryKey: ["empresa_config"],
    queryFn: async () => {
      const { data } = await supabase
        .from("empresa_config")
        .select("*")
        .eq("id", true)
        .maybeSingle();
      return (data as EmpresaConfig) ?? null;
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
