/** Registra na auditoria ações feitas com acesso privilegiado (sem sessão do usuário no banco). */
export async function auditar(
  supabaseAdmin: any,
  depositoId: string | null,
  userId: string,
  acao: string,
  entidade: string,
  descricao: string,
  registroId?: string | null,
  detalhes?: Record<string, unknown>,
) {
  try {
    await supabaseAdmin.rpc("registrar_auditoria", {
      _deposito_id: depositoId,
      _user_id: userId,
      _acao: acao,
      _entidade: entidade,
      _descricao: descricao,
      _registro_id: registroId ?? null,
      _valor: null,
      _detalhes: detalhes ?? null,
    });
  } catch {
    // Auditoria nunca deve impedir a operação principal.
  }
}
