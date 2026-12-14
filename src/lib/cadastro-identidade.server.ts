import { redefinirAcessosProvisorios } from './senha-provisoria.server';
import { emailDeIdentificador } from './auth-login.shared';
import { cadastroTemCelularDaConta, excluiContaDeAcesso, telefonesDoUsuarioAuth } from './acesso.shared';

const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');

/** Conta do e-mail informado, só se ela já está na lista de lojas (usuario_depositos) da loja. */
async function contaDaLojaPorEmail(admin: any, email: string, depositoId: string): Promise<string | null> {
  const { data, error } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.id) return null;
  const { data: daLoja, error: lojaError } = await admin.from('usuario_depositos').select('user_id')
    .eq('user_id', data.id).eq('deposito_id', depositoId).maybeSingle();
  if (lojaError) throw new Error(lojaError.message);
  return daLoja ? data.id : null;
}

/**
 * Contas de acesso de um cadastro (funcionário ou cliente), para o RESET de senha. Sem vínculo
 * salvo, cai na busca pelos e-mails derivados de TODOS os identificadores do cadastro, nesta
 * ordem: CPF, telefone, whatsapp (uma conta antiga criada pelo celular continua sendo achada
 * depois que o cadastro ganhou CPF). Só aceita a conta que já pertence à loja do cadastro
 * (usuario_depositos): um CPF ou celular digitado num cadastro não alcança a conta de quem é
 * de outra loja. Cada conta devolvida passa pela conferência de permissão do reset.
 */
export async function contasDoCadastro(admin: any, row: any, equipe: boolean): Promise<string[]> {
  const vinculo = equipe ? row.user_id : row.portal_usuario_id;
  if (vinculo) return [vinculo];
  if (!row.deposito_id) return [];
  const emails: string[] = [];
  const cpf = digitos(row.cpf);
  if (cpf) emails.push(emailDeIdentificador(cpf, 'cpf'));
  for (const tel of [digitos(row.telefone), digitos(row.whatsapp)]) {
    if (tel) emails.push(emailDeIdentificador(tel, 'telefone'));
  }
  const contas: string[] = [];
  for (const email of [...new Set(emails)]) {
    const conta = await contaDaLojaPorEmail(admin, email, row.deposito_id);
    if (conta && !contas.includes(conta)) contas.push(conta);
  }
  return contas;
}

/** I2: a conta do CPF tem outro celular: não é a pessoa deste cadastro (D1). */
export const MSG_CPF_COM_OUTRO_CELULAR = 'Este CPF já tem um acesso com outro celular; confira com a pessoa.';

/**
 * R22: a conta que é IDENTIDADE do cadastro: o vínculo salvo (user_id / portal_usuario_id) ou,
 * sem ele, a conta do e-mail derivado do CPF do próprio cadastro (ligada à loja). `porCpf` diz
 * que ela veio do CPF, ainda sem a conferência do celular (D1).
 */
async function resolverContaForte(admin: any, row: any, equipe: boolean): Promise<{ conta: string | null; porCpf: boolean }> {
  const vinculo = equipe ? row.user_id : row.portal_usuario_id;
  if (vinculo) return { conta: vinculo, porCpf: false };
  const cpf = digitos(row.cpf);
  if (!cpf || !row.deposito_id) return { conta: null, porCpf: false };
  return { conta: await contaDaLojaPorEmail(admin, emailDeIdentificador(cpf, 'cpf'), row.deposito_id), porCpf: true };
}

/**
 * R22: a conta que é IDENTIDADE do cadastro, a única que edição e exclusão alteram: o vínculo
 * salvo ou, sem ele, a conta do e-mail derivado do CPF do próprio cadastro (ligada à loja),
 * desde que (D1/I2) o cadastro não tenha celular ou um celular dele seja da conta (login ou
 * app_metadata.telefones). Conta achada só pelo celular é identidade fraca (o celular pode ser
 * de outra pessoa da casa), e a do CPF com outro celular pode ser de um estranho que usou o
 * CPF: nenhuma das duas é editada, apagada nem desvinculada a partir do cadastro.
 */
