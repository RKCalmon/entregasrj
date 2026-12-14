import { contaDoCadastro } from './cadastro-identidade.server';
import { nivelDoUsuario } from './acesso.server';
import { contaConfereComCadastro } from './acesso.shared';
import { telefonesDaConta } from './depositos.server';

/**
 * Called only after the caller has read the delivery and customer through depot RLS.
 * A conta achada pelos identificadores atuais do cadastro recebe o aviso; o vínculo
 * (portal_usuario_id) só é gravado quando os identificadores DA CONTA conferem com o cadastro
 * (contaConfereComCadastro, com os celulares da conta: login e app_metadata.telefones).
 * - Cadastro com CPF (C1): a conta achada pelo e-mail do CPF que não confere (outro CPF no
 *   perfil, ou o celular do cadastro não é da conta) não é a pessoa: sem aviso e sem vínculo.
 *   Um estranho que usou o CPF da vítima não recebe os avisos dela em loja nenhuma.
 * - Cadastro sem CPF: achado só pelo celular de outra pessoa da casa não vira identidade forte
 *   (R22): a conta recebe o aviso, mas o cadastro continua sem vínculo.
 */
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
    const { data: perfil, error: perfilError } = await admin.from('profiles').select('email, cpf').eq('id', userId).maybeSingle();
    if (perfilError) throw new Error(perfilError.message);
    const telefones = perfil ? await telefonesDaConta(admin, userId, null) : [];
    const confere = !!perfil && contaConfereComCadastro({ ...perfil, telefones }, cliente);
    if (confere) {
      const { error } = await admin.from('clientes').update({ portal_usuario_id: userId }).eq('id', cliente.id).eq('deposito_id', cliente.deposito_id).is('portal_usuario_id', null);
      if (error) throw new Error(error.message);
    } else if (String(cliente.cpf ?? '').replace(/\D/g, '')) {
      return null;
    }
  }
  return userId;
}
