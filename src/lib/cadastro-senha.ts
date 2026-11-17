import { z } from 'zod';

export const senhaCadastroSchema = z.string().min(6, 'A senha deve ter no mínimo 6 caracteres.').max(128, 'A senha deve ter no máximo 128 caracteres.');

export function erroSenhaCadastro(senha: string, confirmacao: string): string | null {
  const result = senhaCadastroSchema.safeParse(senha);
  if (!result.success) return result.error.issues[0]?.message ?? 'Informe uma senha válida.';
  return senha === confirmacao ? null : 'As senhas não coincidem.';
}

export function erroCriacaoAcesso(error: { code?: string; message: string }): string {
  if (error.code === 'weak_password' || /weak|easy to guess|breach|leaked/i.test(error.message)) {
    return 'Esta senha é muito comum ou já apareceu em vazamentos. Escolha outra senha, mais segura.';
  }
  return 'Não foi possível criar o seu acesso. Tente novamente.';
}