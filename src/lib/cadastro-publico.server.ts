import { exigirLimiteDaBusca } from './limite-consulta.server';

/**
 * Cadastro público (cadastrarClientePublico): antes de criar a conta, confere se a pessoa já
 * tem cadastro nesta loja. É uma busca pública por celular e por CPF (I3), então:
 * - conta no mesmo limite das outras buscas: 10/min por IP e 5/min por celular (ou pelo CPF,
 *   quando não há celular), antes de qualquer consulta;
 * - telefone e CPF já cadastrados dão a MESMA mensagem, que não diz qual dos dois existe.
 */
export const MSG_CADASTRO_EXISTENTE = 'Este telefone ou CPF já está cadastrado neste estabelecimento. Utilize o cadastro existente.';

export async function conferirCadastroPublicoNovo(admin: any, headers: Headers | undefined, dados: {
  depositoId: string; cpf: string; telefone: string; celular: string;
}): Promise<void> {
  await exigirLimiteDaBusca(admin, headers, dados.celular || dados.cpf, 'cadastro');
  if (dados.telefone.length >= 10) {
    const { data: existe, error } = await admin.rpc('cliente_telefone_cadastrado', { _deposito: dados.depositoId, _telefone: dados.telefone });
    if (error) throw new Error('Não foi possível verificar o telefone. Tente novamente.');
    if (existe) throw new Error(MSG_CADASTRO_EXISTENTE);
  }
  if (dados.cpf) {
    const { data: existente, error } = await admin.from('clientes').select('id')
      .eq('cpf', dados.cpf).eq('deposito_id', dados.depositoId).maybeSingle();
    if (error) throw new Error('Não foi possível concluir o cadastro. Tente novamente.');
    if (existente) throw new Error(MSG_CADASTRO_EXISTENTE);
  }
}

/**
 * D1: a conta achada pelo CPF (ou pelo e-mail sintético no Auth) só é reaproveitada se um
 * celular digitado no cadastro também é da conta. CPF sozinho nunca prova a identidade. A
 * mensagem não diz qual dos dois já existe e só sai depois do limite de tentativas (I3).
 */
export const MSG_ACESSO_EXISTENTE = 'Já existe um acesso com este CPF ou telefone. Entre com a sua senha ou fale com o estabelecimento.';

/** Dados do cadastro público, já validados pelo inputValidator de cadastrarClientePublico. */
export type DadosCadastroPublico = {
  nome: string; senha: string; cpf?: string; telefone?: string; whatsapp?: string; email?: string;
  cep?: string; logradouro?: string; numero?: string; complemento?: string; bairro?: string;
  cidade?: string; uf?: string; ponto_referencia?: string; deposito_slug?: string;
};

/**
 * Recusa (MSG_ACESSO_EXISTENTE) quando nenhum celular digitado é um celular da conta: o do
 * login (tel<celular>@) ou um de app_metadata.telefones (I1: só dados do servidor, nunca os
 * telefones dos cadastros). Compara só os dígitos (R23).
 */
async function exigirCelularDaConta(admin: any, userId: string, emailDaConta: string | null, digitados: string[]): Promise<void> {
  const { identidadeDaConta } = await import('./acesso.shared');
  const { telefonesDaConta } = await import('./depositos.server');
  const telefones = new Set(await telefonesDaConta(admin, userId, identidadeDaConta({ email: emailDaConta }).celular));
  if (!digitados.some((c) => c.length >= 10 && telefones.has(c))) throw new Error(MSG_ACESSO_EXISTENTE);
}

/**
 * Corpo de cadastrarClientePublico (cadastro-publico.functions.ts). Não requer autenticação.
 * Cria o cadastro em `clientes`, a conta de auth com a senha escolhida (ou reaproveita a da
 * mesma pessoa, D1) e uma notificação para a equipe.
 */
