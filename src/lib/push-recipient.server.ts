import { contaDoCadastro } from './cadastro-identidade.server';

/** Called only after the caller has read the delivery and customer through depot RLS. */
export async function destinatarioCliente(admin: any, cliente: { id: string; deposito_id: string; cpf: string | null; telefone: string | null; whatsapp: string | null; portal_usuario_id: string | null }): Promise<string | null> {
  const userId = await contaDoCadastro(admin, cliente, false);
  if (!userId) return null;
  const { data: role, error: roleError } = await admin.from('user_roles').select('user_id').eq('user_id', userId).eq('role', 'cliente').maybeSingle();
  if (roleError) throw new Error(roleError.message);
  if (!role) return null;
  const { data: vinculo, error: vinculoError } = await admin.from('usuario_depositos').select('user_id').eq('user_id', userId).eq('deposito_id', cliente.deposito_id).maybeSingle();
  if (vinculoError) throw new Error(vinculoError.message);
  if (!vinculo) return null;
  if (!cliente.portal_usuario_id) {
    const { error } = await admin.from('clientes').update({ portal_usuario_id: userId }).eq('id', cliente.id).eq('deposito_id', cliente.deposito_id).is('portal_usuario_id', null);
    if (error) throw new Error(error.message);
  }
  return userId;
}