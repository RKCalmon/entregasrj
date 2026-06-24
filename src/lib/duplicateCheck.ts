import { supabase } from "@/integrations/supabase/client";
import { onlyDigits } from "@/lib/validators";

export interface DuplicateItem {
  campo: string;
  valor: string;
  tabela: string;
  nome?: string;
}

const TABELA_LABEL: Record<string, string> = {
  clientes: "Clientes",
  funcionarios: "Funcionários",
  fornecedores: "Fornecedores",
};

async function pushFrom(
  items: DuplicateItem[],
  table: "clientes" | "funcionarios" | "fornecedores",
  filterCol: string,
  val: string,
  campo: string,
  excludeId?: string,
) {
  if (!val) return;
  let q: any = supabase
    .from(table)
    .select(table === "fornecedores" ? "id, razao_social, nome_fantasia" : "id, nome")
    .eq(filterCol, val);
  if (excludeId) q = q.neq("id", excludeId);
  const { data } = await q.limit(1);
  if (data && data.length) {
    const r: any = data[0];
    items.push({
      campo,
      valor: val,
      tabela: TABELA_LABEL[table],
      nome: r.nome ?? r.razao_social ?? r.nome_fantasia,
    });
  }
}

export async function findDuplicates(opts: {
  cpfCnpj?: string;
  telefone?: string;
  whatsapp?: string;
  excludeClienteId?: string;
  excludeFuncionarioId?: string;
  excludeFornecedorId?: string;
}): Promise<DuplicateItem[]> {
  const items: DuplicateItem[] = [];
  const doc = opts.cpfCnpj ? onlyDigits(opts.cpfCnpj) : "";
  const tel = opts.telefone ? onlyDigits(opts.telefone) : "";
  const wa = opts.whatsapp ? onlyDigits(opts.whatsapp) : "";

  if (doc) {
    await pushFrom(items, "clientes", "cpf", doc, "CPF/CNPJ", opts.excludeClienteId);
    await pushFrom(items, "funcionarios", "cpf", doc, "CPF/CNPJ", opts.excludeFuncionarioId);
    await pushFrom(items, "fornecedores", "cnpj_cpf", doc, "CPF/CNPJ", opts.excludeFornecedorId);
  }
  if (tel) {
    await pushFrom(items, "clientes", "telefone", tel, "Telefone", opts.excludeClienteId);
    await pushFrom(items, "funcionarios", "telefone", tel, "Telefone", opts.excludeFuncionarioId);
    await pushFrom(items, "fornecedores", "telefone", tel, "Telefone", opts.excludeFornecedorId);
  }
  if (wa) {
    await pushFrom(items, "clientes", "whatsapp", wa, "WhatsApp", opts.excludeClienteId);
    await pushFrom(items, "funcionarios", "whatsapp", wa, "WhatsApp", opts.excludeFuncionarioId);
    await pushFrom(items, "fornecedores", "whatsapp", wa, "WhatsApp", opts.excludeFornecedorId);
  }
  return items;
}
