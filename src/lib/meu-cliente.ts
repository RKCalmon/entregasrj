import { supabase } from "@/integrations/supabase/client";
import { cadastroParaMeusDados } from "@/lib/pedido.shared";

/**
 * Cadastro de cliente LIGADO à conta (portal_usuario_id) no estabelecimento informado, pela
 * mesma escolha do servidor (cliente ativo que pode pedir pelo app, senão o próprio cadastro).
 * Sem busca por CPF ou celular: a sincronização de lojas (sincronizarDepositosCliente) liga
 * esses cadastros antes, então menu, "Meus dados" e a tela do pedido não discordam.
 * A política "Cliente lê o próprio cadastro" (0051) devolve só as linhas ligadas da loja ativa.
 * Sem estabelecimento ou sem cadastro ligado: nulo. Erros sobem (falha não é "sem permissão").
 */
export async function buscarClienteDoUsuario(
  userId: string,
  _userEmail?: string | null,
  select = "*",
  depositoId?: string | null,
): Promise<any | null> {
  if (!depositoId) return null;
  const colunas = select === "*" ? "*"
    : [...new Set([...select.split(",").map((c) => c.trim()).filter(Boolean), "ativo", "pode_pedir_app", "created_at"])].join(", ");
  const { data, error } = await supabase.from("clientes").select(colunas)
    .eq("portal_usuario_id", userId).eq("deposito_id", depositoId).order("created_at");
  if (error) throw error;
  const escolha = cadastroParaMeusDados((data ?? []) as any[], null);
  return escolha?.tipo === "cliente" ? escolha.cliente : null;
}