export async function contaForteDoCadastro(admin: any, row: any, equipe: boolean): Promise<string | null> {
  const { conta, porCpf } = await resolverContaForte(admin, row, equipe);
  if (!conta || !porCpf) return conta;
  const { telefonesDaConta } = await import('./depositos.server');
  return cadastroTemCelularDaConta(row, await telefonesDaConta(admin, conta, null)) ? conta : null;
}

/**
 * I2 ("criar acesso" da equipe): a conta que já existe com o CPF só recebe os cadastros se cada
 * um deles não tem celular ou tem um celular da conta (login ou app_metadata.telefones). Senão
 * recusa com MSG_CPF_COM_OUTRO_CELULAR, antes de ligar qualquer coisa.
 */
export async function exigirCelularDoCadastroNaConta(admin: any, userId: string,
  cadastros: Array<{ telefone?: string | null; whatsapp?: string | null }>): Promise<void> {
  const { telefonesDaConta } = await import('./depositos.server');
  const telefones = await telefonesDaConta(admin, userId, null);
  if (!cadastros.every((c) => cadastroTemCelularDaConta(c, telefones))) throw new Error(MSG_CPF_COM_OUTRO_CELULAR);
}

/**
 * Conta do cadastro para o aviso (push): o vínculo salvo ou, sem ele, o e-mail derivado do CPF
 * ou, sem CPF, do telefone (ou whatsapp), ligado à loja (o comportamento de antes da rodada 4).
 */
