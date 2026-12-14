import { LIMITE_POR_ALVO, consumirLimites } from './limite-consulta.server';
import {
  MSG_LOGIN_RECUSADO, assinarTokenLogin, chaveDeLimite, lerTokenLogin, mapearCandidatos, type RespostaLogin,
} from './auth-login.shared';

const MSG_FALHA_CONSULTA = 'Não foi possível consultar o cadastro. Tente novamente.';

/**
 * Segredo do token de escolha: a chave de serviço, lida como o supabaseAdmin a lê. Nunca é
 * registrada nem devolvida; o token usa uma chave derivada dela (auth-login.shared).
 */
export function segredoDoToken(): string {
  const segredo = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!segredo) throw new Error('Não foi possível entrar agora. Tente novamente.');
  return segredo;
}

export function ehCpf(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf)) return false;
  if (/^(\d)\1+$/.test(cpf)) return false;
  let s = 0;
  for (let i = 0; i < 9; i++) s += parseInt(cpf[i]) * (10 - i);
  let d = 11 - (s % 11);
  if (d >= 10) d = 0;
  if (d !== parseInt(cpf[9])) return false;
  s = 0;
  for (let i = 0; i < 10; i++) s += parseInt(cpf[i]) * (11 - i);
  d = 11 - (s % 11);
  if (d >= 10) d = 0;
  return d === parseInt(cpf[10]);
}

/**
 * Candidatos de login de um CPF ou celular (só dígitos), cada um com um token opaco da conta.
 * - CPF: um candidato sem nome nem loja e sem consulta nenhuma ao banco (a conta é a do
 *   e-mail derivado do CPF, resolvida só na entrada; CPF sem conta falha lá com a mesma
 *   mensagem da senha errada, sem revelar se a conta existe).
 * - Celular: os cadastros de clientes e de equipe ativa com esse telefone/whatsapp, agrupados
 *   por conta. Quando o mesmo celular é de mais de um cadastro, todos viram opções.
 */
export async function candidatosDoIdentificador(admin: any, digits: string, segredo: string): Promise<RespostaLogin> {
  if (digits.length === 11 && ehCpf(digits)) {
    return { candidatos: [{ token: await assinarTokenLogin(`cpf:${digits}`, segredo), loja: '', nome: '' }] };
  }
  if (digits.length !== 10 && digits.length !== 11) throw new Error('CPF ou celular inválido.');

  const [{ data: rows, error }, { data: equipe, error: equipeError }] = await Promise.all([
    admin.from('clientes')
      .select('cpf, telefone, whatsapp, nome, deposito_id, portal_usuario_id, depositos(nome)')
      .or(`telefone.eq.${digits},whatsapp.eq.${digits}`),
    admin.from('funcionarios').select('cpf,telefone,whatsapp,nome,deposito_id,user_id,depositos(nome)')
      .eq('ativo', true).or(`telefone.eq.${digits},whatsapp.eq.${digits}`),
  ]);
  if (error || equipeError) throw new Error(MSG_FALHA_CONSULTA);

  const comConta = (row: any, profile: any) => (profile?.id ? { ...row, conta_id: profile.id, email_acesso: profile.email ?? '' } : row);
  const clientes = await Promise.all((rows ?? []).map(async (row: any) => {
    const tipo = row.cpf ? 'cpf' : 'telefone';
    const ident = String(row.cpf || row.telefone || row.whatsapp || digits).replace(/\D/g, '');
    const email = tipo === 'cpf' ? `${ident}@gestao.local` : `tel${ident}@gestao.local`;
    let query = admin.from('profiles').select('id, email');
    query = row.portal_usuario_id ? query.eq('id', row.portal_usuario_id) : query.eq('email', email);
    const { data: profile, error: profileError } = await query.maybeSingle();
    if (profileError) throw new Error(MSG_FALHA_CONSULTA);
    return comConta(row, profile);
  }));
  const equipeResolvida = await Promise.all((equipe ?? []).map(async (row: any) => {
    let query = admin.from('profiles').select('id, email');
    query = row.user_id ? query.eq('id', row.user_id) : query.eq('cpf', row.cpf);
    const { data: profile, error: profileError } = await query.maybeSingle();
    if (profileError) throw new Error('Não foi possível consultar o acesso da equipe.');
    return comConta(row, profile);
  }));

  const candidatos = mapearCandidatos([...equipeResolvida, ...clientes]);
  if (candidatos.length === 0) throw new Error('Celular não encontrado.');
  // Login nunca cria conta nem dá senha: cadastro sem conta não vira opção.
  const comAcesso = candidatos.filter((c) => c.contaId);
  if (comAcesso.length === 0) {
    throw new Error('Seu cadastro ainda não possui acesso ao sistema. Peça ao estabelecimento para criar seu acesso com uma senha provisória.');
  }
  return {
    candidatos: await Promise.all(comAcesso.map(async (c) => ({
      token: await assinarTokenLogin(c.contaId as string, segredo), loja: c.loja, nome: c.nome,
    }))),
  };
}

/**
 * Entra com a escolha (token) e a senha: confere o token, acha o e-mail de acesso pelo admin,
 * limita as tentativas por conta (5/min, chave pelo e-mail de acesso) e faz o login num cliente anônimo do servidor
 * (sem sessão guardada). Devolve só os tokens da sessão; o navegador chama setSession.
 * Senha errada, conta inexistente ou token inválido: a mesma mensagem genérica.
 */
export async function entrarComToken(admin: any, anonimo: any, segredo: string, token: string, senha: string): Promise<{ access_token: string; refresh_token: string }> {
  const alvo = await lerTokenLogin(token, segredo);
  if (!alvo) throw new Error('Sua escolha expirou. Informe o CPF ou celular de novo.');
  let email: string | null = null;
  if (alvo.startsWith('cpf:')) {
    email = `${alvo.slice(4)}@gestao.local`;
  } else {
    const { data, error } = await admin.auth.admin.getUserById(alvo);
    email = !error && data?.user?.email ? String(data.user.email).toLowerCase() : null;
  }
  // Conta que não existe mais: recusa sem login (o limite por IP já contou a tentativa).
  if (!email) throw new Error(MSG_LOGIN_RECUSADO);
  // Um balde por conta, pelo e-mail de acesso: o token do CPF e o do celular contam juntos.
  await consumirLimites(admin, [{ chave: chaveDeLimite('conta', email, 'entrar'), max: LIMITE_POR_ALVO }]);
  const { data: sessao, error } = await anonimo.auth.signInWithPassword({ email, password: senha });
  if (error || !sessao?.session?.access_token || !sessao.session.refresh_token) throw new Error(MSG_LOGIN_RECUSADO);
  return { access_token: sessao.session.access_token, refresh_token: sessao.session.refresh_token };
}
