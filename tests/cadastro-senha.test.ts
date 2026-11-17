import { expect, test } from 'bun:test';
import { erroCriacaoAcesso, erroSenhaCadastro, senhaCadastroSchema } from '../src/lib/cadastro-senha';

test('cadastro utiliza a senha escolhida pelo cliente, sem senha padrão', () => {
  expect(senhaCadastroSchema.parse('SenhaEscolhida#739')).toBe('SenhaEscolhida#739');
  expect(senhaCadastroSchema.safeParse(undefined).success).toBe(false);
});
test('senha de cliente mantém mínimo de seis caracteres', () => {
  expect(senhaCadastroSchema.safeParse('12345').success).toBe(false);
  expect(senhaCadastroSchema.safeParse('Ab7#xy').success).toBe(true);
});
test('confirmação deve corresponder à senha', () => {
  expect(erroSenhaCadastro('Ab7#xy', 'Ab7#xz')).not.toBeNull();
  expect(erroSenhaCadastro('Ab7#xy', 'Ab7#xy')).toBeNull();
});
test('recusa de senha vazada apresenta erro recuperável sem detalhes do provedor', () => {
  expect(erroCriacaoAcesso({ code: 'weak_password', message: 'Password is known to be weak' })).toContain('Escolha outra senha');
});