import { redefinirAcessosProvisorios } from './senha-provisoria.server';
import { emailDeIdentificador } from './auth-login.shared';

/**
 * Contas de acesso de um cadastro (funcionário ou cliente). Sem vínculo salvo, cai na busca
 * pelos e-mails derivados de TODOS os identificadores do cadastro, nesta ordem: CPF, telefone,
 * whatsapp (uma conta antiga criada pelo celular continua sendo achada depois que o cadastro
 * ganhou CPF). Só aceita a conta que já pertence à loja do cadastro (usuario_depositos): um
 * CPF ou celular digitado num cadastro não alcança a conta de quem é de outra loja.
 */
export async function contasDoCadastro(admin: any, row: any, equipe: boolean): Promise<string[]> {
  const vinculo = equipe ? row.user_id : row.portal_usuario_id;
  if (vinculo) return [vinculo];
  if (!row.deposito_id) return [];
  const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');
  const emails: string[] = [];
  const cpf = digitos(row.cpf);
  if (cpf) emails.push(emailDeIdentificador(cpf, 'cpf'));
  for (const tel of [digitos(row.telefone), digitos(row.whatsapp)]) {
    if (tel) emails.push(emailDeIdentificador(tel, 'telefone'));
  }
  const contas: string[] = [];
  for (const email of [...new Set(emails)]) {
    const { data, error } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data?.id || contas.includes(data.id)) continue;
    const { data: daLoja, error: lojaError } = await admin.from('usuario_depositos').select('user_id')
      .eq('user_id', data.id).eq('deposito_id', row.deposito_id).maybeSingle();
    if (lojaError) throw new Error(lojaError.message);
    if (daLoja) contas.push(data.id);
  }
  return contas;
}

/** A conta de acesso do cadastro: a primeira de contasDoCadastro (vínculo, CPF, telefone, whatsapp). */
export async function contaDoCadastro(admin: any, row: any, equipe: boolean): Promise<string | null> {
  return (await contasDoCadastro(admin, row, equipe))[0] ?? null;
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
  // Compara e grava sobre o valor lido (nulo ou texto vazio): se outro CPF entrou nesse meio
  // tempo, a gravação não alcança a linha e falha.
  const gravar = admin.from('profiles').update({ cpf }).eq('id', userId);
  const { data: gravados, error: updateError } = await (data.cpf === null || data.cpf === undefined
    ? gravar.is('cpf', null) : gravar.eq('cpf', data.cpf)).select('id');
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

/**
 * Liga a conta aos cadastros já conferidos da loja (clientes.portal_usuario_id ou
 * funcionarios.user_id), vincula a conta à loja e, se pedido, redefine a senha (provisória
 * devolvida). Se qualquer passo depois de ligar falhar, desfaz: cada cadastro volta ao valor
 * lido antes, a linha de usuario_depositos sai só se foi criada aqui e a conta criada agora é
 * apagada. Falhas ao desfazer entram na mensagem; nenhuma senha é devolvida nesse caso.
 */
export async function ligarContaAosCadastros(admin: any, p: {
  tabela: 'clientes' | 'funcionarios'; depositoId: string; ids: string[]; contaId: string;
  novaConta: string | null; redefinirSenha: boolean;
}): Promise<{ senhaProvisoria: string | null }> {
  const coluna = p.tabela === 'clientes' ? 'portal_usuario_id' : 'user_id';
  const falhas: string[] = [];
  async function apagarContaNova() {
    if (!p.novaConta) return;
    const { error } = await admin.auth.admin.deleteUser(p.novaConta);
    if (error) falhas.push(`conta nova não apagada (${error.message})`);
  }
  async function falhar(mensagem: string): Promise<never> {
    await apagarContaNova();
    throw new Error(falhas.length ? `${mensagem} Não foi possível desfazer tudo: ${falhas.join('; ')}.` : mensagem);
  }

  const [antesR, lojaR] = await Promise.all([
    admin.from(p.tabela).select(`id, ${coluna}`).eq('deposito_id', p.depositoId).in('id', p.ids),
    admin.from('usuario_depositos').select('user_id').eq('user_id', p.contaId).eq('deposito_id', p.depositoId).maybeSingle(),
  ]);
  if (antesR.error || lojaR.error) return falhar('Não foi possível localizar o cadastro. Tente novamente.');
  const antes: Array<{ id: string; anterior: string | null }> = (antesR.data ?? []).map((r: any) => ({ id: r.id, anterior: r[coluna] ?? null }));
  const vinculoJaExistia = !!lojaR.data;

  const { data: ligados, error: vinculoError } = await admin.from(p.tabela).update({ [coluna]: p.contaId })
    .eq('deposito_id', p.depositoId).in('id', p.ids).select('id');
  if (vinculoError) return falhar(vinculoError.message);
  if (!ligados?.length) return falhar('Cadastro não encontrado neste estabelecimento. Salve o cadastro antes de criar o acesso.');

  async function desfazer(mensagem: string): Promise<never> {
    for (const { id, anterior } of antes) {
      const { error } = await admin.from(p.tabela).update({ [coluna]: anterior }).eq('deposito_id', p.depositoId).eq('id', id);
      if (error) falhas.push(`cadastro ${id} não voltou ao vínculo anterior (${error.message})`);
    }
    if (!vinculoJaExistia) {
      const { error } = await admin.from('usuario_depositos').delete().eq('user_id', p.contaId).eq('deposito_id', p.depositoId);
      if (error) falhas.push(`vínculo com a loja não removido (${error.message})`);
    }
    return falhar(mensagem);
  }

  const { error: lojaError } = await admin.from('usuario_depositos')
    .upsert({ user_id: p.contaId, deposito_id: p.depositoId }, { onConflict: 'user_id,deposito_id', ignoreDuplicates: true });
  if (lojaError) return desfazer('Não foi possível vincular o acesso ao estabelecimento. Tente novamente.');

  if (!p.redefinirSenha) return { senhaProvisoria: null };
  try {
    return { senhaProvisoria: await redefinirAcessosProvisorios(admin, [{ id: p.contaId }]) };
  } catch (e) {
    return desfazer(e instanceof Error ? e.message : 'Não foi possível redefinir a senha. Tente novamente.');
  }
}
