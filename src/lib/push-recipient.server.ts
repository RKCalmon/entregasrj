import { contaDoCadastro } from './cadastro-identidade.server';
import { nivelDoUsuario } from './acesso.server';

/** Called only after the caller has read the delivery and customer through depot RLS. */
export async function destinatarioCliente(admin: any, cliente: { id: string; deposito_id: string; cpf: string | null; telefone: string | null; whatsapp: string | null; portal_usuario_id: string | null }): Promise<string | null> {
  const userId = await contaDoCadastro(admin, cliente, false);
  if (!userId) return null;
  // Nível da conta na loja DO CADASTRO: cliente recebe; equipe/entregador nunca recebe aviso de cliente.
  // Cliente legado ainda sem vínculo (portal_usuario_id nulo) não tem nível nenhum até ser ligado abaixo.
  const nivel = await nivelDoUsuario(admin, userId, cliente.deposito_id);
  if (cliente.portal_usuario_id ? nivel !== 'cliente' : nivel !== null && nivel !== 'cliente') return null;
  const { data: vinculo, error: vinculoError } = await admin.from('usuario_depositos').select('user_id').eq('user_id', userId).eq('deposito_id', cliente.deposito_id).maybeSingle();
  if (vinculoError) throw new Error(vinculoError.message);
  if (!vinculo) return null;
  if (!cliente.portal_usuario_id) {
    const { error } = await admin.from('clientes').update({ portal_usuario_id: userId }).eq('id', cliente.id).eq('deposito_id', cliente.deposito_id).is('portal_usuario_id', null);
    if (error) throw new Error(error.message);
  }
  return userId;
}
