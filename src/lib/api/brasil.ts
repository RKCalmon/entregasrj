// Public APIs for CEP and CNPJ lookups (no auth required)
import { onlyDigits } from "@/lib/validators";

export interface EnderecoCEP {
  cep: string;
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
}

export async function buscarCEP(cep: string): Promise<EnderecoCEP | null> {
  const c = onlyDigits(cep);
  if (c.length !== 8) return null;
  try {
    const res = await fetch(`https://viacep.com.br/ws/${c}/json/`);
    if (!res.ok) return null;
    const data = await res.json();
    if (data.erro) return null;
    return {
      cep: data.cep ?? "",
      logradouro: data.logradouro ?? "",
      bairro: data.bairro ?? "",
      cidade: data.localidade ?? "",
      uf: data.uf ?? "",
    };
  } catch {
    return null;
  }
}

export interface DadosCNPJ {
  razao_social: string;
  nome_fantasia: string;
  cep: string;
  logradouro: string;
  numero: string;
  bairro: string;
  cidade: string;
  uf: string;
  email: string;
  telefone: string;
}

export async function buscarCNPJ(cnpj: string): Promise<DadosCNPJ | null> {
  const c = onlyDigits(cnpj);
  if (c.length !== 14) return null;
  try {
    const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${c}`);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      razao_social: data.razao_social ?? "",
      nome_fantasia: data.nome_fantasia ?? "",
      cep: data.cep ?? "",
      logradouro: data.logradouro ?? "",
      numero: data.numero ?? "",
      bairro: data.bairro ?? "",
      cidade: data.municipio ?? "",
      uf: data.uf ?? "",
      email: data.email ?? "",
      telefone: data.ddd_telefone_1 ?? "",
    };
  } catch {
    return null;
  }
}