export async function cadastrarClientePublicoNoServidor(admin: any, headers: Headers | undefined, data: DadosCadastroPublico) {
  const { emailDeIdentificador } = await import('./auth-login.shared');
  const { erroCriacaoAcesso } = await import('./cadastro-senha');
  const { mesclarTelefones } = await import('./acesso.shared');

  const cpf = (data.cpf ?? '').replace(/\D/g, '');
  const telefone = (data.telefone ?? '').replace(/\D/g, '');
  const whatsapp = (data.whatsapp ?? '').replace(/\D/g, '');
  const celular = telefone.length >= 10 ? telefone : whatsapp.length >= 10 ? whatsapp : '';

  // Sem CPF, o celular vira o identificador de acesso — então é obrigatório.
  if (!cpf && !celular) {
    throw new Error('Informe um celular (DDD + número) para o seu acesso.');
  }

  // Resolve o estabelecimento do cadastro (cada estabelecimento tem seus próprios clientes)
  const { data: ativos } = await admin
    .from('depositos')
    .select('id, slug')
    .eq('ativo', true);
  const lista = (ativos ?? []) as Array<{ id: string; slug: string }>;
  const dep = data.deposito_slug
    ? lista.find((d) => d.slug === data.deposito_slug)
    : lista.length === 1
      ? lista[0]
      : null;
  if (!dep) throw new Error('Selecione o estabelecimento para concluir o cadastro.');
  {
    const { data: cfgBloq } = await admin
      .from('empresa_config').select('data_limite_acesso').eq('deposito_id', dep.id).maybeSingle();
    const lim = (cfgBloq as any)?.data_limite_acesso as string | null;
    const hojeIso = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    if (lim && lim < hojeIso) throw new Error('Este estabelecimento não está disponível para cadastro no momento.');
  }

  // I3: "já existe?" por telefone e CPF, atrás do limite de tentativas e com uma mensagem só.
  await conferirCadastroPublicoNovo(admin, headers, { depositoId: dep.id, cpf, telefone, celular });

  // Conta de auth: se a pessoa já tem acesso (cadastrada em outro estabelecimento), mantemos a
  // senha atual dela e apenas a vinculamos ao novo estabelecimento. D1: só se o celular
  // digitado também é da conta; o CPF sozinho não basta.
  const identificador = cpf || celular;
  const tipo = cpf ? 'cpf' as const : 'telefone' as const;
  const email = emailDeIdentificador(identificador, tipo);
  const digitados = [telefone, whatsapp];
  let userId: string | null = null;

  if (cpf) {
    const { data: jaExiste } = await admin
      .from('profiles')
      .select('id, email')
      .eq('cpf', cpf)
      .maybeSingle();
    userId = (jaExiste?.id as string | undefined) ?? null;
    if (userId) await exigirCelularDaConta(admin, userId, (jaExiste?.email as string | null) ?? null, digitados);
  }

  let novaConta = false;

  if (!userId) {
    const { data: created, error: authErr } = await admin.auth.admin.createUser({
      email,
      password: data.senha,
      email_confirm: true,
      // I1: celulares da conta nova, os digitados neste cadastro (app_metadata: só o servidor
      // grava). São eles que provam, com o CPF, os cadastros desta pessoa nas outras lojas.
      app_metadata: { telefones: mesclarTelefones([telefone, whatsapp]) },
      // Nível e loja não vêm dos metadados (o handle_new_user os ignora): são gravados abaixo.
      user_metadata: {
        nome: data.nome,
        cpf: cpf || null,
        telefone: celular || null,
        must_change_password: false,
      },
    });
    if (authErr && !authErr.message.toLowerCase().includes('already')) {
      throw new Error(erroCriacaoAcesso(authErr));
    }
    userId = created?.user?.id ?? null;
    novaConta = !!userId;

    if (!userId) {
      // Conta já existe no auth: localiza pelo e-mail sintético
      const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      userId = list?.users.find((u: { id: string; email?: string | null }) => u.email?.toLowerCase() === email)?.id ?? null;
      // D1: a conta já existente só é desta pessoa se o celular digitado também é dela.
      if (userId) await exigirCelularDaConta(admin, userId, email, digitados);
    }

    // O handle_new_user não copia o CPF dos metadados: o servidor grava no perfil quando ele
    // está vazio (conta nova ou já existente no Auth) e recusa um CPF diferente.
    if (userId && cpf) {
      const { garantirCpfDoPerfil } = await import('./cadastro-identidade.server');
      try { await garantirCpfDoPerfil(admin, userId, cpf); }
      catch (e) {
        if (novaConta) {
          await admin.auth.admin.deleteUser(userId);
          throw new Error('Não foi possível concluir o cadastro. Tente novamente.');
        }
        throw e;
      }
    }
  }

  if (!userId) throw new Error('Não foi possível localizar o seu acesso. Tente novamente.');

  // Insere cliente
  const { data: clienteCriado, error: insErr } = await admin.from('clientes').insert({
    deposito_id: dep.id,
    nome: data.nome,
    cpf: cpf || null,
    telefone: telefone || null,
    whatsapp: whatsapp || null,
    email: data.email || null,
    cep: data.cep || null,
    logradouro: data.logradouro || null,
    numero: data.numero || null,
    complemento: data.complemento || null,
    bairro: data.bairro || null,
    cidade: data.cidade || null,
    uf: data.uf || null,
    ponto_referencia: data.ponto_referencia || null,
    ativo: true,
  }).select('id').single();
  if (insErr || !clienteCriado) {
    if (novaConta) {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(userId);
      if (cleanupError) throw new Error('Seu acesso foi criado, mas o cadastro ficou incompleto. Fale com o estabelecimento.');
    }
    throw new Error(insErr?.code === '23505' ? MSG_CADASTRO_EXISTENTE : 'Não foi possível concluir o cadastro. Tente novamente.');
  }

  // Vincula o usuário ao estabelecimento escolhido (pode pertencer a vários): o cadastro de
  // cliente ligado à conta dá o nível cliente; usuario_depositos deixa trocar para a loja.
  const { error: linkError } = await admin.from('clientes').update({ portal_usuario_id: userId }).eq('id', clienteCriado.id).eq('deposito_id', dep.id);
  if (linkError) throw new Error('Seu cadastro foi salvo, mas não foi possível vincular o acesso. Tente entrar novamente.');
  const { error: lojaError } = await admin
    .from('usuario_depositos')
    .upsert({ user_id: userId, deposito_id: dep.id }, { onConflict: 'user_id,deposito_id', ignoreDuplicates: true });
  if (lojaError) throw new Error('Seu cadastro foi salvo, mas não foi possível vincular o acesso. Tente entrar novamente.');
  if (novaConta) {
    const { error: perfilError } = await admin
      .from('profiles')
      .update({ deposito_id: dep.id, deposito_ativo_id: dep.id })
      .eq('id', userId);
    if (perfilError) throw new Error('Seu cadastro foi salvo, mas não foi possível concluir o acesso. Tente entrar novamente.');
  }

  // Notifica a equipe
  await admin.from('notificacoes').insert({
    deposito_id: dep.id,
    tipo: 'novo_cliente',
    titulo: 'Novo cliente cadastrado',
    mensagem: `${data.nome} acabou de se cadastrar pelo portal.`,
  });

  return { ok: true, novaConta, deposito: dep.slug, identificador, tipo, cliente_id: clienteCriado.id as string };
}
