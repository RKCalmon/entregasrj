// Sem 0/O e 1/l/I: a senha é ditada ou lida no celular e digitada pelo usuário.
const MAIUSCULAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MINUSCULAS = 'abcdefghijkmnopqrstuvwxyz';
const DIGITOS = '23456789';
const SIMBOLOS = '@#*!';
const ALFANUMERICOS = MAIUSCULAS + MINUSCULAS + DIGITOS;

/** Índice aleatório uniforme em [0, n): descarta os valores que viciariam o resto da divisão. */
function indiceAleatorio(n: number): number {
  const limite = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limite) return buf[0] % n;
  }
}

const sortear = (conjunto: string) => conjunto[indiceAleatorio(conjunto.length)];

/**
 * Generate an individual temporary credential; never persist or audit its plaintext.
 * 6 caracteres (decisão do dono): exatamente 1 símbolo e 5 letras/números, com ao menos uma
 * maiúscula, uma minúscula e um número, em ordem aleatória; a troca no primeiro acesso é
 * obrigatória (`must_change_password`).
 */
export function gerarSenhaProvisoria(): string {
  const chars = [sortear(MAIUSCULAS), sortear(MINUSCULAS), sortear(DIGITOS), sortear(SIMBOLOS), sortear(ALFANUMERICOS), sortear(ALFANUMERICOS)];
  // Embaralhamento de Fisher-Yates com o gerador criptográfico.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = indiceAleatorio(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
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