/** Generate an individual temporary credential; never persist or audit its plaintext. */
export function gerarSenhaProvisoria(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `A7!${Array.from(bytes, (v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export async function criarAcessoProvisorio(admin: any, dados: Record<string, unknown>) {
  const senhaProvisoria = gerarSenhaProvisoria();
  const result = await admin.auth.admin.createUser({ ...dados, password: senhaProvisoria });
  return { ...result, senhaProvisoria: result.error || !result.data?.user ? null : senhaProvisoria };
}

export async function redefinirAcessosProvisorios(admin: any, usuarios: Array<{ id: string }>) {
  const senhaProvisoria = gerarSenhaProvisoria();
  for (const user of usuarios) {
    const { error } = await admin.auth.admin.updateUserById(user.id, { password: senhaProvisoria });
    if (error) throw new Error('Não foi possível redefinir todos os acessos. Tente novamente antes de informar a senha ao usuário.');
    const { error: profileError } = await admin.from('profiles').update({ must_change_password: true }).eq('id', user.id);
    if (profileError) throw new Error('Não foi possível concluir a redefinição. Tente novamente.');
  }
  return senhaProvisoria;
}