export async function contaDoCadastro(admin: any, row: any, equipe: boolean): Promise<string | null> {
  const vinculo = equipe ? row.user_id : row.portal_usuario_id;
  if (vinculo) return vinculo;
  const cpf = digitos(row.cpf);
  const telefone = digitos(row.telefone || row.whatsapp);
  const email = cpf ? emailDeIdentificador(cpf, 'cpf') : telefone ? emailDeIdentificador(telefone, 'telefone') : null;
  if (!email || !row.deposito_id) return null;
  return contaDaLojaPorEmail(admin, email, row.deposito_id);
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
  // R22: só a conta que é identidade do cadastro (vínculo ou CPF) recebe a mudança; conta achada
  // só pelo celular fica como está e só o cadastro é gravado.
  const { conta: userId, porCpf } = mesmoAcesso ? { conta: null, porCpf: false } : await resolverContaForte(admin, anterior, equipe);
  if (userId) await conferirConta(userId);
  if (!userId) {
    const { error } = await admin.from(tabela).update(dados).eq('id', anterior.id).eq('deposito_id', anterior.deposito_id);
    if (error) throw new Error(error.message);
    return;
  }
  const { data: auth, error: authError } = await admin.auth.admin.getUserById(userId);
  if (authError || !auth?.user) throw new Error('Não foi possível localizar a conta vinculada ao cadastro.');
  // I2 (D1): sem vínculo salvo, a conta do CPF só é desta pessoa se o cadastro, como fica depois
  // da edição, não tem celular ou tem um celular da conta (login ou app_metadata.telefones).
  // Assim a equipe que corrige o celular para o celular real da pessoa religa o cadastro (I3),
  // e um celular qualquer posto no cadastro nunca liga a conta de outra pessoa nem entra nela:
  // os telefones do cadastro não são copiados para app_metadata.
  // - a edição não mexe nos celulares (muda o nome, por exemplo): grava só o cadastro, sem
  //   ligar nem tocar na conta;
  // - a edição troca o celular por outro que também não é da conta: recusa.
  const depois = { ...anterior, ...dados };
  if (porCpf && !cadastroTemCelularDaConta(depois, telefonesDoUsuarioAuth(auth.user))) {
    const mesmosCelulares = digitos(depois.telefone) === digitos(anterior.telefone) && digitos(depois.whatsapp) === digitos(anterior.whatsapp);
    if (!mesmosCelulares) throw new Error(MSG_CPF_COM_OUTRO_CELULAR);
    const { error } = await admin.from(tabela).update(dados).eq('id', anterior.id).eq('deposito_id', anterior.deposito_id);
    if (error) throw new Error(error.message);
    return;
  }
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

/**
 * Exclui o cadastro (funcionário ou cliente) da loja e, se a conta não tiver mais vínculo
 * nenhum, a conta de auth. Quem chama já conferiu o nível e o cargo; conferirConta recebe a
 * conta antes de qualquer gravação e lança se não pode (ou devolve se é só desvincular).
 * R22: só a conta que é identidade do cadastro (vínculo ou e-mail do próprio CPF) entra na
 * exclusão. Conta achada só pelo celular (pode ser de outra pessoa da casa) nunca é conferida,
 * apagada nem desvinculada daqui: só o cadastro sai.
 * R16: conta ligada também a outra loja → só desvincula (cadastro e vínculo desta loja); a
 * conta de acesso e o que é de outra loja ficam intactos.
 * D3: cliente com histórico de dinheiro nesta loja (fiado em cliente_lancamentos, que os
 * movimentos de caixa referenciam, ou vendas) não é apagado: fica inativo, sem permissão de
 * fiado e de pedido pelo app, e desligado da conta (portal_usuario_id), que segue as mesmas
 * regras de desvincular da exclusão. O histórico fica intacto. Sem histórico, é apagado.
 */
export const MSG_CLIENTE_DESATIVADO_FIADO = 'Esse cliente tem histórico de fiado; ele foi desativado em vez de apagado.';
export const MSG_CLIENTE_DESATIVADO_COMPRAS = 'Esse cliente tem histórico de compras; ele foi desativado em vez de apagado.';

export async function excluirCadastroDaLoja(admin: any, p: {
  tabela: 'clientes' | 'funcionarios'; registro: any; depositoId: string; chamadorId: string;
  conferirConta: (userId: string) => Promise<{ soDesvincular: boolean }>;
}): Promise<{ desativado: boolean; mensagem: string | null }> {
  const { tabela, registro, depositoId: depId } = p;
  const id = registro.id;
  const userId = await contaForteDoCadastro(admin, registro, tabela === 'funcionarios');
  if (userId && userId === p.chamadorId) throw new Error('Não é possível excluir seu próprio acesso.');
  const { soDesvincular } = userId ? await p.conferirConta(userId) : { soDesvincular: false };
  async function conferir(resultado: any) { if (resultado.error) throw new Error(resultado.error.message); }
  if (userId) {
    // Aberturas de caixa DESTA loja: as de outra loja não são apagadas por esta exclusão.
    const { count, error } = await admin.from('caixa_sessoes').select('id', { count: 'exact', head: true }).eq('aberto_por', userId).eq('deposito_id', depId);
    if (error) throw new Error(error.message);
    if (count) throw new Error('Este membro tem aberturas de caixa registradas. A exclusão foi bloqueada para não apagar o histórico financeiro.');
  }
  let mensagem: string | null = null;
  const historico = async (t: string) => {
    const { count, error } = await admin.from(t).select('id', { count: 'exact', head: true }).eq('cliente_id', id).eq('deposito_id', depId);
    if (error) throw new Error('Não foi possível conferir o histórico do cliente. Tente novamente.');
    return (count ?? 0) > 0;
  };
  if (tabela === 'clientes') {
    if (await historico('cliente_lancamentos')) mensagem = MSG_CLIENTE_DESATIVADO_FIADO;
    else if (await historico('vendas')) mensagem = MSG_CLIENTE_DESATIVADO_COMPRAS;
  }
  const desativar = async () => {
    const { data: desativados, error } = await admin.from('clientes')
      .update({ ativo: false, pode_comprar_fiado: false, pode_pedir_app: false, portal_usuario_id: null })
      .eq('id', id).eq('deposito_id', depId).select('id');
    if (error || !desativados?.length) throw new Error('Não foi possível desativar o cliente. Tente novamente.');
  };
  if (mensagem) {
    await desativar();
  } else {
    const apagado = await admin.from(tabela).delete().eq('id', id).eq('deposito_id', depId);
    // 0064: cliente_lancamentos -> clientes é RESTRICT (e vendas -> clientes, NO ACTION). Histórico
    // gravado entre a conferência e o delete dá 23503: o cadastro é desativado, como acima.
    // Só as FKs de dinheiro viram desativação; qualquer outro 23503 sobe como erro.
    const fkDeDinheiro = tabela === 'clientes' && apagado.error?.code === '23503'
      && /cliente_lancamentos_cliente_id_fkey|vendas_cliente_id_fkey/.test(`${apagado.error.message ?? ''} ${apagado.error.details ?? ''}`);
    if (fkDeDinheiro) {
      mensagem = await historico('cliente_lancamentos') ? MSG_CLIENTE_DESATIVADO_FIADO : MSG_CLIENTE_DESATIVADO_COMPRAS;
      await desativar();
    } else {
      await conferir(apagado);
    }
  }
  const resultado = { desativado: !!mensagem, mensagem };
  if (!userId) return resultado;
  const { data: clientesRestantes, error: ce } = await admin.from('clientes').select('deposito_id').eq('portal_usuario_id', userId);
  const { data: equipeRestante, error: fe } = await admin.from('funcionarios').select('deposito_id').eq('user_id', userId);
  if (ce || fe) throw new Error('Não foi possível conferir os demais vínculos da conta.');
  const restanteNoDep = [...(clientesRestantes ?? []), ...(equipeRestante ?? [])].some((r: any) => r.deposito_id === depId);
  if (!restanteNoDep) await conferir(await admin.from('usuario_depositos').delete().eq('user_id', userId).eq('deposito_id', depId));
  const { data: vinculos, error: ve } = await admin.from('usuario_depositos').select('deposito_id').eq('user_id', userId);
  if (ve) throw new Error(ve.message);
  const restamVinculos = !!(vinculos?.length || clientesRestantes?.length || equipeRestante?.length);
  if (excluiContaDeAcesso(soDesvincular, restamVinculos)) {
    // Preserve financial records, but detach the removed operator's identity.
    for (const [table, column] of [['caixa_movimentos', 'created_by'], ['estoque_movimentos', 'created_by'], ['vendas', 'vendedor_id'], ['caixa_sessoes', 'fechado_por']]) {
      await conferir(await admin.from(table).update({ [column]: null }).eq(column, userId));
    }
    const { count, error: caixaError } = await admin.from('caixa_sessoes').select('id', { count: 'exact', head: true }).eq('aberto_por', userId);
    if (caixaError) throw new Error(caixaError.message);
    if (count) throw new Error('Cadastro removido, mas a conta possui aberturas de caixa vinculadas. O acesso precisa ser regularizado antes da exclusão definitiva.');
    await conferir(await admin.from('push_subscriptions').delete().eq('user_id', userId));
    await conferir(await admin.auth.admin.deleteUser(userId));
  } else {
    const restante = vinculos?.[0] ?? clientesRestantes?.[0] ?? equipeRestante?.[0];
    if (restante) await conferir(await admin.from('profiles').update({ deposito_id: restante.deposito_id, deposito_ativo_id: null }).eq('id', userId).eq('deposito_id', depId));
    await conferir(await admin.from('profiles').update({ deposito_ativo_id: null }).eq('id', userId).eq('deposito_ativo_id', depId));
  }
  return resultado;
}
