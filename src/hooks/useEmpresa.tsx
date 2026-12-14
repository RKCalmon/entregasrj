import { EMPRESA_COLUNAS } from "@/lib/empresa-colunas";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import type { ConfigTaxaEndereco } from "@/lib/taxa-entrega-endereco";
import { buscarEmpresaPublica } from "@/lib/empresa-publica";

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
  mensagem_fale_conosco?: string | null;
}

export function useEmpresa() {
  const { depositoId } = useDepositoAtual();
  return useQuery({
    queryKey: ["empresa_config", depositoId],
    enabled: !!depositoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("empresa_config")
        .select(EMPRESA_COLUNAS)
        .eq("deposito_id", depositoId!)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        // Cliente e entregador não leem empresa_config (0051): só os campos públicos,
        // inclusive o contato do "Fale conosco" (R32).
        const publica = await buscarEmpresaPublica(depositoId!);
        if (!publica) return null;
        return {
          razao_social: null, nome_fantasia: publica.nome, cnpj: null, telefone: null, whatsapp: publica.whatsapp ?? null, email: null,
          mensagem_fale_conosco: publica.mensagem_fale_conosco ?? null,
          cep: publica.cep, logradouro: publica.logradouro, numero: publica.numero, complemento: publica.complemento,
          bairro: publica.bairro, cidade: publica.cidade, uf: publica.uf, logo_url: publica.logo_url, slogan: publica.slogan,
          taxa_entrega_padrao: publica.taxa_entrega_padrao, distancia_maxima_km: publica.distancia_maxima_km,
          faixa_1_km: publica.faixa_1_km, faixa_1_taxa: publica.faixa_1_taxa,
          faixa_2_km: publica.faixa_2_km, faixa_2_taxa: publica.faixa_2_taxa,
          faixa_3_km: publica.faixa_3_km, faixa_3_taxa: publica.faixa_3_taxa,
        } as EmpresaConfig;
      }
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
