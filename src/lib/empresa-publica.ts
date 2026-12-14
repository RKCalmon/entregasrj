import { supabase } from "@/integrations/supabase/client";

/** Campos públicos da configuração da loja (empresa_config_publica, 0051, Rulings R1 e R32). */
export type EmpresaPublica = {
  deposito_id: string;
  nome: string;
  logo_url: string | null;
  slogan: string | null;
  /** R32: contato do "Fale conosco". */
  whatsapp: string | null;
  mensagem_fale_conosco: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  taxa_entrega_padrao: number;
  distancia_maxima_km: number;
  faixa_1_km: number | null; faixa_1_taxa: number | null;
  faixa_2_km: number | null; faixa_2_taxa: number | null;
  faixa_3_km: number | null; faixa_3_taxa: number | null;
  entregas_habilitadas: boolean;
  /** Só o "bloqueado" (calculado no banco): a data limite não sai para cliente nem visitante. */
  bloqueado: boolean;
  mensagem_bloqueio: string | null;
};

/**
 * Configuração pública da loja para cliente e visitante (e para o aviso de bloqueio de todos):
 * nome, logo, endereço, contato do "Fale conosco", taxas e bloqueio, nunca CNPJ nem NF-e. Nulo quando a loja não existe
 * ou não está visível. Erros sobem.
 */
export async function buscarEmpresaPublica(depositoId: string): Promise<EmpresaPublica | null> {
  // TODO(tipos do Lovable): empresa_config_publica (0051) entra nos tipos gerados na regeneração.
  const rpc = supabase as unknown as {
    rpc: (fn: "empresa_config_publica", args: { _deposito_id: string }) => PromiseLike<{ data: EmpresaPublica | null; error: Error | null }>;
  };
  const { data, error } = await rpc.rpc("empresa_config_publica", { _deposito_id: depositoId });
  if (error) throw error;
  return data ?? null;
}
