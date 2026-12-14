import { emailDeIdentificador } from './auth-login.shared';

/**
 * Conta de acesso de um cadastro (funcionário ou cliente). Sem vínculo salvo, cai na busca
 * pelo e-mail derivado do CPF/telefone, mas só aceita a conta se ela já pertence à loja do
 * cadastro (usuario_depositos): um CPF digitado num cadastro não alcança a conta de quem é
 * de outra loja.
 */
export async function contaDoCadastro(admin: any, row: any, equipe: boolean): Promise<string | null> {
  const vinculo = equipe ? row.user_id : row.portal_usuario_id;
  if (vinculo) return vinculo;
  const cpf = String(row.cpf ?? '').replace(/\D/g, '');
  const telefone = String(row.telefone || row.whatsapp || '').replace(/\D/g, '');
  const email = cpf ? emailDeIdentificador(cpf, 'cpf') : telefone ? emailDeIdentificador(telefone, 'telefone') : null;
  if (!email || !row.deposito_id) return null;
  const { data, error } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.id) return null;
  const { data: daLoja, error: lojaError } = await admin.from('usuario_depositos').select('user_id')
    .eq('user_id', data.id).eq('deposito_id', row.deposito_id).maybeSingle();
  if (lojaError) throw new Error(lojaError.message);
  return daLoja ? data.id : null;
}

/**
 * Grava o CPF no perfil da conta quando ele ainda está vazio (o handle_new_user não copia o
 * CPF dos metadados). Nunca troca um CPF diferente: recusa.
 */
export async function garantirCpfDoPerfil(admin: any, userId: string, cpf: string): Promise<void> {
  const { data, error } = await admin.from('profiles').select('cpf').eq('id', userId).maybeSingle();
  if (error || !data) throw new Error('Não foi possível conferir o perfil do acesso. Tente novamente.');
  const atual = String(data.cpf ?? '').replace(/\D/g, '');
  if (atual === cpf) return;
  if (atual) throw new Error('Este acesso já pertence a outro CPF. Confira os dados.');
  // Vazio é nulo ou texto vazio; a gravação precisa alcançar a linha (senão outro CPF entrou antes).
  const { data: gravados, error: updateError } = await admin.from('profiles').update({ cpf }).eq('id', userId).or('cpf.is.null,cpf.eq.""').select('id');
  if (updateError || !gravados?.length) throw new Error('Não foi possível salvar o CPF do acesso. Tente novamente.');
}

/**
 * Save contact and access identity together, compensating Auth if the database write fails.
 * conferirConta recebe a conta ligada antes de qualquer alteração e lança se quem chama não
 * pode mexer nela (exigirPodeAlterarConta: gerente não alcança admin; Master e quem é equipe
 * em outra loja, só o Master).
 */
export async function editarCadastroEConta(admin: any, tabela: 'clientes' | 'funcionarios', anterior: any, dados: any,
  conferirConta: (userId: string) => Promise<void>) {
  const equipe = tabela === 'funcionarios';
  // Sem mudança de nome, CPF ou celulares, a conta (login, metadados e perfil) fica como está:
  // só o cadastro desta loja é gravado, sem conferir nem tocar a conta.
  const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');
  const mesmoAcesso = String(dados.nome ?? '').trim() === String(anterior.nome ?? '').trim()
    && digitos(dados.cpf) === digitos(anterior.cpf)
    && digitos(dados.telefone) === digitos(anterior.telefone)
    && digitos(dados.whatsapp) === digitos(anterior.whatsapp);
  const userId = mesmoAcesso ? null : await contaDoCadastro(admin, anterior, equipe);
  if (userId) await conferirConta(userId);
  if (!userId) {
    const { error } = await admin.from(tabela).update(dados).eq('id', anterior.id).eq('deposito_id', anterior.deposito_id);
    if (error) throw new Error(error.message);
    return;
  }
  const { data: auth, error: authError } = await admin.auth.admin.getUserById(userId);
  if (authError || !auth?.user) throw new Error('Não foi possível localizar a conta vinculada ao cadastro.');
  const { data: perfil, error: perfilError } = await admin.from('profiles').select('*').eq('id', userId).single();
  if (perfilError) throw new Error(perfilError.message);
  const cpf = dados.cpf ?? '';
  const telefone = dados.telefone || dados.whatsapp || '';
  if (!cpf && !telefone) throw new Error('Informe o CPF ou telefone para manter o acesso deste cadastro.');
  const email = emailDeIdentificador(cpf || telefone, cpf ? 'cpf' : 'telefone');
  const metadata = { ...auth.user.user_metadata, nome: dados.nome, cpf: cpf || null, telefone: dados.telefone || null, whatsapp: dados.whatsapp || null };
  const { error: updateAuthError } = await admin.auth.admin.updateUserById(userId, {
    ...(email !== auth.user.email ? { email, email_confirm: true } : {}), user_metadata: metadata,
  });
  if (updateAuthError) throw new Error('Não foi possível atualizar o acesso. Confira se o CPF ou telefone já pertence a outra conta.');
  try {
    const { error: updateProfileError } = await admin.from('profiles').update({ nome: dados.nome, cpf: cpf || null, email }).eq('id', userId);
    if (updateProfileError) throw new Error(updateProfileError.message);
    const { error } = await admin.from(tabela).update({ ...dados, [equipe ? 'user_id' : 'portal_usuario_id']: userId })
      .eq('id', anterior.id).eq('deposito_id', anterior.deposito_id);
    if (error) throw new Error(error.message);
  } catch (error) {
    const restored = await admin.auth.admin.updateUserById(userId, { email: auth.user.email, email_confirm: true, user_metadata: auth.user.user_metadata });
    const profileRestored = await admin.from('profiles').update({ nome: perfil.nome, cpf: perfil.cpf, email: perfil.email }).eq('id', userId);
    if (restored.error || profileRestored.error) throw new Error('A atualização ficou incompleta. Não repita o cadastro; confira o acesso antes de continuar.');
    throw error;
  }
}